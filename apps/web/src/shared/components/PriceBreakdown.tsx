import { Box, Divider, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { formatINR, type OrderDetailDTO, type PricingResult } from '@santhe/shared';

/** Normalised bill shape shared by cart previews (PricingResult) and placed orders (OrderDetailDTO). */
export interface PriceBreakdownData {
  /** Sum of MRP × qty. Omit when unknown (placed orders). */
  mrpTotalPaise?: number;
  /** Sum of selling price × qty after location discounts. */
  itemsTotalPaise: number;
  /** MRP − selling price. */
  productSavingsPaise: number;
  couponCode: string | null;
  couponDiscountPaise: number;
  deliveryFeePaise: number;
  /** True when a delivery fee would apply but was waived (free-delivery threshold or coupon). */
  deliveryFeeWaived: boolean;
  handlingFeePaise: number;
  /** GST contained in (or added to) the item prices. */
  taxPaise: number;
  /** Indian MRPs include GST, so normally true. */
  taxIncluded: boolean;
  totalPaise: number;
}

export const pricingToBreakdown = (p: PricingResult): PriceBreakdownData => ({
  mrpTotalPaise: p.mrpTotalPaise,
  itemsTotalPaise: p.itemsTotalPaise,
  productSavingsPaise: p.productSavingsPaise,
  couponCode: p.couponCode,
  couponDiscountPaise: p.couponDiscountPaise,
  deliveryFeePaise: p.deliveryFeePaise,
  deliveryFeeWaived: p.deliveryFeeWaived,
  handlingFeePaise: p.handlingFeePaise,
  taxPaise: p.taxPaise,
  taxIncluded: p.taxIncluded,
  totalPaise: p.totalPaise,
});

export const orderToBreakdown = (o: OrderDetailDTO): PriceBreakdownData => {
  const extras = o.itemsTotalPaise - o.couponDiscountPaise + o.deliveryFeePaise + o.handlingFeePaise;
  return {
    itemsTotalPaise: o.itemsTotalPaise,
    productSavingsPaise: o.discountPaise,
    couponCode: o.couponCode,
    couponDiscountPaise: o.couponDiscountPaise,
    deliveryFeePaise: o.deliveryFeePaise,
    deliveryFeeWaived: false,
    handlingFeePaise: o.handlingFeePaise,
    taxPaise: o.taxPaise,
    // when the stored total already equals items + fees, GST was inside the prices
    taxIncluded: o.totalPaise === extras,
    totalPaise: o.totalPaise,
  };
};

export interface PriceBreakdownProps {
  data: PriceBreakdownData;
  /** Show the "Bill details" heading. Default true. */
  showTitle?: boolean;
}

function Row({ label, value, tone, testId }: { label: string; value: string; tone?: 'success' | 'muted'; testId?: string }) {
  return (
    <Box className="flex items-baseline justify-between gap-3" data-testid={testId}>
      <Typography variant="body2" color={tone === 'muted' ? 'text.secondary' : 'text.primary'}>
        {label}
      </Typography>
      <Typography variant="body2" fontWeight={500} color={tone === 'success' ? 'success.main' : tone === 'muted' ? 'text.secondary' : 'text.primary'}>
        {value}
      </Typography>
    </Box>
  );
}

/**
 * Bill: items (MRP and discount), coupon, delivery fee (or "Free" when waived), handling charge,
 * GST note and total to pay. All values are server-computed paise; this component does no maths
 * except the "you save" sum.
 */
export function PriceBreakdown({ data, showTitle = true }: PriceBreakdownProps) {
  const { t } = useTranslation('customer');
  const totalSavings = data.productSavingsPaise + data.couponDiscountPaise;

  return (
    <Box className="flex flex-col gap-1.5" component="section" aria-label={t('price.title')}>
      {showTitle && (
        <Typography variant="h5" component="h3" sx={{ mb: 0.5 }}>
          {t('price.title')}
        </Typography>
      )}
      {data.mrpTotalPaise != null && data.productSavingsPaise > 0 && <Row label={t('price.mrpTotal')} value={formatINR(data.mrpTotalPaise)} tone="muted" />}
      {data.productSavingsPaise > 0 && <Row label={t('price.savings')} value={`−${formatINR(data.productSavingsPaise)}`} tone="success" testId="savings" />}
      <Row label={t('price.items')} value={formatINR(data.itemsTotalPaise)} testId="items" />
      {data.couponCode && data.couponDiscountPaise > 0 && (
        <Row label={t('price.coupon', { code: data.couponCode })} value={`−${formatINR(data.couponDiscountPaise)}`} tone="success" testId="coupon" />
      )}
      <Row
        label={t('price.delivery')}
        value={data.deliveryFeePaise === 0 && (data.deliveryFeeWaived || data.couponCode) ? t('price.deliveryFree') : formatINR(data.deliveryFeePaise)}
        tone={data.deliveryFeePaise === 0 ? 'success' : undefined}
        testId="delivery"
      />
      {data.handlingFeePaise > 0 && <Row label={t('price.handling')} value={formatINR(data.handlingFeePaise)} testId="handling" />}
      {!data.taxIncluded && data.taxPaise > 0 && <Row label={t('price.gst')} value={formatINR(data.taxPaise)} />}
      <Divider sx={{ my: 0.5 }} />
      <Box className="flex items-baseline justify-between" data-testid="total">
        <Typography fontWeight={700}>{t('price.total')}</Typography>
        <Typography fontWeight={800} fontSize={18}>
          {formatINR(data.totalPaise)}
        </Typography>
      </Box>
      {data.taxIncluded && data.taxPaise > 0 && (
        <Typography variant="caption" color="text.secondary" data-testid="gst-note">
          {t('price.gstIncluded', { amount: formatINR(data.taxPaise) })}
        </Typography>
      )}
      {totalSavings > 0 && (
        <Box sx={{ mt: 0.5, px: 1.5, py: 1, borderRadius: 1, bgcolor: 'rgba(42,113,73,0.10)', color: 'success.main' }}>
          <Typography variant="body2" fontWeight={600}>
            {t('price.youSave', { amount: formatINR(totalSavings) })}
          </Typography>
        </Box>
      )}
    </Box>
  );
}
