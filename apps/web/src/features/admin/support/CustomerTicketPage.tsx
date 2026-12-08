import { useState } from 'react';
import { Alert, Box, Button, Card, CardContent, Stack, TextField, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { ImageUploader } from '@/shared/components/ImageUploader';
import { StatusChip } from '@/shared/components/StatusChip';
import { useToast } from '@/shared/components/Toast';
import { errorCode, errorMessage } from '@/shared/api/baseApi';
import { useOpsMyTicketQuery, useOpsReplyMyTicketMutation } from '../api/opsApi';
import { fmtDateTime } from '../utils/format';
import { TicketThread } from '../components/ops/TicketThread';

/** Customer: one ticket's conversation and the reply box (/support/:id). */
export default function CustomerTicketPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation('admin');
  const toast = useToast();
  const { data: tk, isLoading, error, refetch } = useOpsMyTicketQuery(id, { pollingInterval: 30_000 });
  const [reply, { isLoading: sending }] = useOpsReplyMyTicketMutation();
  const [body, setBody] = useState('');
  const [files, setFiles] = useState<string[]>([]);
  const [closedError, setClosedError] = useState(false);

  if (isLoading) return <LoadingSkeleton variant="detail" />;
  if (error || !tk) return <ErrorState error={error} onRetry={refetch} title={t('common.loadError')} />;
  const closed = tk.status === 'CLOSED' || closedError;

  const send = async () => {
    try {
      await reply({ id, body: body.trim(), attachments: files }).unwrap();
      setBody('');
      setFiles([]);
      toast(t('customerSupport.replySent'), 'success');
    } catch (e) {
      if (errorCode(e) === 'TICKET_CLOSED') setClosedError(true);
      else toast(errorMessage(e), 'error');
    }
  };

  return (
    <Box className="mx-auto w-full max-w-3xl">
      <Button component={RouterLink} to="/support" startIcon={<ArrowBackIcon />} sx={{ mb: 1 }}>
        {t('customerSupport.title')}
      </Button>
      <Box className="mb-3 flex flex-wrap items-start justify-between gap-2">
        <Box sx={{ minWidth: 0 }}>
          <Typography variant="h3" component="h1" sx={{ wordBreak: 'break-word' }}>
            {tk.subject}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {tk.ticketNumber} · {t(`ticket.categories.${tk.category}`)}
            {tk.orderNumber ? ` · ${tk.orderNumber}` : ''} · {fmtDateTime(tk.createdAt)}
          </Typography>
        </Box>
        <StatusChip status={tk.status} />
      </Box>
      {tk.status === 'AWAITING_CUSTOMER' && (
        <Alert severity="warning" sx={{ mb: 2 }}>
          {t('customerSupport.awaitingYou')}
        </Alert>
      )}
      {tk.status === 'RESOLVED' && (
        <Alert severity="success" sx={{ mb: 2 }}>
          {t('customerSupport.resolvedNote')}
        </Alert>
      )}
      <Card>
        <CardContent>
          <TicketThread ticket={tk} viewer="customer" />
          {tk.messages.length === 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 2 }}>
              {t('customerSupport.waitingForReply')}
            </Typography>
          )}
          <Box sx={{ mt: 3 }}>
            {closed ? (
              <Alert
                severity="info"
                action={
                  <Button color="inherit" size="small" component={RouterLink} to="/support/new">
                    {t('customerSupport.newTicket')}
                  </Button>
                }
              >
                {t('customerSupport.closedNote')}
              </Alert>
            ) : (
              <Stack spacing={1.5}>
                <TextField
                  label={t('customerSupport.yourReply')}
                  multiline
                  minRows={3}
                  value={body}
                  onChange={(e) => setBody(e.target.value)}
                  slotProps={{ htmlInput: { maxLength: 2000 } }}
                />
                <ImageUploader value={files} onChange={setFiles} folder="tickets" max={5} label={t('customerSupport.addPhoto')} />
                <Box className="flex justify-end">
                  <Button variant="contained" disabled={!body.trim() || sending} onClick={() => void send()}>
                    {sending ? t('customerSupport.sending') : t('customerSupport.send')}
                  </Button>
                </Box>
              </Stack>
            )}
          </Box>
        </CardContent>
      </Card>
    </Box>
  );
}
