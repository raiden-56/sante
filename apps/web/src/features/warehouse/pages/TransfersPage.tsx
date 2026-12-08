import { useEffect, useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, Pagination, Stack, TextField, Typography } from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import CallReceivedIcon from '@mui/icons-material/CallReceived';
import CallMadeIcon from '@mui/icons-material/CallMade';
import { useTranslation } from 'react-i18next';
import { stockTransferSchema } from '@santhe/shared';
import { errorMessage } from '@/shared/api/baseApi';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { EmptyState, ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { useToast } from '@/shared/components/Toast';
import { useWhCreateTransferMutation, useWhTransferActionMutation, useWhTransferDestinationsQuery, useWhTransfersQuery } from '../api';
import type { Transfer, TransferStatus } from '../types';
import { useWarehouse } from '../WarehouseLayout';
import { VariantLookup } from '../components/VariantLookup';
import { fmtDate } from '../utils';

const STATUS_TONE: Record<TransferStatus, 'default' | 'info' | 'success' | 'error' | 'warning'> = {
  REQUESTED: 'warning',
  IN_TRANSIT: 'info',
  RECEIVED: 'success',
  CANCELLED: 'error',
};

export function TransfersPage() {
  const { t } = useTranslation('warehouse');
  const { warehouseId } = useWarehouse();
  const [direction, setDirection] = useState<'IN' | 'OUT' | undefined>(undefined);
  const [page, setPage] = useState(1);
  const [creating, setCreating] = useState(false);
  const [action, setAction] = useState<{ transfer: Transfer; kind: 'receive' | 'cancel' } | null>(null);
  const { data, isLoading, error, refetch } = useWhTransfersQuery({ warehouseId, direction, page, pageSize: 20 });
  const [run, { isLoading: running }] = useWhTransferActionMutation();
  const toast = useToast();

  useEffect(() => setPage(1), [direction]);

  return (
    <Box>
      <PageHeader
        title={t('transfers.title')}
        subtitle={t('transfers.subtitle')}
        actions={
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>
            {t('transfers.create')}
          </Button>
        }
      />
      <Box className="mb-3 flex flex-wrap gap-2">
        {([undefined, 'IN', 'OUT'] as const).map((d) => (
          <Chip
            key={d ?? 'all'}
            label={t(`transfers.direction.${d ?? 'all'}`)}
            color={direction === d ? 'primary' : 'default'}
            variant={direction === d ? 'filled' : 'outlined'}
            onClick={() => setDirection(d)}
          />
        ))}
      </Box>
      {isLoading ? (
        <LoadingSkeleton count={4} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : !data?.data.length ? (
        <Card>
          <EmptyState title={t('transfers.empty')} />
        </Card>
      ) : (
        <Stack spacing={1.5}>
          {data.data.map((tr) => (
            <TransferCard key={tr.id} transfer={tr} onAction={(kind) => setAction({ transfer: tr, kind })} />
          ))}
          {data.meta.totalPages > 1 && <Pagination count={data.meta.totalPages} page={page} onChange={(_, p) => setPage(p)} sx={{ alignSelf: 'center' }} />}
        </Stack>
      )}
      <CreateTransferDialog open={creating} onClose={() => setCreating(false)} />
      <ConfirmationDialog
        open={!!action}
        destructive={action?.kind === 'cancel'}
        loading={running}
        title={action?.kind === 'receive' ? t('transfers.receiveTitle') : t('transfers.cancelTitle')}
        body={action?.kind === 'receive' ? t('transfers.receiveBody') : t('transfers.cancelBody')}
        confirmLabel={action?.kind === 'receive' ? t('transfers.receive') : t('transfers.cancel')}
        onClose={() => setAction(null)}
        onConfirm={() => {
          if (!action) return;
          run({ transferId: action.transfer.id, action: action.kind })
            .unwrap()
            .then(() => {
              toast(action.kind === 'receive' ? t('transfers.received') : t('transfers.cancelled'), 'success');
              setAction(null);
            })
            .catch((err: unknown) => toast(errorMessage(err), 'error'));
        }}
      />
    </Box>
  );
}

function TransferCard({ transfer: tr, onAction }: { transfer: Transfer; onAction: (k: 'receive' | 'cancel') => void }) {
  const { t, i18n } = useTranslation('warehouse');
  const incoming = tr.direction === 'IN';
  const open = tr.status === 'IN_TRANSIT' || tr.status === 'REQUESTED';
  return (
    <Card>
      <CardContent>
        <Box className="flex flex-wrap items-center justify-between gap-2">
          <Box className="flex items-center gap-1.5">
            {incoming ? <CallReceivedIcon color="primary" /> : <CallMadeIcon color="secondary" />}
            <Typography fontWeight={700}>{incoming ? t('transfers.from', { name: `${tr.from.code} ${tr.from.name}` }) : t('transfers.toName', { name: `${tr.to.code} ${tr.to.name}` })}</Typography>
          </Box>
          <Chip size="small" variant="outlined" color={STATUS_TONE[tr.status]} label={t(`transfers.statuses.${tr.status}`)} />
        </Box>
        <Typography variant="caption" color="text.secondary">
          {fmtDate(tr.createdAt, i18n.language, true)}
          {tr.createdBy ? ` · ${tr.createdBy}` : ''}
        </Typography>
        <Box sx={{ mt: 1 }}>
          {tr.items.map((i) => (
            <Typography key={i.variantId} variant="body2">
              {i.qty} × {i.productName} · {i.variantLabel} <Typography component="span" variant="caption" color="text.secondary">({i.sku})</Typography>
            </Typography>
          ))}
        </Box>
        {open && (
          <Box className="mt-2 flex flex-wrap gap-2">
            {incoming && tr.status === 'IN_TRANSIT' && (
              <Button variant="contained" onClick={() => onAction('receive')}>
                {t('transfers.receive')}
              </Button>
            )}
            {!incoming && (
              <Button variant="outlined" color="error" onClick={() => onAction('cancel')}>
                {t('transfers.cancel')}
              </Button>
            )}
          </Box>
        )}
      </CardContent>
    </Card>
  );
}

interface Line {
  variantId: string;
  label: string;
  available: number;
  qty: string;
}

function CreateTransferDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation('warehouse');
  const toast = useToast();
  const { warehouseId } = useWarehouse();
  const { data: destinations, isLoading: loadingDest } = useWhTransferDestinationsQuery({ warehouseId }, { skip: !open });
  const [create, { isLoading, error, reset }] = useWhCreateTransferMutation();
  const [to, setTo] = useState('');
  const [lines, setLines] = useState<Line[]>([]);
  const [invalid, setInvalid] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTo('');
    setLines([]);
    setInvalid(false);
    reset();
  }, [open, reset]);

  const submit = async () => {
    const payload = { toWarehouseId: to, items: lines.map((l) => ({ variantId: l.variantId, qty: Math.floor(Number(l.qty)) })) };
    const ok = stockTransferSchema.safeParse(payload).success && lines.every((l) => Number(l.qty) <= l.available);
    if (!ok) {
      setInvalid(true);
      return;
    }
    try {
      await create({ warehouseId, ...payload }).unwrap();
      toast(t('transfers.created'), 'success');
      onClose();
    } catch {
      /* inline */
    }
  };

  return (
    <Dialog open={open} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t('transfers.create')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          {!loadingDest && destinations?.length === 0 ? (
            <Alert severity="info">{t('transfers.noDestinations')}</Alert>
          ) : (
            <TextField select label={t('transfers.to')} value={to} onChange={(e) => setTo(e.target.value)} error={invalid && !to}>
              {destinations?.map((d) => (
                <MenuItem key={d.id} value={d.id}>
                  {d.code} · {d.name}
                </MenuItem>
              ))}
            </TextField>
          )}
          <VariantLookup
            autoFocus={false}
            onFound={(r) => {
              const available = r.inventory?.availableQty ?? 0;
              setLines((ls) =>
                ls.some((l) => l.variantId === r.variant.id)
                  ? ls.map((l) => (l.variantId === r.variant.id ? { ...l, qty: String(Math.min(available, Number(l.qty) + 1)) } : l))
                  : [...ls, { variantId: r.variant.id, label: `${r.variant.productName} · ${r.variant.label}`, available, qty: available > 0 ? '1' : '0' }],
              );
            }}
          />
          {lines.map((l, i) => {
            const bad = invalid && (!(Number(l.qty) > 0) || Number(l.qty) > l.available);
            return (
              <Box key={l.variantId} className="flex items-center gap-2">
                <Box sx={{ flex: 1, minWidth: 0 }}>
                  <Typography variant="body2" fontWeight={600} noWrap>
                    {l.label}
                  </Typography>
                  <Typography variant="caption" color="text.secondary">
                    {t('transfers.available', { qty: l.available })}
                  </Typography>
                </Box>
                <TextField
                  size="small"
                  label={t('common.qty')}
                  value={l.qty}
                  error={bad}
                  sx={{ width: 96 }}
                  onChange={(e) => setLines((ls) => ls.map((x, idx) => (idx === i ? { ...x, qty: e.target.value.replace(/\D/g, '') } : x)))}
                  slotProps={{ htmlInput: { inputMode: 'numeric' } }}
                />
                <IconButton aria-label={t('common.remove')} onClick={() => setLines((ls) => ls.filter((_, idx) => idx !== i))}>
                  <DeleteOutlineIcon />
                </IconButton>
              </Box>
            );
          })}
          {error && <Alert severity="error">{errorMessage(error)}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button variant="contained" disabled={isLoading || lines.length === 0 || !to} onClick={() => void submit()}>
          {t('transfers.create')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
