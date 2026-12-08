import { useState } from 'react';
import { Box, FormHelperText, LinearProgress, List, ListItemButton, ListItemText, Paper, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { errorMessage } from '@/shared/api/baseApi';
import { useLazyWhCatalogSearchQuery, useLazyWhLookupQuery } from '../api';
import type { LookupResult } from '../types';
import { useWarehouse } from '../WarehouseLayout';
import { ScanInput } from './ScanInput';

/**
 * Scan / type a barcode or SKU and resolve it to a catalogue variant (+ this warehouse's stock row).
 * When nothing matches exactly, falls back to a name search and lets the user pick from the matches.
 */
export function VariantLookup({ onFound, label, keepFocus, autoFocus }: { onFound: (r: LookupResult) => void; label?: string; keepFocus?: boolean; autoFocus?: boolean }) {
  const { t } = useTranslation('warehouse');
  const { warehouseId } = useWarehouse();
  const [lookup, { isFetching }] = useLazyWhLookupQuery();
  const [search, { isFetching: searching }] = useLazyWhCatalogSearchQuery();
  const [error, setError] = useState<string | null>(null);
  const [matches, setMatches] = useState<LookupResult[]>([]);

  const pick = (r: LookupResult) => {
    setMatches([]);
    onFound(r);
  };

  const onScan = async (code: string) => {
    setError(null);
    setMatches([]);
    try {
      pick(await lookup({ warehouseId, barcode: code }, true).unwrap());
    } catch (err) {
      const status = (err as { status?: number }).status;
      if (status !== 404) {
        setError(errorMessage(err));
        navigator.vibrate?.(200);
        return;
      }
      // No exact barcode/SKU: try the product name (only useful for typed text, not scanner digits).
      if (code.trim().length >= 2 && !/^\d{8,14}$/.test(code.trim())) {
        try {
          const res = await search({ warehouseId, q: code.trim(), pageSize: 8 }, true).unwrap();
          if (res.data.length === 1) return pick(res.data[0]!);
          if (res.data.length > 1) return setMatches(res.data);
          setError(t('scan.noMatches', { code }));
          return;
        } catch (e) {
          setError(errorMessage(e));
          return;
        }
      }
      setError(t('scan.notFound', { code }));
      navigator.vibrate?.(200);
    }
  };

  return (
    <Box>
      <ScanInput onScan={(c) => void onScan(c)} label={label} keepFocus={keepFocus && matches.length === 0} autoFocus={autoFocus} />
      {(isFetching || searching) && <LinearProgress sx={{ mt: 0.5 }} />}
      {error && (
        <FormHelperText error role="alert">
          {error}
        </FormHelperText>
      )}
      {matches.length > 0 && (
        <Paper variant="outlined" sx={{ mt: 1 }}>
          <Typography variant="caption" color="text.secondary" sx={{ px: 2, pt: 1, display: 'block' }}>
            {t('scan.searchResults')}
          </Typography>
          <List dense disablePadding>
            {matches.map((m) => (
              <ListItemButton key={m.variant.id} onClick={() => pick(m)} sx={{ minHeight: 48 }}>
                <ListItemText primary={`${m.variant.productName} · ${m.variant.label}`} secondary={`${m.variant.sku}${m.variant.barcode ? ` · ${m.variant.barcode}` : ''}`} />
              </ListItemButton>
            ))}
          </List>
        </Paper>
      )}
    </Box>
  );
}
