import { useState, type ReactNode } from 'react';
import { Alert, Box, Button, Card, CardContent, Chip, IconButton, LinearProgress, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import CheckCircleIcon from '@mui/icons-material/CheckCircle';
import Inventory2OutlinedIcon from '@mui/icons-material/Inventory2Outlined';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { errorMessage } from '@/shared/api/baseApi';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useToast } from '@/shared/components/Toast';
import { useWhMarkItemsMutation, useWhPickQueueQuery, useWhRequestRiderMutation, useWhTransitionMutation } from '../api';
import { usePickSession } from '../hooks/usePickSession';
import type { PickLine, PickOrder } from '../types';
import { useWarehouse } from '../WarehouseLayout';
import { ScanInput } from '../components/ScanInput';

const BIG = { minHeight: 56, fontSize: '1.1rem' } as const;

export function PickOrderPage() {
  const { t } = useTranslation('warehouse');
  const navigate = useNavigate();
  const { orderId = '' } = useParams();
  const { warehouseId } = useWarehouse();
  const { data, isLoading, error, refetch } = useWhPickQueueQuery({ warehouseId }, { pollingInterval: 15_000 });
  const [packed, setPacked] = useState<{ id: string; orderNumber: string } | null>(null);

  const order = data?.find((o) => o.id === orderId);
  const nextOrder = data?.find((o) => o.id !== orderId);

  const back = (
    <Button startIcon={<ArrowBackIcon />} onClick={() => navigate('/warehouse/picking')} sx={{ mb: 1 }}>
      {t('picking.back')}
    </Button>
  );

  if (packed && packed.id === orderId) return <PackedDone packed={packed} nextId={nextOrder?.id} back={back} />;
  if (isLoading) return <LoadingSkeleton variant="detail" />;
  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (!order) {
    return (
      <Box>
        {back}
        <EmptyState title={t('picking.notInQueue')} />
      </Box>
    );
  }
  return <PickSession key={order.id} order={order} back={back} onPacked={() => setPacked({ id: order.id, orderNumber: order.orderNumber })} />;
}

