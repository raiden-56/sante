# User journeys

## Customer: first order

1. **Install / open:** the PWA asks for a delivery location (GPS, a saved address, or a Gadag town / PIN
   code). Outside every active zone, it says so and lists the served towns.
2. **Discover:** the home screen shows the live ETA, banners, categories, best sellers, trending, buy-again,
   SANTHE-store picks, local Gadag specials, festive collections, offers and nearby shops. Search works
   in English or Kannada, with suggestions, recent searches, filters and sorting.
3. **Product:** the customer picks a variant, sees every seller that can deliver (price, distance, ETA),
   then adds to cart.
4. **Cart:** there is one card per seller, each with its own delivery fee, ETA, minimum-order and
   free-delivery nudges, coupon and save-for-later. Each seller checks out as its own order.
5. **Checkout:** address, contact, instructions, then UPI QR or cash on delivery, then the server-priced
   breakdown and confirm. If prices changed, stock ran out or the address is outside the zone, the
   customer gets a clear prompt instead of a silent charge.
6. **Pay (UPI):** the merchant's verified QR, exact amount and instructions. The customer may type the UTR
   and tap "I have paid", which moves the payment to *awaiting verification*. It is never treated as proof.
7. **Track:** a live timeline (placed → accepted → preparing → packed → rider assigned → picked up → out for
   delivery → delivered), rider card and map. While the order is on its way the customer sees the 4-digit
   handover OTP.
8. **After delivery:** invoice, reviews, reorder, support ticket, dispute.

## Retailer: onboarding to payout

1. Register a shop: owner, shop, map pin, photos, licences, bank details. The shop stays PENDING.
2. An admin verifies and approves the shop, which grants the RETAILER role. The merchant UPI QR is
   uploaded and verified separately.
3. Daily work:
   - List products from the global catalogue or create their own; set prices and stock; CSV
     import/export; stock counts.
   - Open the shop.
4. New orders arrive with a sound and a toast. Accept with a prep time, mark items unavailable or suggest
   replacements, pack, mark ready, and request a rider if needed.
5. Confirm UPI payments from the merchant app ("I checked and the money arrived").
6. Track earnings, commission and settlements; download reports.

## Warehouse staff: pick, pack, dispatch

1. The pick queue lists orders oldest first. Opening one lists its items in bin order.
2. Scan each item with a hardware scanner or the camera. A wrong item gives an error and a vibration.
3. When every item is picked, mark the order packed. A rider is offered automatically.
4. The dispatch board shows packed orders, assigned riders and payment checks at handover.
5. Managers also handle inward stock with batches and expiry, damage, expiry write-offs, purchase orders,
   suppliers, transfers, reports and the warehouse QR.

## Delivery partner: one delivery

1. Register with vehicle, licence and documents. Admin approval grants the role.
2. Go online. Location is shared every 15 s while online.
3. An offer card shows the pickup, distance and earning, with a 60 s countdown. Accept or reject; a
   rejected offer goes to the next nearest idle rider.
4. Navigate to the store, confirm pickup, then start the trip.
5. **Payment:**
   - UPI orders: check with the merchant that the money arrived, tick the confirmation, enter the
     reference, then slide to confirm. This records an immutable verification with the rider's ID and
     time.
   - Cash on delivery: slide to confirm the cash collected. It is added to cash-in-hand.
6. Enter the customer's OTP to complete. This is refused unless the payment is verified.
7. Earnings and history update; cash is deposited and recorded by an admin.

## Super admin

The dashboard shows KPIs and charts. Approvals cover shops, riders and QR ownership. The admin also
manages users and roles, catalogue, warehouses and staff, zones, PIN codes and fees, coupons and
promotions, payments reconciliation with reversal (reason required), refunds, settlements, support,
broadcasts, business settings (allocation strategy, reservation policy, cancellation window, rider pay,
COD limits) and the audit log.
