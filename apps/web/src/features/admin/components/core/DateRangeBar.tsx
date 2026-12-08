import { useEffect, useState } from 'react';
import { Box, Button, ButtonGroup, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { useListParams } from '../../hooks/useListParams';
import { daysAgoInput, istDateInput } from '../../utils/format';

/** Range in the URL (`from`, `to` as YYYY-MM-DD, IST days). Defaults to the last `defaultDays` days. */
export function useDateRange(defaultDays = 30) {
  const lp = useListParams();
  const from = lp.get('from') ?? daysAgoInput(defaultDays - 1);
  const to = lp.get('to') ?? istDateInput();
  return { from, to, explicit: !!(lp.get('from') || lp.get('to')), set: (f: string | undefined, t: string | undefined) => lp.set({ from: f, to: t }) };
}

export function presetRange(days: number | 'month', now = new Date()): { from: string; to: string } {
  const to = istDateInput(now);
  if (days === 'month') return { from: `${to.slice(0, 8)}01`, to };
  return { from: istDateInput(new Date(now.getTime() - (days - 1) * 86_400_000)), to };
}

/** Preset buttons + custom from/to date inputs, synced to the URL. Wraps on phones. */
export function DateRangeBar({ defaultDays = 30, optional = false }: { defaultDays?: number; optional?: boolean }) {
  const { t } = useTranslation('admin');
  const range = useDateRange(defaultDays);
  const [from, setFrom] = useState(optional && !range.explicit ? '' : range.from);
  const [to, setTo] = useState(optional && !range.explicit ? '' : range.to);
  useEffect(() => {
    setFrom(optional && !range.explicit ? '' : range.from);
    setTo(optional && !range.explicit ? '' : range.to);
  }, [range.from, range.to, range.explicit, optional]);

  const presets: Array<{ key: string; value: number | 'month' }> = [
    { key: 'last7', value: 7 },
    { key: 'last30', value: 30 },
    { key: 'last90', value: 90 },
    { key: 'thisMonth', value: 'month' },
  ];
  const active = (p: number | 'month') => {
    if (optional && !range.explicit) return false;
    const r = presetRange(p);
    return r.from === range.from && r.to === range.to;
  };
  const invalid = !!from && !!to && from > to;

  return (
    <Box className="flex flex-wrap items-center gap-2" role="group" aria-label={t('core.dateRange')}>
      <ButtonGroup size="small" variant="outlined" aria-label={t('core.presets')} sx={{ flexWrap: 'wrap' }}>
        {presets.map((p) => (
          <Button
            key={p.key}
            variant={active(p.value) ? 'contained' : 'outlined'}
            aria-pressed={active(p.value)}
            onClick={() => {
              const r = presetRange(p.value);
              range.set(r.from, r.to);
            }}
          >
            {t(`common.${p.key}`)}
          </Button>
        ))}
      </ButtonGroup>
      <TextField
        type="date"
        size="small"
        label={t('common.from')}
        value={from}
        onChange={(e) => setFrom(e.target.value)}
        slotProps={{ inputLabel: { shrink: true } }}
        sx={{ width: 160 }}
        fullWidth={false}
      />
      <TextField
        type="date"
        size="small"
        label={t('common.to')}
        value={to}
        onChange={(e) => setTo(e.target.value)}
        slotProps={{ inputLabel: { shrink: true } }}
        sx={{ width: 160 }}
        fullWidth={false}
        error={invalid}
      />
      <Button size="small" variant="outlined" disabled={invalid} onClick={() => range.set(from || undefined, to || undefined)}>
        {t('common.apply')}
      </Button>
      {optional && range.explicit && (
        <Button size="small" onClick={() => range.set(undefined, undefined)}>
          {t('common.clear')}
        </Button>
      )}
    </Box>
  );
}
