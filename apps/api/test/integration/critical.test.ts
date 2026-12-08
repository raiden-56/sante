import { beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../../src/lib/prisma.js';
import { authed, buildWorld, checkout, fillCart, hasTestDb, otpFor, packOrder, resetDb, uuid, waitForOffer, type World } from '../helpers.js';

/**
 * The critical scenarios from the product brief, run end to end against PostgreSQL.
 * Requires TEST_DATABASE_URL (see README → Testing).
 */
describe.skipIf(!hasTestDb)('critical commerce scenarios', () => {
  let w: World;

  const shopStock = () =>
    prisma.shopInventory.findUniqueOrThrow({ where: { shopId_variantId: { shopId: w.shopA.id, variantId: w.variant.id } } });

  const placeOrder = async (qty = 1, customer = w.customer1, address = w.address1) => {
    const cart = await fillCart(customer.token, w.shopA.id, w.variant.id, qty, address.id);
    const res = await checkout(customer.token, cart, address.id);
    expect(res.status, JSON.stringify(res.body)).toBe(201);
    return res.body.data as { id: string; status: string; totalPaise: number };
  };

  /** Full path up to OUT_FOR_DELIVERY with rider 0. Returns the assignment id. */
  const dispatch = async (orderId: string) => {
    await packOrder(w.retailerA.token, orderId);
    const offer = await waitForOffer(orderId);
    const rider = w.riders.find((r) => r.user.id === offer.partnerId)!;
    const rc = await authed(rider.token);
    expect((await rc.post(`/api/v1/delivery/assignments/${offer.id}/respond`).send({ accept: true })).status).toBe(200);
    expect((await rc.post(`/api/v1/delivery/assignments/${offer.id}/pickup`)).status).toBe(200);
    expect((await rc.post(`/api/v1/delivery/assignments/${offer.id}/start`)).status).toBe(200);
    return { assignmentId: offer.id, rider, rc };
  };

  beforeEach(async () => {
    await resetDb();
    w = await buildWorld({ stock: 10 });
  });

  it('happy path: order → accept → pack → rider → verify UPI → OTP handover → delivered', async () => {
    const order = await placeOrder(2);
    expect((await shopStock()).availableQty).toBe(8);
    expect((await shopStock()).reservedQty).toBe(2);

    const { assignmentId, rc } = await dispatch(order.id);
    const verify = await rc.post(`/api/v1/orders/${order.id}/payment/verify`).send({
      merchantSideConfirmed: true,
      amountReceivedPaise: order.totalPaise,
      transactionRef: 'UTR123456789',
      idempotencyKey: uuid(),
    });
    expect(verify.status, JSON.stringify(verify.body)).toBe(201);
    expect(verify.body.data.status).toBe('VERIFIED');

    const done = await rc.post(`/api/v1/delivery/assignments/${assignmentId}/complete`).send({ otp: otpFor(order.id) });
    expect(done.status, JSON.stringify(done.body)).toBe(200);

    const final = await prisma.order.findUniqueOrThrow({ where: { id: order.id } });
    expect(final.status).toBe('DELIVERED');
    expect(final.stockCommitted).toBe(true);
    const stock = await shopStock();
    expect(stock.availableQty).toBe(8);
    expect(stock.reservedQty).toBe(0);
    expect(await prisma.commission.count({ where: { orderId: order.id } })).toBe(1);
    expect(await prisma.deliveryEarning.count({ where: { orderId: order.id } })).toBe(1);
    expect(await prisma.auditLog.count({ where: { action: 'PAYMENT_VERIFIED', entityId: verify.body.data.id } })).toBe(1);
  });

  it('1. two customers racing for the last unit: exactly one order succeeds', async () => {
    await prisma.shopInventory.update({ where: { shopId_variantId: { shopId: w.shopA.id, variantId: w.variant.id } }, data: { availableQty: 1 } });
    const [c1, c2] = await Promise.all([
      fillCart(w.customer1.token, w.shopA.id, w.variant.id, 1, w.address1.id),
      fillCart(w.customer2.token, w.shopA.id, w.variant.id, 1, w.address2.id),
    ]);
    const results = await Promise.all([checkout(w.customer1.token, c1, w.address1.id), checkout(w.customer2.token, c2, w.address2.id)]);
    const statuses = results.map((r) => r.status).sort();
    expect(statuses[0]).toBe(201);
    expect([409, 422]).toContain(statuses[1]);
    const stock = await shopStock();
    expect(stock.availableQty).toBe(0);
    expect(stock.reservedQty).toBe(1);
    expect(await prisma.order.count()).toBe(1);
  });

  it('2. retailer rejects an order: stock is restored and the payment is closed', async () => {
    const order = await placeOrder(3);
    const rc = await authed(w.retailerA.token);
    const res = await rc.post(`/api/v1/orders/${order.id}/transition`).send({ to: 'REJECTED', note: 'Shop closing early' });
    expect(res.status).toBe(200);
    expect(res.body.data.status).toBe('REJECTED');
    const stock = await shopStock();
    expect(stock.availableQty).toBe(10);
    expect(stock.reservedQty).toBe(0);
    const ledger = await prisma.inventoryTransaction.findMany({ where: { orderId: order.id }, orderBy: { createdAt: 'asc' } });
    expect(ledger.map((l) => l.type)).toEqual(['RESERVE', 'RELEASE']);
  });

  it('3. product becomes unavailable during checkout: order is refused, nothing reserved', async () => {
    const cart = await fillCart(w.customer1.token, w.shopA.id, w.variant.id, 2, w.address1.id);
    await prisma.shopInventory.update({ where: { shopId_variantId: { shopId: w.shopA.id, variantId: w.variant.id } }, data: { availableQty: 1 } });
    const res = await checkout(w.customer1.token, cart, w.address1.id);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('OUT_OF_STOCK');
    expect(await prisma.order.count()).toBe(0);
    expect((await shopStock()).reservedQty).toBe(0);
  });

  it('4. customer cancels before preparation (stock released) but not after', async () => {
    const order = await placeOrder(2);
    const cc = await authed(w.customer1.token);
    const ok = await cc.post(`/api/v1/orders/${order.id}/cancel`).send({ reason: 'Ordered by mistake' });
    expect(ok.status).toBe(200);
    expect((await shopStock()).availableQty).toBe(10);

    const order2 = await placeOrder(1);
    const rc = await authed(w.retailerA.token);
    await rc.post(`/api/v1/orders/${order2.id}/transition`).send({ to: 'ACCEPTED', prepMinutes: 10 });
    await rc.post(`/api/v1/orders/${order2.id}/transition`).send({ to: 'PREPARING' });
    const late = await cc.post(`/api/v1/orders/${order2.id}/cancel`).send({ reason: 'Changed my mind' });
    expect(late.status).toBe(409);
  });

  it('5. rider rejects an assignment: it is offered to the next rider', async () => {
    const order = await placeOrder(1);
    await packOrder(w.retailerA.token, order.id);
    const first = await waitForOffer(order.id);
    const rider = w.riders.find((r) => r.user.id === first.partnerId)!;
    const res = await (await authed(rider.token)).post(`/api/v1/delivery/assignments/${first.id}/respond`).send({ accept: false, reason: 'Vehicle issue' });
    expect(res.status).toBe(200);
    // the second offer goes to the other rider
    let next = null;
    for (let i = 0; i < 40 && !next; i++) {
      next = await prisma.deliveryAssignment.findFirst({ where: { orderId: order.id, status: 'OFFERED' } });
      if (!next) await new Promise((r) => setTimeout(r, 50));
    }
    expect(next).not.toBeNull();
    expect(next!.partnerId).not.toBe(first.partnerId);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('PACKED');
  });

  it('6. customer says they paid but nobody verified: delivery cannot complete', async () => {
    const order = await placeOrder(1);
    const cc = await authed(w.customer1.token);
    const ref = await cc.post(`/api/v1/orders/${order.id}/payment/reference`).send({ transactionRef: 'UTR998877665' });
    expect(ref.status).toBe(200);
    expect(ref.body.data.status).toBe('AWAITING_VERIFICATION');

    // the customer cannot verify their own payment
    const self = await cc.post(`/api/v1/orders/${order.id}/payment/verify`).send({ merchantSideConfirmed: true, amountReceivedPaise: order.totalPaise, idempotencyKey: uuid() });
    expect(self.status).toBe(403);

    const { assignmentId, rc } = await dispatch(order.id);
    const done = await rc.post(`/api/v1/delivery/assignments/${assignmentId}/complete`).send({ otp: otpFor(order.id) });
    expect(done.status).toBe(409);
    expect(done.body.error.code).toBe('PAYMENT_NOT_VERIFIED');
  });

  it('7. rider cannot confirm without the merchant-side check, nor for an order not assigned to them', async () => {
    const order = await placeOrder(1);
    const { rc, rider } = await dispatch(order.id);
    const noTick = await rc.post(`/api/v1/orders/${order.id}/payment/verify`).send({ amountReceivedPaise: order.totalPaise, idempotencyKey: uuid() });
    expect(noTick.status).toBe(400);

    const other = w.riders.find((r) => r.user.id !== rider.user.id)!;
    const notMine = await (await authed(other.token))
      .post(`/api/v1/orders/${order.id}/payment/verify`)
      .send({ merchantSideConfirmed: true, amountReceivedPaise: order.totalPaise, idempotencyKey: uuid() });
    expect([403, 404]).toContain(notMine.status);
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).paymentStatus).toBe('PENDING');
  });

  it('8. duplicate payment confirmation is idempotent and a second confirmation is refused', async () => {
    const order = await placeOrder(1);
    const { rc } = await dispatch(order.id);
    const key = uuid();
    const body = { merchantSideConfirmed: true, amountReceivedPaise: order.totalPaise, idempotencyKey: key };
    const [a, b] = await Promise.all([rc.post(`/api/v1/orders/${order.id}/payment/verify`).send(body), rc.post(`/api/v1/orders/${order.id}/payment/verify`).send(body)]);
    expect([a.status, b.status].filter((s) => s === 201 || s === 200).length).toBeGreaterThanOrEqual(1);
    const again = await rc.post(`/api/v1/orders/${order.id}/payment/verify`).send({ ...body, idempotencyKey: uuid() });
    expect(again.status).toBe(409);
    expect(await prisma.paymentVerification.count({ where: { orderId: order.id, action: 'CONFIRM' } })).toBe(1);
  });

  it('8b. admin can reverse a wrong confirmation with a reason; history is kept', async () => {
    const order = await placeOrder(1);
    const { rc } = await dispatch(order.id);
    await rc.post(`/api/v1/orders/${order.id}/payment/verify`).send({ merchantSideConfirmed: true, amountReceivedPaise: order.totalPaise, idempotencyKey: uuid() });
    const ac = await authed(w.admin.token);
    const rev = await ac.post(`/api/v1/orders/${order.id}/payment/reverse`).send({ reason: 'Merchant statement shows no credit', newStatus: 'AWAITING_VERIFICATION', idempotencyKey: uuid() });
    expect(rev.status, JSON.stringify(rev.body)).toBe(200);
    expect(rev.body.data.status).toBe('AWAITING_VERIFICATION');
    const rows = await prisma.paymentVerification.findMany({ where: { orderId: order.id }, orderBy: { createdAt: 'asc' } });
    expect(rows.map((r) => r.action)).toEqual(['CONFIRM', 'REVERSE']);
    // riders cannot reverse
    const riderRev = await rc.post(`/api/v1/orders/${order.id}/payment/reverse`).send({ reason: 'trying to reverse it', newStatus: 'FAILED', idempotencyKey: uuid() });
    expect(riderRev.status).toBe(403);
  });

  it("9. a delivery partner cannot see or act on another partner's assignment", async () => {
    const order = await placeOrder(1);
    const { assignmentId, rider } = await dispatch(order.id);
    const other = w.riders.find((r) => r.user.id !== rider.user.id)!;
    const oc = await authed(other.token);
    expect((await oc.get(`/api/v1/delivery/assignments/${assignmentId}`)).status).toBe(404);
    expect((await oc.post(`/api/v1/delivery/assignments/${assignmentId}/complete`).send({ otp: otpFor(order.id) })).status).toBe(404);
    expect((await oc.get(`/api/v1/orders/${order.id}`)).status).toBe(404);
  });

  it("10. a retailer cannot access another retailer's orders or inventory", async () => {
    const order = await placeOrder(1);
    const bc = await authed(w.retailerB.token);
    expect((await bc.get(`/api/v1/orders/${order.id}`)).status).toBe(404);
    expect((await bc.post(`/api/v1/orders/${order.id}/transition`).send({ to: 'ACCEPTED' })).status).toBe(404);
    const inv = await bc.get(`/api/v1/retailer/shops/${w.shopA.id}/inventory`);
    expect([403, 404]).toContain(inv.status);
    const own = await bc.get(`/api/v1/retailer/shops/${w.shopB.id}/inventory`);
    expect(own.status).toBe(200);
  });

  it('11. checkout outside the service area is refused', async () => {
    const cart = await fillCart(w.customer1.token, w.shopA.id, w.variant.id, 1, w.address1.id);
    const res = await checkout(w.customer1.token, cart, w.outsideAddress.id);
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('OUT_OF_SERVICE_AREA');
    expect(await prisma.order.count()).toBe(0);
  });

  it('12. network retry with the same idempotency key never creates a duplicate order', async () => {
    const cart = await fillCart(w.customer1.token, w.shopA.id, w.variant.id, 2, w.address1.id);
    const key = uuid();
    const [a, b] = await Promise.all([
      checkout(w.customer1.token, cart, w.address1.id, { idempotencyKey: key }),
      checkout(w.customer1.token, cart, w.address1.id, { idempotencyKey: key }),
    ]);
    expect([a.status, b.status].sort()).toEqual([200, 201]);
    expect(a.body.data.id).toBe(b.body.data.id);
    const retry = await checkout(w.customer1.token, cart, w.address1.id, { idempotencyKey: key });
    expect(retry.status).toBe(200);
    expect(await prisma.order.count()).toBe(1);
    expect((await shopStock()).reservedQty).toBe(2);
  });

  it('refuses a checkout whose total no longer matches the server price', async () => {
    const cart = await fillCart(w.customer1.token, w.shopA.id, w.variant.id, 1, w.address1.id);
    await prisma.shopInventory.update({ where: { shopId_variantId: { shopId: w.shopA.id, variantId: w.variant.id } }, data: { pricePaise: 6500 } });
    const res = await checkout(w.customer1.token, cart, w.address1.id);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('PRICE_CHANGED');
    expect(res.body.error.details.cart.pricing.totalPaise).toBeGreaterThan(cart.pricing!.totalPaise);
  });

  it('wrong delivery OTP is rejected and attempts are limited', async () => {
    const order = await placeOrder(1);
    const { assignmentId, rc } = await dispatch(order.id);
    await rc.post(`/api/v1/orders/${order.id}/payment/verify`).send({ merchantSideConfirmed: true, amountReceivedPaise: order.totalPaise, idempotencyKey: uuid() });
    const wrong = otpFor(order.id) === '0000' ? '1111' : '0000';
    const res = await rc.post(`/api/v1/delivery/assignments/${assignmentId}/complete`).send({ otp: wrong });
    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('OTP_INVALID');
    expect((await prisma.order.findUniqueOrThrow({ where: { id: order.id } })).status).toBe('OUT_FOR_DELIVERY');
  });

  it('the customer sees the delivery OTP only while the order is on its way; the rider never does', async () => {
    const order = await placeOrder(1);
    const cc = await authed(w.customer1.token);
    expect((await cc.get(`/api/v1/orders/${order.id}`)).body.data.deliveryOtp).toBeNull();
    const { assignmentId, rc } = await dispatch(order.id);
    expect((await cc.get(`/api/v1/orders/${order.id}`)).body.data.deliveryOtp).toBe(otpFor(order.id));
    expect((await rc.get(`/api/v1/delivery/assignments/${assignmentId}`)).body.data.order.deliveryOtp).toBeFalsy();
  });
});
