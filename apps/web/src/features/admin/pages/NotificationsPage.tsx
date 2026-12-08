import { useState } from 'react';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Box, Button, Card, CardContent, Checkbox, Chip, FormControl, FormControlLabel, FormGroup, FormHelperText, FormLabel, TextField, Typography } from '@mui/material';
import SendOutlinedIcon from '@mui/icons-material/SendOutlined';
import { useTranslation } from 'react-i18next';
import { ROLES, broadcastSchema } from '@santhe/shared';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { PageHeader } from '@/shared/components/Feedback';
import { useToast } from '@/shared/components/Toast';
import { errorMessage } from '@/shared/api/baseApi';
import { useCoreBroadcastMutation, useCoreBroadcastsQuery, type BroadcastRow } from '../api/coreApi';
import { useListParams } from '../hooks/useListParams';
import { fmtDateTime } from '../utils/format';

type BroadcastForm = z.infer<typeof broadcastSchema>;

function BroadcastCard() {
  const { t } = useTranslation('admin');
  const toast = useToast();
  const [send, { isLoading }] = useCoreBroadcastMutation();
  const [pending, setPending] = useState<BroadcastForm | null>(null);
  const form = useForm<BroadcastForm>({ resolver: zodResolver(broadcastSchema), defaultValues: { roles: ['CUSTOMER'], title: '', body: '' } });
  const body = form.watch('body');
  const title = form.watch('title');

  return (
    <Card>
      <CardContent>
        <Typography variant="h5" component="h2" sx={{ mb: 0.5 }}>
          {t('notifications.compose')}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {t('notifications.composeHint')}
        </Typography>
        <Box component="form" noValidate onSubmit={form.handleSubmit((v) => setPending(v))} className="flex flex-col gap-2">
          <Controller
            control={form.control}
            name="roles"
            render={({ field, fieldState }) => (
              <FormControl error={!!fieldState.error} component="fieldset">
                <FormLabel component="legend">{t('notifications.audience')}</FormLabel>
                <FormGroup row>
                  {ROLES.map((r) => (
                    <FormControlLabel
                      key={r}
                      label={t(`core.role.${r}`)}
                      control={
                        <Checkbox
                          checked={field.value.includes(r)}
                          onChange={(e) => field.onChange(e.target.checked ? [...field.value, r] : field.value.filter((x) => x !== r))}
                        />
                      }
                    />
                  ))}
                </FormGroup>
                <FormHelperText>{fieldState.error ? t('notifications.pickRole') : ' '}</FormHelperText>
              </FormControl>
            )}
          />
          <TextField
            label={t('notifications.title')}
            {...form.register('title')}
            error={!!form.formState.errors.title}
            helperText={form.formState.errors.title?.message ?? `${title.length}/80`}
            inputProps={{ maxLength: 80 }}
          />
          <TextField
            label={t('notifications.body')}
            multiline
            minRows={3}
            {...form.register('body')}
            error={!!form.formState.errors.body}
            helperText={form.formState.errors.body?.message ?? `${body.length}/300`}
            inputProps={{ maxLength: 300 }}
          />
          <Box>
            <Button type="submit" variant="contained" startIcon={<SendOutlinedIcon />} disabled={isLoading}>
              {t('notifications.send')}
            </Button>
          </Box>
        </Box>
      </CardContent>
      <ConfirmationDialog
        open={!!pending}
        title={t('notifications.confirmTitle')}
        body={
          pending ? (
            <>
              {t('notifications.confirmBody', { roles: pending.roles.map((r) => t(`core.role.${r}`)).join(', ') })}
              <Box component="blockquote" sx={{ m: 0, mt: 1.5, pl: 1.5, borderLeft: 3, borderColor: 'divider' }}>
                <strong>{pending.title}</strong>
                <br />
                {pending.body}
              </Box>
            </>
          ) : undefined
        }
        confirmLabel={t('notifications.send')}
        loading={isLoading}
        onClose={() => setPending(null)}
        onConfirm={() => {
          if (!pending) return;
          send(pending)
            .unwrap()
            .then((r) => {
              toast(t('notifications.sent', { count: r.recipients }), 'success');
              setPending(null);
              form.reset({ roles: pending.roles, title: '', body: '' });
            })
            .catch((e: unknown) => toast(errorMessage(e), 'error'));
        }}
      />
    </Card>
  );
}

export default function NotificationsPage() {
  const { t } = useTranslation('admin');
  const lp = useListParams();
  const { data, isLoading, isFetching, error, refetch } = useCoreBroadcastsQuery(lp.query([]));

  const columns: Column<BroadcastRow>[] = [
    {
      key: 'message',
      header: t('notifications.message'),
      render: (b) => (
        <Box sx={{ maxWidth: 420 }}>
          <Typography variant="body2" fontWeight={600}>
            {b.title}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {b.body}
          </Typography>
        </Box>
      ),
    },
    {
      key: 'roles',
      header: t('notifications.audience'),
      render: (b) => (
        <Box className="flex flex-wrap justify-end gap-0.5 sm:justify-start">
          {b.roles.map((r) => (
            <Chip key={r} size="small" variant="outlined" label={t(`core.role.${r}`, { defaultValue: r })} />
          ))}
        </Box>
      ),
    },
    { key: 'recipients', header: t('notifications.recipients'), align: 'right', render: (b) => b.recipients.toLocaleString('en-IN') },
    { key: 'read', header: t('notifications.read'), align: 'right', hideOnMobile: true, render: (b) => `${b.read.toLocaleString('en-IN')} (${b.recipients ? Math.round((b.read / b.recipients) * 100) : 0}%)` },
    {
      key: 'sent',
      header: t('notifications.sentAt'),
      render: (b) => (
        <Box>
          <Typography variant="body2">{fmtDateTime(b.sentAt)}</Typography>
          <Typography variant="caption" color="text.secondary">
            {b.sentByName ?? ''}
          </Typography>
        </Box>
      ),
    },
  ];

  return (
    <Box>
      <PageHeader title={t('nav.notifications')} subtitle={t('notifications.subtitle')} />
      <Box className="flex flex-col gap-4">
        <BroadcastCard />
        <Box>
          <Typography variant="h4" component="h2" sx={{ mb: 1 }}>
            {t('notifications.history')}
          </Typography>
          <DataTable
            columns={columns}
            rows={data?.data}
            rowKey={(b) => b.broadcastId}
            loading={isLoading || isFetching}
            error={error}
            onRetry={() => void refetch()}
            meta={data?.meta}
            onPageChange={lp.setPage}
            emptyTitle={t('notifications.empty')}
          />
        </Box>
      </Box>
    </Box>
  );
}