function PickSession({ order, back, onPacked }: { order: PickOrder; back: ReactNode; onPacked: () => void }) {
  const { t } = useTranslation('warehouse');
  const toast = useToast();
  const { state, dispatch, progress, clear } = usePickSession(order.id, order.items);
  const [transition, { isLoading: moving }] = useWhTransitionMutation();
  const [markItems, { isLoading: marking }] = useWhMarkItemsMutation();
  const [unavailable, setUnavailable] = useState<PickLine | null>(null);

  const canScan = order.status === 'PREPARING';
  const lineById = (id: string | null | undefined) => order.items.find((l) => l.id === id);

  const move = async (to: 'ACCEPTED' | 'PREPARING' | 'PACKED') => {
    try {
      await transition({ orderId: order.id, to }).unwrap();
      if (to === 'PACKED') {
        clear();
        toast(t('picking.packedDone'), 'success');
        onPacked();
      }
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const errorText = (() => {
    const e = state.error;
    if (!e) return null;
    const line = 'lineId' in e ? lineById(e.lineId) : undefined;
    if (e.kind === 'WRONG_ITEM') return t('picking.wrongItem', { code: e.code });
    if (e.kind === 'OVER_PICK') return t('picking.overPick', { qty: line?.quantity ?? 0, product: line?.productName ?? '' });
    return t('picking.lineUnavailable', { product: line?.productName ?? '' });
  })();

  const lastLine = lineById(state.lastLineId);

  return (
    <Box sx={{ maxWidth: 900, mx: 'auto', pb: 12 }}>
      {back}
      <Box className="mb-2 flex flex-wrap items-center gap-2">
        <Typography variant="h2" component="h1" sx={{ fontFamily: 'monospace' }}>
          {order.orderNumber}
        </Typography>
        <StatusChip status={order.status} size="medium" />
        <Chip label={order.paymentType === 'COD' ? t('picking.cod') : t('picking.upi')} variant="outlined" />
      </Box>

      <Card sx={{ mb: 2, position: 'sticky', top: 64, zIndex: 2 }}>
        <CardContent>
          <Box className="mb-2 flex items-center justify-between gap-2">
            <Typography variant="h4">{t('picking.progress', { picked: progress.pickedUnits, total: progress.totalUnits })}</Typography>
            {progress.pickedUnits > 0 && (
              <Button size="small" onClick={() => dispatch({ type: 'RESET' })}>
                {t('picking.reset')}
              </Button>
            )}
          </Box>
          <LinearProgress
            variant="determinate"
            value={progress.totalUnits ? (progress.pickedUnits / progress.totalUnits) * 100 : 0}
            sx={{ height: 10, borderRadius: 1, mb: 2 }}
            color={progress.complete ? 'success' : 'primary'}
          />
          {canScan ? (
            <ScanInput big keepFocus onScan={(code) => dispatch({ type: 'SCAN', code })} />
          ) : (
            <Alert severity="info">{order.status === 'PLACED' ? t('picking.acceptFirst') : t('picking.startFirst')}</Alert>
          )}
          {errorText && (
            <Alert severity="error" variant="filled" sx={{ mt: 1.5, fontSize: '1.05rem' }} onClose={() => dispatch({ type: 'CLEAR_ERROR' })} role="alert">
              {errorText}
            </Alert>
          )}
          {!errorText && lastLine && state.scanSeq > 0 && (
            <Alert severity="success" sx={{ mt: 1.5 }} role="status">
              {t('picking.scanned', { product: `${lastLine.productName} ${lastLine.variantLabel}` })}
            </Alert>
          )}
        </CardContent>
      </Card>

      <Box className="flex flex-col gap-2">
        {state.lines.map((l) => {
          const line = order.items.find((x) => x.id === l.id)!;
          const picked = state.picked[l.id] ?? 0;
          const done = !l.isUnavailable && picked >= l.quantity;
          const highlight = state.lastLineId === l.id;
          return (
            <Card
              key={l.id}
              sx={{
                borderWidth: 2,
                borderColor: l.isUnavailable ? 'divider' : done ? 'success.main' : highlight ? 'primary.main' : 'divider',
                opacity: l.isUnavailable ? 0.55 : 1,
                bgcolor: done ? 'action.hover' : 'background.paper',
              }}
            >
              <CardContent className="flex flex-wrap items-center gap-3" sx={{ '&:last-child': { pb: 2 } }}>
                <Box sx={{ minWidth: 76, textAlign: 'center', bgcolor: 'primary.main', color: 'primary.contrastText', borderRadius: 1, px: 1, py: 1 }}>
                  <Typography variant="caption" component="div" sx={{ opacity: 0.85 }}>
                    {t('picking.bin')}
                  </Typography>
                  <Typography fontWeight={800} sx={{ fontFamily: 'monospace', fontSize: '1.15rem' }}>
                    {line.binLocation ?? '—'}
                  </Typography>
                </Box>
                {line.imageUrl ? (
                  <Box component="img" src={line.imageUrl} alt="" sx={{ width: 56, height: 56, objectFit: 'cover', borderRadius: 1 }} loading="lazy" />
                ) : (
                  <Inventory2OutlinedIcon color="disabled" sx={{ fontSize: 40 }} />
                )}
                <Box sx={{ flex: 1, minWidth: 160 }}>
                  <Typography fontWeight={700} sx={{ fontSize: '1.05rem' }}>
                    {line.productName}
                  </Typography>
                  <Typography color="text.secondary">
                    {line.variantLabel} · {line.sku}
                  </Typography>
                  {l.isUnavailable && <Chip size="small" color="error" label={t('picking.unavailable')} sx={{ mt: 0.5 }} />}
                </Box>
                <Box className="flex items-center gap-1">
                  <IconButton
                    aria-label={`${t('common.remove')} ${line.productName}`}
                    onClick={() => dispatch({ type: 'DEC', lineId: l.id })}
                    disabled={!canScan || l.isUnavailable || picked === 0}
                    sx={{ width: 56, height: 56, border: 1, borderColor: 'divider' }}
                  >
                    <RemoveIcon />
                  </IconButton>
                  <Box sx={{ minWidth: 84, textAlign: 'center' }}>
                    <Typography sx={{ fontSize: '1.9rem', fontWeight: 800, lineHeight: 1 }} color={done ? 'success.main' : 'text.primary'}>
                      {picked}/{l.quantity}
                    </Typography>
                    {done && <CheckCircleIcon color="success" fontSize="small" />}
                  </Box>
                  <IconButton
                    aria-label={`${t('common.add')} ${line.productName}`}
                    onClick={() => dispatch({ type: 'INC', lineId: l.id })}
                    disabled={!canScan || l.isUnavailable || done}
                    sx={{ width: 56, height: 56, border: 1, borderColor: 'divider' }}
                  >
                    <AddIcon />
                  </IconButton>
                </Box>
                {!l.isUnavailable && order.status !== 'PLACED' && (
                  <Button color="error" variant="text" onClick={() => setUnavailable(line)} sx={{ minHeight: 48 }}>
                    {t('picking.markUnavailable')}
                  </Button>
                )}
              </CardContent>
            </Card>
          );
        })}
      </Box>

      <Box
        sx={{
          position: 'fixed',
          left: { xs: 0, md: 248 },
          right: 0,
          bottom: 0,
          p: 2,
          bgcolor: 'background.paper',
          borderTop: 1,
          borderColor: 'divider',
          zIndex: 3,
        }}
      >
        <Box sx={{ maxWidth: 900, mx: 'auto' }}>
          {order.status === 'PLACED' && (
            <Button fullWidth variant="contained" color="secondary" sx={BIG} disabled={moving} onClick={() => void move('ACCEPTED')}>
              {t('picking.accept')}
            </Button>
          )}
          {order.status === 'ACCEPTED' && (
            <Button fullWidth variant="contained" sx={BIG} disabled={moving} onClick={() => void move('PREPARING')}>
              {t('picking.start')}
            </Button>
          )}
          {order.status === 'PREPARING' && (
            <Button fullWidth variant="contained" color="success" sx={BIG} disabled={moving || !progress.complete} onClick={() => void move('PACKED')}>
              {progress.complete ? t('picking.packed') : t('picking.progress', { picked: progress.pickedUnits, total: progress.totalUnits })}
            </Button>
          )}
        </Box>
      </Box>

      <ConfirmationDialog
        open={!!unavailable}
        destructive
        loading={marking}
        title={t('picking.unavailableTitle', { product: unavailable?.productName ?? '' })}
        body={t('picking.unavailableBody')}
        confirmLabel={t('picking.markUnavailable')}
        onClose={() => setUnavailable(null)}
        onConfirm={() => {
          if (!unavailable) return;
          markItems({ orderId: order.id, items: [{ orderItemId: unavailable.id, isUnavailable: true }] })
            .unwrap()
            .then(() => setUnavailable(null))
            .catch((err: unknown) => toast(errorMessage(err), 'error'));
        }}
      />
    </Box>
  );
}

function PackedDone({ packed, nextId, back }: { packed: { id: string; orderNumber: string }; nextId?: string; back: ReactNode }) {
  const { t } = useTranslation('warehouse');
  const toast = useToast();
  const navigate = useNavigate();
  const [requestRider, { isLoading, data }] = useWhRequestRiderMutation();

  return (
    <Box sx={{ maxWidth: 600, mx: 'auto' }}>
      {back}
      <Card>
        <EmptyState
          icon={<CheckCircleIcon fontSize="inherit" />}
          title={`${t('picking.packedDone')} · ${packed.orderNumber}`}
          action={
            <Box className="flex flex-col gap-2" sx={{ minWidth: 260 }}>
              <Button
                variant="contained"
                sx={BIG}
                disabled={isLoading || data?.offered}
                onClick={() =>
                  requestRider({ orderId: packed.id })
                    .unwrap()
                    .then((r) => toast(r.offered ? t('picking.riderRequested') : t('picking.noRider'), r.offered ? 'success' : 'warning'))
                    .catch((err: unknown) => toast(errorMessage(err), 'error'))
                }
              >
                {data?.offered ? t('picking.riderRequested') : t('picking.requestRider')}
              </Button>
              {nextId ? (
                <Button variant="outlined" sx={BIG} onClick={() => navigate(`/warehouse/picking/${nextId}`)}>
                  {t('picking.nextOrder')}
                </Button>
              ) : (
                <Button variant="outlined" sx={BIG} onClick={() => navigate('/warehouse/picking')}>
                  {t('picking.back')}
                </Button>
              )}
            </Box>
          }
        />
      </Card>
    </Box>
  );
}
