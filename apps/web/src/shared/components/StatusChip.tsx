import { Chip, type ChipProps } from '@mui/material';
import { useTranslation } from 'react-i18next';

type Tone = 'success' | 'warning' | 'error' | 'info' | 'default' | 'primary' | 'secondary';

const TONE: Record<string, Tone> = {
  DELIVERED: 'success',
  VERIFIED: 'success',
  APPROVED: 'success',
  ACTIVE: 'success',
  RESOLVED: 'success',
  PAID: 'success',
  PROCESSED: 'success',
  PLACED: 'info',
  ACCEPTED: 'info',
  PREPARING: 'info',
  PACKED: 'primary',
  RIDER_ASSIGNED: 'primary',
  PICKED_UP: 'primary',
  OUT_FOR_DELIVERY: 'primary',
  OFFERED: 'info',
  IN_PROGRESS: 'info',
  OPEN: 'info',
  PENDING: 'warning',
  AWAITING_VERIFICATION: 'warning',
  PARTIALLY_PAID: 'warning',
  REQUESTED: 'warning',
  PROCESSING: 'warning',
  AWAITING_CUSTOMER: 'warning',
  ON_HOLD: 'warning',
  DRAFT: 'default',
  CLOSED: 'default',
  REFUNDED: 'default',
  REASSIGNED: 'default',
  CANCELLED: 'error',
  REJECTED: 'error',
  FAILED: 'error',
  DISPUTED: 'error',
  SUSPENDED: 'error',
};

/** Consistent, translated status label for orders, payments, approvals, tickets. */
export function StatusChip({ status, size = 'small', ...rest }: { status: string } & Omit<ChipProps, 'label' | 'color'>) {
  const { t } = useTranslation();
  return (
    <Chip
      size={size}
      variant="outlined"
      color={TONE[status] ?? 'default'}
      label={t(`status.${status}`, { defaultValue: status.replace(/_/g, ' ').toLowerCase() })}
      {...rest}
    />
  );
}
