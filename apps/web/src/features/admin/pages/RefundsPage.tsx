import { useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  InputAdornment,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { useTranslation } from 'react-i18next';
import { REFUND_STATUSES } from '@santhe/shared';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useToast } from '@/shared/components/Toast';
import { errorMessage } from '@/shared/api/baseApi';
import { coreApi, useCoreCreateRefundMutation, useCoreDecideRefundMutation, useCoreRefundsQuery, type RefundRow } from '../api/coreApi';
import { useListParams } from '../hooks/useListParams';
import { DateRangeBar } from '../components/core/DateRangeBar';
import { FilterSelect, SearchBox } from '../components/core/Filters';
import { OrderDetailDrawer } from '../components/core/OrderDetailDrawer';
import { nextRefundStatuses, type RefundDecision } from '../components/core/helpers';
import { fmtDateTime, formatINR, rupeesInputToPaise } from '../utils/format';

type Decision = RefundDecision;
type Method = 'UPI' | 'CASH' | 'STORE_CREDIT';

function DecisionDialog({ refund, onClose }: { refund: RefundRow; onClose: () => void }) {
  const { t } = useTranslation('admin');
  const toast = useToast();
  const options = nextRefundStatuses(refund.status);
  const [status, setStatus] = useState<Decision>(options[0] ?? 'APPROVED');
  const [method, setMethod] = useState<Method>(refund.paymentType === 'COD' ? 'CASH' : 'UPI');
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [decide, { isLoading }] = useCoreDecideRefundMutation();
  const exceeds = status !== 'REJECTED' && refund.amountPaise > refund.refundablePaise;
  const invalid = (status === 'REJECTED' && note.trim().length < 5) || exceeds;

  const submit = async () => {
    try {
      await decide({
        id: refund.id,
        status,
        method: status === 'PROCESSED' ? method : undefined,
        reference: reference.trim() || undefined,
        note: note.trim() || undefined,
      }).unwrap();
      toast(t('refunds.decided'), 'success');
      onClose();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  return (
    <Dialog open onClose={isLoading ? undefined : onClose} fullWidth maxWidth="xs" aria-labelledby="refund-decision">
      <DialogTitle id="refund-decision">{t('refunds.decideTitle', { number: refund.orderNumber })}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Typography variant="body2">
            {t('refunds.amountLine', { amount: formatINR(refund.amountPaise), refundable: formatINR(refund.refundablePaise), received: formatINR(refund.receivedPaise) })}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {refund.reason}
          </Typography>
          {exceeds && <Alert severity="error">{t('refunds.exceeds')}</Alert>}
          <TextField select label={t('refunds.decision')} value={status} onChange={(e) => setStatus(e.target.value as Decision)}>
            {options.map((o) => (
              <MenuItem key={o} value={o}>
                {t(`refunds.decisionOption.${o}`)}
              </MenuItem>
            ))}
          </TextField>
          {status === 'PROCESSED' && (
            <>
              <TextField select label={t('refunds.method')} value={method} onChange={(e) => setMethod(e.target.value as Method)}>
                {(['UPI', 'CASH', 'STORE_CREDIT'] as const).map((m) => (
                  <MenuItem key={m} value={m}>
                    {t(`refunds.methods.${m}`)}
                  </MenuItem>
                ))}
              </TextField>
              <TextField label={t('refunds.reference')} value={reference} onChange={(e) => setReference(e.target.value)} helperText={t('refunds.referenceHint')} inputProps={{ maxLength: 60 }} />
            </>
          )}
          <TextField
            label={status === 'REJECTED' ? t('refunds.rejectReason') : t('refunds.note')}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            multiline
            minRows={2}
            required={status === 'REJECTED'}
            error={status === 'REJECTED' && note.length > 0 && note.trim().length < 5}
            helperText={status === 'REJECTED' ? t('common.reasonHint') : ' '}
            inputProps={{ maxLength: 500 }}
          />
          {status === 'PROCESSED' && <Alert severity="info">{t('refunds.processedHint')}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button variant="contained" color={status === 'REJECTED' ? 'error' : 'primary'} disabled={invalid || isLoading} onClick={() => void submit()}>
          {isLoading ? t('common.saving') : t(`refunds.decisionOption.${status}`)}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

function NewRefundDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('admin');
  const toast = useToast();
  const [orderNumber, setOrderNumber] = useState('');
  const [amount, setAmount] = useState('');
  const [reason, setReason] = useState('');
  const [lookup, lookupState] = coreApi.endpoints.coreOrders.useLazyQuery();
  const [create, { isLoading }] = useCoreCreateRefundMutation();
  const paise = rupeesInputToPaise(amount);
  const invalid = orderNumber.trim().length < 4 || paise < 1 || reason.trim().length < 5;

  const submit = async () => {
    try {
      const res = await lookup({ q: orderNumber.trim(), pageSize: 5 }).unwrap();
      const match = res.data.find((o) => o.orderNumber.toUpperCase() === orderNumber.trim().toUpperCase());
      if (!match) {
        toast(t('refunds.orderNotFound'), 'error');
        return;
      }
      await create({ orderId: match.id, amountPaise: paise, reason: reason.trim() }).unwrap();
      toast(t('refunds.created'), 'success');
      onClose();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  const busy = isLoading || lookupState.isFetching;

  return (
    <Dialog open onClose={busy ? undefined : onClose} fullWidth maxWidth="xs" aria-labelledby="new-refund">
      <DialogTitle id="new-refund">{t('refunds.newTitle')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ mt: 1 }}>
          <Typography variant="body2" color="text.secondary">
            {t('refunds.newBody')}
          </Typography>
          <TextField label={t('refunds.orderNumber')} value={orderNumber} onChange={(e) => setOrderNumber(e.target.value.toUpperCase())} autoFocus />
          <TextField
            label={t('refunds.amount')}
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
            inputMode="decimal"
            slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> } }}
          />
          <TextField label={t('common.reason')} value={reason} onChange={(e) => setReason(e.target.value)} multiline minRows={2} helperText={t('common.reasonHint')} inputProps={{ maxLength: 500 }} />
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={busy}>
          {t('common.cancel')}
        </Button>
        <Button variant="contained" disabled={invalid || busy} onClick={() => void submit()}>
          {busy ? t('common.saving') : t('common.create')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export default function RefundsPage() {
  const { t } = useTranslation('admin');
  const lp = useListParams();
  const { data, isLoading, isFetching, error, refetch } = useCoreRefundsQuery(lp.query(['q', 'status', 'from', 'to']));
  const [deciding, setDeciding] = useState<RefundRow | null>(null);
  const [creating, setCreating] = useState(false);

  const columns: Column<RefundRow>[] = [
    {
      key: 'order',
      header: t('refunds.order'),
      render: (r) => (
        <Box>
          <Typography variant="body2" fontWeight={600}>
            {r.orderNumber}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {r.customerName} · {fmtDateTime(r.createdAt)}
          </Typography>
        </Box>
      ),
    },
    { key: 'amount', header: t('refunds.amount'), align: 'right', render: (r) => <strong>{formatINR(r.amountPaise)}</strong> },
    { key: 'refundable', header: t('refunds.refundable'), align: 'right', hideOnMobile: true, render: (r) => formatINR(r.refundablePaise) },
    { key: 'status', header: t('core.status'), render: (r) => <StatusChip status={r.status} /> },
    { key: 'reason', header: t('common.reason'), hideOnMobile: true, render: (r) => <Typography variant="body2" sx={{ maxWidth: 280 }} noWrap title={r.reason}>{r.reason}</Typography> },
    {
      key: 'processed',
      header: t('refunds.handledBy'),
      hideOnMobile: true,
      render: (r) =>
        r.processedByName ? (
          <Box>
            <Typography variant="body2">{r.processedByName}</Typography>
            <Typography variant="caption" color="text.secondary">
              {r.method ? t(`refunds.methods.${r.method}`) : ''} {r.reference ? `· ${r.reference}` : ''} {r.processedAt ? `· ${fmtDateTime(r.processedAt)}` : ''}
            </Typography>
          </Box>
        ) : (
          '–'
        ),
    },
    {
      key: 'actions',
      header: t('common.actions'),
      align: 'right',
      render: (r) =>
        nextRefundStatuses(r.status).length ? (
          <Button
            size="small"
            variant="outlined"
            onClick={(e) => {
              e.stopPropagation();
              setDeciding(r);
            }}
          >
            {t('refunds.decide')}
          </Button>
        ) : null,
    },
  ];

  return (
    <Box>
      <PageHeader
        title={t('nav.refunds')}
        subtitle={t('refunds.subtitle')}
        actions={
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setCreating(true)}>
            {t('refunds.new')}
          </Button>
        }
      />
      <DataTable
        columns={columns}
        rows={data?.data}
        rowKey={(r) => r.id}
        loading={isLoading || isFetching}
        error={error}
        onRetry={() => void refetch()}
        meta={data?.meta}
        onPageChange={lp.setPage}
        onRowClick={(r) => lp.set({ order: r.orderId }, { resetPage: false, replace: false })}
        emptyTitle={t('refunds.empty')}
        toolbar={
          <Box className="flex w-full flex-col gap-2">
            <Box className="flex flex-wrap items-center gap-2">
              <SearchBox placeholder={t('refunds.search')} />
              <FilterSelect label={t('core.status')} param="status" options={REFUND_STATUSES.map((s) => ({ value: s, label: t(`status.${s}`, { ns: 'common' }) }))} />
            </Box>
            <DateRangeBar optional />
          </Box>
        }
      />
      {deciding && <DecisionDialog refund={deciding} onClose={() => setDeciding(null)} />}
      {creating && <NewRefundDialog onClose={() => setCreating(false)} />}
      <OrderDetailDrawer orderId={lp.get('order')} onClose={() => lp.set({ order: undefined }, { resetPage: false, replace: false })} />
    </Box>
  );
}
