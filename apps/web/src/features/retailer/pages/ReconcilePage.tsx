import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Alert,
  Box,
  Button,
  Card,
  Pagination,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { useTranslation } from 'react-i18next';
import { errorMessage } from '@/shared/api/baseApi';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { EmptyState, ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { useToast } from '@/shared/components/Toast';
import { useRetailerInventoryQuery, useRetailerReconcileMutation } from '../api';
import { useCurrentShop } from '../hooks/useCurrentShop';
import type { InventoryRowDTO, ReconcileResultDTO } from '../types';
import { countDifferences } from '../utils';

/**
 * Stock count: enter what is physically on the shelf, review the differences, apply them as
 * "Stock count" adjustments in one go. Counts survive paging and searching until applied.
 */
export function ReconcilePage() {
  const { t } = useTranslation('retailer');
  const toast = useToast();
  const { shopId } = useCurrentShop();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [page, setPage] = useState(1);
  const [counted, setCounted] = useState<Record<string, string>>({});
  const [seen, setSeen] = useState<Record<string, InventoryRowDTO>>({});
  const [confirm, setConfirm] = useState(false);
  const [result, setResult] = useState<ReconcileResultDTO | null>(null);
  const [reconcile, { isLoading, error }] = useRetailerReconcileMutation();

  useEffect(() => {
    const h = setTimeout(() => setDebounced(q.trim()), 300);
    return () => clearTimeout(h);
  }, [q]);
  useEffect(() => setPage(1), [debounced]);

  const list = useRetailerInventoryQuery({ shopId, q: debounced || undefined, page, pageSize: 50 });

  useEffect(() => {
    const rows = list.data?.data;
    if (rows) setSeen((s) => ({ ...s, ...Object.fromEntries(rows.map((r) => [r.variantId, r])) }));
  }, [list.data]);

  const diffs = useMemo(() => countDifferences(Object.values(seen), counted), [seen, counted]);
  const changes = diffs.filter((d) => d.delta !== 0);

  const apply = async () => {
    try {
      const r = await reconcile({ shopId, counts: diffs.map((d) => ({ variantId: d.variantId, countedQty: d.counted })) }).unwrap();
      setResult(r);
      setCounted({});
      setConfirm(false);
      toast(t('reconcile.result', { count: r.adjusted }), 'success');
    } catch {
      setConfirm(false);
    }
  };

  return (
    <Box>
      <Button component={RouterLink} to="/retailer/inventory" startIcon={<ArrowBackIcon />} sx={{ mb: 1, ml: -1 }}>
        {t('inventory.title')}
      </Button>
      <PageHeader title={t('reconcile.title')} subtitle={t('reconcile.subtitle')} />
      <Alert severity="info" sx={{ mb: 2 }}>
        {t('reconcile.hint')}
      </Alert>
      {result && (
        <Alert severity="success" sx={{ mb: 2 }} onClose={() => setResult(null)}>
          {t('reconcile.result', { count: result.adjusted })}
          {result.lines
            .filter((l) => l.delta !== 0)
            .slice(0, 10)
            .map((l) => (
              <Typography key={l.variantId} variant="caption" component="div">
                {seen[l.variantId]?.productName ?? l.variantId}: {l.before} → {l.counted} ({l.delta > 0 ? `+${l.delta}` : l.delta})
              </Typography>
            ))}
        </Alert>
      )}
      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {errorMessage(error)}
        </Alert>
      )}
      <TextField size="small" placeholder={t('reconcile.search')} value={q} onChange={(e) => setQ(e.target.value)} sx={{ mb: 2, maxWidth: 320 }} />
      <Card>
        {list.isLoading && <Box sx={{ p: 2 }}><LoadingSkeleton variant="table" count={6} /></Box>}
        {list.error && <Box sx={{ p: 2 }}><ErrorState error={list.error} onRetry={() => void list.refetch()} /></Box>}
        {list.data && list.data.data.length === 0 && <EmptyState title={t('inventory.noMatch')} />}
        <Stack>
          {list.data?.data.map((r) => {
            const d = diffs.find((x) => x.variantId === r.variantId);
            return (
              <Box key={r.variantId} className="flex items-center justify-between gap-3 px-3 py-2" sx={{ borderBottom: 1, borderColor: 'divider' }}>
                <Box sx={{ minWidth: 0, flex: 1 }}>
                  <Typography variant="body2" fontWeight={600} sx={{ wordBreak: 'break-word' }}>
                    {r.productName}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {r.variantLabel} · {t('reconcile.system', { count: r.availableQty })}
                  </Typography>
                  {d && d.delta !== 0 && (
                    <Typography variant="caption" component="div" color={d.delta > 0 ? 'success.main' : 'error.main'} fontWeight={600}>
                      {t('reconcile.difference', { delta: d.delta > 0 ? `+${d.delta}` : String(d.delta) })}
                    </Typography>
                  )}
                </Box>
                <TextField
                  size="small"
                  label={t('reconcile.counted')}
                  value={counted[r.variantId] ?? ''}
                  onChange={(e) => setCounted((c) => ({ ...c, [r.variantId]: e.target.value.replace(/[^\d]/g, '') }))}
                  sx={{ width: 104, flexShrink: 0 }}
                  slotProps={{ htmlInput: { inputMode: 'numeric', 'aria-label': t('reconcile.countedFor', { name: r.productName }) } }}
                />
              </Box>
            );
          })}
        </Stack>
        {list.data && list.data.meta.totalPages > 1 && (
          <Box className="flex justify-center p-2">
            <Pagination count={list.data.meta.totalPages} page={page} onChange={(_, p) => setPage(p)} size="small" />
          </Box>
        )}
      </Card>
      <Box className="sticky bottom-0 mt-3 flex flex-wrap items-center justify-between gap-2 py-3" sx={{ bgcolor: 'background.default' }}>
        <Typography variant="body2">{t('reconcile.summary', { counted: diffs.length, changes: changes.length })}</Typography>
        <Box className="flex gap-2">
          <Button onClick={() => setCounted({})} disabled={!diffs.length || isLoading}>
            {t('reconcile.clear')}
          </Button>
          <Button variant="contained" disabled={!diffs.length || isLoading} onClick={() => setConfirm(true)}>
            {isLoading ? t('reconcile.submitting') : t('reconcile.submit')}
          </Button>
        </Box>
      </Box>
      <ConfirmationDialog
        open={confirm}
        title={t('reconcile.confirmTitle')}
        body={t('reconcile.confirmBody', { count: changes.length })}
        confirmLabel={t('reconcile.submit')}
        loading={isLoading}
        onClose={() => setConfirm(false)}
        onConfirm={() => void apply()}
      />
    </Box>
  );
}
