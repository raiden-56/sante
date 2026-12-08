import { useEffect, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { useToast } from '@/shared/components/Toast';
import { placedCountRose, playBeep } from '../utils';

/** Beep + toast when the number of PLACED orders for the current shop goes up. Resets on shop change. */
export function useNewOrderAlert(shopId: string, placed: number | undefined) {
  const prev = useRef<{ shopId: string; count: number } | null>(null);
  const toast = useToast();
  const { t } = useTranslation('retailer');

  useEffect(() => {
    if (placed === undefined) return;
    const last = prev.current?.shopId === shopId ? prev.current.count : null;
    if (placedCountRose(last, placed)) {
      playBeep();
      toast(t('orders.newOrderToast', { count: placed }), 'info');
    }
    prev.current = { shopId, count: placed };
  }, [shopId, placed, toast, t]);
}
