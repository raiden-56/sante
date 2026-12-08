import { formatINR, type OrderDetailDTO } from '@santhe/shared';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

/** Printable HTML invoice (the browser's "Save as PDF" produces the downloadable file). */
export function renderInvoice(o: OrderDetailDTO): string {
  const rows = o.items
    .map(
      (i) =>
        `<tr${i.isUnavailable ? ' class="na"' : ''}><td>${esc(i.productName)}<br><small>${esc(i.variantLabel)}</small></td><td class="r">${i.quantity}</td><td class="r">${formatINR(i.unitPricePaise)}</td><td class="r">${formatINR(i.lineTotalPaise)}</td></tr>`,
    )
    .join('');
  const line = (label: string, v: number, neg = false) => (v ? `<tr><td colspan="3">${label}</td><td class="r">${neg ? '−' : ''}${formatINR(v)}</td></tr>` : '');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Invoice ${esc(o.orderNumber)}</title>
<style>body{font:14px/1.5 system-ui,sans-serif;color:#23262a;max-width:720px;margin:32px auto;padding:0 16px}
h1{color:#1f5d3a;margin:0}table{width:100%;border-collapse:collapse;margin-top:16px}td,th{padding:8px;border-bottom:1px solid #e7e2d6;text-align:left}
.r{text-align:right}.na{color:#999;text-decoration:line-through}.tot td{font-weight:700;font-size:16px}small{color:#666}
@media print{button{display:none}}</style></head><body>
<button onclick="window.print()" style="float:right">Download / Print</button>
<h1>SANTHE</h1><p>Tax invoice · Order <b>${esc(o.orderNumber)}</b><br>${new Date(o.placedAt).toLocaleString('en-IN')}</p>
<p><b>Sold by:</b> ${esc(o.source.name)}, ${esc(o.source.addressLine)}<br>
<b>Deliver to:</b> ${esc(o.address.contactName)}, ${esc(o.address.line1)}, ${esc(o.address.city)} ${esc(o.address.pincode)}</p>
<table><thead><tr><th>Item</th><th class="r">Qty</th><th class="r">Price</th><th class="r">Amount</th></tr></thead><tbody>${rows}
${line('Item total', o.itemsTotalPaise)}${line(`Coupon ${o.couponCode ?? ''}`, o.couponDiscountPaise, true)}${line('Delivery fee', o.deliveryFeePaise)}${line('Handling fee', o.handlingFeePaise)}
<tr class="tot"><td colspan="3">Total</td><td class="r">${formatINR(o.totalPaise)}</td></tr>
${o.taxPaise ? `<tr><td colspan="4"><small>Includes GST of ${formatINR(o.taxPaise)}</small></td></tr>` : ''}
</tbody></table><p><small>Payment: ${o.paymentType === 'COD' ? 'Cash on delivery' : 'UPI'} · ${o.paymentStatus.replace(/_/g, ' ').toLowerCase()}</small></p></body></html>`;
}
