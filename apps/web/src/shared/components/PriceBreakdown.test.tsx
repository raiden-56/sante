import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { calculatePricing, type OrderDetailDTO } from '@santhe/shared';
import { PriceBreakdown, orderToBreakdown, pricingToBreakdown } from './PriceBreakdown';

const zone = { baseDeliveryFeePaise: 2500, perKmFeePaise: 500, freeDeliveryAbovePaise: 19900, minOrderPaise: 9900, handlingFeePaise: 500 };

describe('PriceBreakdown', () => {
  it('renders items, savings, coupon, delivery, handling, GST note and total from the pricing engine', () => {
    const pricing = calculatePricing({
      lines: [{ variantId: 'v1', quantity: 2, unitMrpPaise: 9000, unitPricePaise: 8200, discountBps: 0, taxBps: 500 }],
      zone,
      distanceKm: 3.4,
      coupon: { code: 'WELCOME50', type: 'FLAT', valueBps: 0, flatPaise: 5000, maxDiscountPaise: null, minOrderPaise: 0 },
      commissionBps: 0,
    });
    render(<PriceBreakdown data={pricingToBreakdown(pricing)} />);
    expect(screen.getByTestId('items')).toHaveTextContent('₹164');
    expect(screen.getByTestId('savings')).toHaveTextContent('−₹16');
    expect(screen.getByTestId('coupon')).toHaveTextContent('WELCOME50');
    expect(screen.getByTestId('coupon')).toHaveTextContent('−₹50');
    // 3.4 km → 2 km included + 2 extra km × ₹5 = ₹35
    expect(screen.getByTestId('delivery')).toHaveTextContent('₹35');
    expect(screen.getByTestId('handling')).toHaveTextContent('₹5');
    expect(screen.getByTestId('total')).toHaveTextContent(`₹${pricing.totalPaise / 100}`);
    expect(pricing.totalPaise).toBe(16400 - 5000 + 3500 + 500);
    expect(screen.getByTestId('gst-note')).toHaveTextContent('Prices include GST');
    expect(screen.getByText(/You save ₹66/)).toBeInTheDocument();
  });

  it('shows delivery as Free when the free-delivery threshold waives it', () => {
    const pricing = calculatePricing({
      lines: [{ variantId: 'v1', quantity: 1, unitMrpPaise: 25000, unitPricePaise: 25000, discountBps: 0, taxBps: 0 }],
      zone,
      distanceKm: 1,
      commissionBps: 0,
    });
    render(<PriceBreakdown data={pricingToBreakdown(pricing)} />);
    expect(screen.getByTestId('delivery')).toHaveTextContent('Free');
    expect(screen.queryByTestId('savings')).not.toBeInTheDocument();
    expect(screen.queryByTestId('coupon')).not.toBeInTheDocument();
  });

  it('maps a placed order and detects tax-inclusive totals', () => {
    const order = {
      itemsTotalPaise: 20000,
      discountPaise: 1500,
      couponCode: null,
      couponDiscountPaise: 0,
      deliveryFeePaise: 0,
      handlingFeePaise: 500,
      taxPaise: 952,
      totalPaise: 20500,
    } as OrderDetailDTO;
    const data = orderToBreakdown(order);
    expect(data.taxIncluded).toBe(true);
    render(<PriceBreakdown data={data} showTitle={false} />);
    expect(screen.queryByText('Bill details')).not.toBeInTheDocument();
    expect(screen.getByTestId('total')).toHaveTextContent('₹205');
    expect(screen.getByTestId('delivery')).toHaveTextContent('₹0');
  });
});
