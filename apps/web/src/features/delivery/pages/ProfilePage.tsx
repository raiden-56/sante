import { useState } from 'react';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  MenuItem,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import ReportProblemOutlinedIcon from '@mui/icons-material/ReportProblemOutlined';
import StarRoundedIcon from '@mui/icons-material/StarRounded';
import { useTranslation } from 'react-i18next';
import { TICKET_CATEGORIES, ticketSchema } from '@santhe/shared';
import { setLocale, useAppDispatch, useAppSelector } from '@/app/store';
import { ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { ImageUploader } from '@/shared/components/ImageUploader';
import { StatusChip } from '@/shared/components/StatusChip';
import { useToast } from '@/shared/components/Toast';
import { useAssignmentsQuery, useCreateTicketMutation, useMyTicketsQuery, useRiderMeQuery, type TicketBody } from '../api';
import { useDeliveryError, useFormatDate } from '../hooks';
import { InfoRow } from '../components/TaskBits';

/** Ticket categories that make sense for a rider reporting an issue on a delivery. */
const RIDER_CATEGORIES = ['DELIVERY_DELAY', 'PAYMENT_ISSUE', 'MISSING_PRODUCT', 'DAMAGED_PRODUCT', 'INCORRECT_PRODUCT', 'OTHER'] as const;

export function ProfilePage() {
  const { t } = useTranslation('delivery');
  const dispatch = useAppDispatch();
  const locale = useAppSelector((s) => s.ui.locale);
  const user = useAppSelector((s) => s.auth.user);
  const me = useRiderMeQuery();
  const tickets = useMyTicketsQuery();
  const fmt = useFormatDate();
  const [reportOpen, setReportOpen] = useState(false);

  if (me.isLoading) return <LoadingSkeleton variant="detail" />;
  if (me.error || !me.data) return <ErrorState error={me.error} onRetry={() => void me.refetch()} />;
  const dp = me.data;
  const docs = dp.documents ?? [];

  return (
    <Stack spacing={2}>
      <Box className="flex items-center justify-between gap-2">
        <Box>
          <Typography variant="h2" component="h1">
            {user?.fullName}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {user?.phone ?? user?.email}
          </Typography>
        </Box>
        {dp.rating > 0 && <Chip icon={<StarRoundedIcon />} label={dp.rating.toFixed(1)} color="secondary" variant="outlined" />}
      </Box>

      <Card>
        <CardContent>
          <Typography variant="h5" sx={{ mb: 1 }}>
            {t('profile.vehicle')}
          </Typography>
          <InfoRow label={t('register.vehicleType')} value={t(`vehicle.${dp.vehicleType}`)} />
          <InfoRow label={t('register.vehicleNumber')} value={dp.vehicleNumber} />
          <InfoRow label={t('register.licenceNumber')} value={dp.licenceNumber} />
          <InfoRow label={t('register.homeZone')} value={dp.homeZone?.name ?? '–'} />
          <InfoRow label={t('profile.accountStatus')} value={<StatusChip status={dp.status} />} />
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Typography variant="h5" sx={{ mb: 1 }}>
            {t('profile.documents')}
          </Typography>
          {docs.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              {t('profile.noDocuments')}
            </Typography>
          ) : (
            <Stack divider={<Divider />}>
              {docs.map((d, i) => (
                <Box key={`${d.type}-${i}`} className="flex items-center justify-between gap-2 py-1.5">
                  <Button href={d.url} target="_blank" rel="noopener noreferrer" size="small" sx={{ px: 0.5 }}>
                    {t(`documents.${d.type}`, { defaultValue: d.type })}
                  </Button>
                  <Chip
                    size="small"
                    variant="outlined"
                    color={d.verified ? 'success' : dp.status === 'APPROVED' ? 'success' : 'warning'}
                    label={d.verified || dp.status === 'APPROVED' ? t('profile.docVerified') : t('profile.docUnderReview')}
                  />
                </Box>
              ))}
            </Stack>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Typography variant="h5">{t('profile.language')}</Typography>
          <ToggleButtonGroup
            exclusive
            fullWidth
            value={locale}
            onChange={(_, v: 'en' | 'kn' | null) => v && dispatch(setLocale(v))}
            sx={{ mt: 1 }}
            aria-label={t('profile.language')}
          >
            <ToggleButton value="kn">ಕನ್ನಡ</ToggleButton>
            <ToggleButton value="en">English</ToggleButton>
          </ToggleButtonGroup>
        </CardContent>
      </Card>

      <Card>
        <CardContent>
          <Typography variant="h5">{t('report.title')}</Typography>
          <Typography variant="body2" color="text.secondary">
            {t('report.body')}
          </Typography>
          <Button variant="outlined" color="secondary" startIcon={<ReportProblemOutlinedIcon />} sx={{ mt: 1.5 }} onClick={() => setReportOpen(true)}>
            {t('report.open')}
          </Button>
          {tickets.data && tickets.data.data.length > 0 && (
            <Stack divider={<Divider />} sx={{ mt: 2 }}>
              {tickets.data.data.map((tk) => (
                <Box key={tk.id} className="flex items-center justify-between gap-2 py-1.5">
                  <Box sx={{ minWidth: 0 }}>
                    <Typography variant="body2" fontWeight={600} noWrap>
                      {tk.subject}
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      {tk.ticketNumber} · {fmt(tk.createdAt)}
                    </Typography>
                  </Box>
                  <StatusChip status={tk.status} />
                </Box>
              ))}
            </Stack>
          )}
        </CardContent>
      </Card>

      {reportOpen && <ReportIssueDialog onClose={() => setReportOpen(false)} />}
    </Stack>
  );
}

function ReportIssueDialog({ onClose }: { onClose: () => void }) {
  const { t } = useTranslation('delivery');
  const toast = useToast();
  const describeError = useDeliveryError();
  const active = useAssignmentsQuery('active');
  const history = useAssignmentsQuery('history');
  const [create, state] = useCreateTicketMutation();
  const [error, setError] = useState<string | null>(null);

  // Only orders this rider actually carried (or is carrying).
  const orders = [...(active.data ?? []), ...(history.data ?? [])]
    .filter((a) => ['ACCEPTED', 'PICKED_UP', 'DELIVERED'].includes(a.status))
    .map((a) => ({ id: a.order.id, label: `#${a.order.orderNumber} · ${a.order.source.name}` }));
  const unique = [...new Map(orders.map((o) => [o.id, o])).values()];

  const form = useForm<TicketBody>({
    resolver: zodResolver(ticketSchema),
    defaultValues: { orderId: '', category: 'DELIVERY_DELAY', subject: '', description: '', attachments: [] },
  });

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    try {
      const ticket = await create({ ...values, orderId: values.orderId || null }).unwrap();
      toast(t('report.sent', { number: ticket.ticketNumber }), 'success');
      onClose();
    } catch (e) {
      setError(describeError(e));
    }
  });

  const loading = active.isLoading || history.isLoading;

  return (
    <Dialog open onClose={state.isLoading ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t('report.title')}</DialogTitle>
      <DialogContent>
        {loading ? (
          <LoadingSkeleton variant="list" count={2} />
        ) : unique.length === 0 ? (
          <Alert severity="info">{t('report.noOrders')}</Alert>
        ) : (
          <Stack spacing={2} component="form" id="rider-report" onSubmit={(e) => void submit(e)} sx={{ pt: 1 }} noValidate>
            <Controller
              name="orderId"
              control={form.control}
              rules={{ required: true }}
              render={({ field }) => (
                <TextField select label={t('report.order')} {...field} value={field.value ?? ''} error={!field.value && form.formState.isSubmitted} helperText={!field.value && form.formState.isSubmitted ? t('report.pickOrder') : ' '}>
                  {unique.map((o) => (
                    <MenuItem key={o.id} value={o.id}>
                      {o.label}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
            <Controller
              name="category"
              control={form.control}
              render={({ field }) => (
                <TextField select label={t('report.category')} {...field}>
                  {TICKET_CATEGORIES.filter((c) => (RIDER_CATEGORIES as readonly string[]).includes(c)).map((c) => (
                    <MenuItem key={c} value={c}>
                      {t(`ticketCategory.${c}`)}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
            <TextField
              label={t('report.subject')}
              {...form.register('subject')}
              error={!!form.formState.errors.subject}
              helperText={form.formState.errors.subject ? t('report.subjectError') : ' '}
            />
            <TextField
              label={t('report.description')}
              multiline
              minRows={3}
              {...form.register('description')}
              error={!!form.formState.errors.description}
              helperText={form.formState.errors.description ? t('report.descriptionError') : t('report.descriptionHint')}
            />
            <Controller
              name="attachments"
              control={form.control}
              render={({ field }) => (
                <ImageUploader value={field.value} onChange={field.onChange} folder="tickets" max={3} label={t('report.photo')} />
              )}
            />
            {error && <Alert severity="error">{error}</Alert>}
          </Stack>
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={state.isLoading}>
          {t('common.back')}
        </Button>
        {unique.length > 0 && (
          <Button type="submit" form="rider-report" variant="contained" disabled={state.isLoading}>
            {state.isLoading ? t('common.wait') : t('report.send')}
          </Button>
        )}
      </DialogActions>
    </Dialog>
  );
}
