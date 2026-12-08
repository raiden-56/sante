import { useState } from 'react';
import { useParams, Link as RouterLink } from 'react-router-dom';
import { Box, Button, Card, CardContent, FormControlLabel, MenuItem, Stack, Switch, TextField, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { useTranslation } from 'react-i18next';
import { TICKET_STATUSES, type TicketStatus } from '@santhe/shared';
import { ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { ImageUploader } from '@/shared/components/ImageUploader';
import { StatusChip } from '@/shared/components/StatusChip';
import { useAppSelector } from '@/app/store';
import { useOpsAgentsQuery, useOpsReplyTicketMutation, useOpsTicketQuery, useOpsUpdateTicketMutation } from '../api/opsApi';
import { fmtDateTime } from '../utils/format';
import { InfoRow, SectionCard, useRun } from '../components/ops/ui';
import { TicketThread } from '../components/ops/TicketThread';

/** Agent view of one ticket: conversation (with internal notes), reply / note box, assignment and status. */
export default function SupportTicketPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation('admin');
  const me = useAppSelector((s) => s.auth.user?.id);
  const { data: tk, isLoading, error, refetch } = useOpsTicketQuery(id, { pollingInterval: 30_000 });
  const { data: agents } = useOpsAgentsQuery();
  const [reply, r] = useOpsReplyTicketMutation();
  const [update, u] = useOpsUpdateTicketMutation();
  const run = useRun();
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<string[]>([]);
  const [internal, setInternal] = useState(false);
  const [nextStatus, setNextStatus] = useState<TicketStatus | ''>('');

  if (isLoading) return <LoadingSkeleton variant="detail" />;
  if (error || !tk) return <ErrorState error={error} onRetry={refetch} />;

  const send = async () => {
    const ok = await run(
      () => reply({ id, body: body.trim(), attachments: files, isInternal: internal, status: nextStatus || undefined }).unwrap(),
      internal ? t('ticket.noteSaved') : t('ticket.replySent'),
    );
    if (ok) {
      setBody('');
      setFiles([]);
      setNextStatus('');
    }
  };

  return (
    <Box>
      <Button component={RouterLink} to="/admin/support" startIcon={<ArrowBackIcon />} sx={{ mb: 1 }}>
        {t('nav.support')}
      </Button>
      <PageHeader
        title={tk.subject}
        subtitle={
          <Box component="span" className="inline-flex flex-wrap items-center gap-2">
            {tk.ticketNumber} · {t(`ticket.categories.${tk.category}`)} <StatusChip status={tk.status} />
          </Box>
        }
      />
      <Box className="grid gap-3 lg:grid-cols-3">
        <Box className="lg:col-span-2">
          <Card>
            <CardContent>
              <TicketThread ticket={tk} viewer="staff" />
              <Stack spacing={1.5} sx={{ mt: 3 }}>
                <TextField
                  label={internal ? t('ticket.internalNote') : t('ticket.replyToCustomer')}
                  multiline
                  minRows={3}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  helperText={internal ? t('ticket.internalHint') : t('ticket.publicHint')}
                  slotProps={{ htmlInput: { maxLength: 2000 } }}
                  sx={internal ? { '& .MuiOutlinedInput-root': { bgcolor: (th) => (th.palette.mode === 'dark' ? 'rgba(245,196,81,0.08)' : '#FFF8E1') } } : undefined}
                />
                <ImageUploader value={files} onChange={setFiles} folder="tickets" max={5} label={t('ticket.attach')} />
                <Box className="flex flex-wrap items-center gap-2">
                  <FormControlLabel control={<Switch checked={internal} onChange={(e) => setInternal(e.target.checked)} />} label={t('ticket.internalToggle')} />
                  <TextField select size="small" label={t('ticket.thenSetStatus')} value={nextStatus} onChange={(e) => setNextStatus(e.target.value as TicketStatus | '')} sx={{ minWidth: 200 }}>
                    <MenuItem value="">{t('ticket.keepStatus')}</MenuItem>
                    {TICKET_STATUSES.map((s) => (
                      <MenuItem key={s} value={s}>
                        {t(`status.${s}`, { ns: 'common' })}
                      </MenuItem>
                    ))}
                  </TextField>
                  <Box sx={{ flex: 1 }} />
                  <Button variant="contained" color={internal ? 'warning' : 'primary'} disabled={!body.trim() || r.isLoading} onClick={() => void send()}>
                    {r.isLoading ? t('common.saving') : internal ? t('ticket.addNote') : t('ticket.sendReply')}
                  </Button>
                </Box>
              </Stack>
            </CardContent>
          </Card>
        </Box>
        <Stack spacing={2}>
          <SectionCard title={t('ticket.manage')}>
            <Stack spacing={2}>
              <TextField
                select
                label={t('common.status')}
                value={tk.status}
                disabled={u.isLoading}
                onChange={(e) => void run(() => update({ id, status: e.target.value as TicketStatus }).unwrap(), t('ticket.statusUpdated'))}
              >
                {TICKET_STATUSES.map((s) => (
                  <MenuItem key={s} value={s}>
                    {t(`status.${s}`, { ns: 'common' })}
                  </MenuItem>
                ))}
              </TextField>
              <TextField
                select
                label={t('supportDesk.assignee')}
                value={tk.assignedToId ?? ''}
                disabled={u.isLoading}
                onChange={(e) => void run(() => update({ id, assignedToId: e.target.value || null }).unwrap(), t('ticket.assigned'))}
              >
                <MenuItem value="">{t('supportDesk.unassigned')}</MenuItem>
                {(agents ?? []).map((a) => (
                  <MenuItem key={a.id} value={a.id}>
                    {a.fullName}
                    {a.id === me ? ` (${t('ticket.you')})` : ''}
                  </MenuItem>
                ))}
              </TextField>
              {!tk.assignedToId && me && (
                <Button variant="outlined" onClick={() => void run(() => update({ id, assignedToId: me }).unwrap(), t('ticket.assigned'))}>
                  {t('ticket.assignToMe')}
                </Button>
              )}
            </Stack>
          </SectionCard>
          <SectionCard title={t('ticket.requester')}>
            <InfoRow label={t('ticket.name')}>
              <RouterLink to={`/admin/users/${tk.userId}`}>{tk.userName}</RouterLink>
            </InfoRow>
            <InfoRow label={t('ticket.phone')}>{tk.userPhone ? <a href={`tel:${tk.userPhone}`}>{tk.userPhone}</a> : '–'}</InfoRow>
            <InfoRow label={t('ticket.order')}>
              {tk.orderId ? (
                <RouterLink to={`/admin/orders?order=${tk.orderId}`}>
                  {tk.orderNumber} {tk.orderStatus ? `· ${t(`status.${tk.orderStatus}`, { ns: 'common' })}` : ''}
                </RouterLink>
              ) : (
                t('ticket.noOrder')
              )}
            </InfoRow>
            <InfoRow label={t('common.created')}>{fmtDateTime(tk.createdAt)}</InfoRow>
            <InfoRow label={t('ticket.resolvedAt')}>{fmtDateTime(tk.resolvedAt)}</InfoRow>
            <Typography variant="caption" color="text.secondary">
              {t('ticket.notifyNote')}
            </Typography>
          </SectionCard>
        </Stack>
      </Box>
    </Box>
  );
}
