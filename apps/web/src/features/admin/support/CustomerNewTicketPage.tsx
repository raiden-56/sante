import { Controller, useForm, useWatch, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Alert, Box, Button, Card, CardContent, MenuItem, Stack, TextField, Typography } from '@mui/material';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { TICKET_CATEGORIES, formatINR, ticketSchema } from '@santhe/shared';
import { PageHeader } from '@/shared/components/Feedback';
import { ImageUploader } from '@/shared/components/ImageUploader';
import { useToast } from '@/shared/components/Toast';
import { errorCode, errorMessage, fieldErrors } from '@/shared/api/baseApi';
import { useOpsCreateMyTicketMutation, useOpsMyOrdersQuery } from '../api/opsApi';
import { fmtDate } from '../utils/format';
import { categoryNeedsOrder } from '../components/ops/opsUtils';

type Form = z.input<typeof ticketSchema>;

/** Customer: raise a ticket (/support/new?orderId=…). Most issues need the order they are about. */
export default function CustomerNewTicketPage() {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const toast = useToast();
  const [params] = useSearchParams();
  const prefill = params.get('orderId');
  const [create, { isLoading, error: submitError }] = useOpsCreateMyTicketMutation();
  const orders = useOpsMyOrdersQuery();
  const { control, register, handleSubmit, setError, formState } = useForm<Form>({
    resolver: zodResolver(ticketSchema) as unknown as Resolver<Form>,
    defaultValues: { orderId: prefill ?? null, category: prefill ? 'MISSING_PRODUCT' : 'OTHER', subject: '', description: '', attachments: [] },
  });
  const category = useWatch({ control, name: 'category' });
  const needsOrder = categoryNeedsOrder(category);
  const err = formState.errors;
  const orderList = orders.data?.data ?? [];
  const prefillMissing = !!prefill && orders.isSuccess && !orderList.some((o) => o.id === prefill);

  const submit = handleSubmit(async (v) => {
    if (needsOrder && !v.orderId) {
      setError('orderId', { message: t('customerSupport.orderRequired') });
      return;
    }
    try {
      const tk = await create({ ...v, orderId: v.orderId || null, attachments: v.attachments ?? [] }).unwrap();
      toast(t('customerSupport.created', { number: tk.ticketNumber }), 'success');
      navigate(`/support/${tk.id}`, { replace: true });
    } catch (e) {
      const fe = fieldErrors(e);
      for (const [k, msgs] of Object.entries(fe)) setError(k as keyof Form, { message: msgs[0] });
      if (errorCode(e) === 'ORDER_REQUIRED') setError('orderId', { message: t('customerSupport.orderRequired') });
      if (!Object.keys(fe).length && errorCode(e) !== 'ORDER_REQUIRED') toast(errorMessage(e), 'error');
    }
  });

  return (
    <Box className="mx-auto w-full max-w-2xl">
      <PageHeader title={t('customerSupport.newTicket')} subtitle={t('customerSupport.newSubtitle')} />
      <Card>
        <CardContent>
          <Stack component="form" spacing={2} onSubmit={submit} noValidate>
            <Controller
              control={control}
              name="category"
              render={({ field }) => (
                <TextField select label={t('customerSupport.whatHappened')} {...field} error={!!err.category} helperText={err.category?.message}>
                  {TICKET_CATEGORIES.map((c) => (
                    <MenuItem key={c} value={c}>
                      {t(`ticket.categories.${c}`)}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
            <Controller
              control={control}
              name="orderId"
              render={({ field }) => (
                <TextField
                  select
                  label={needsOrder ? t('customerSupport.order') : t('customerSupport.orderOptional')}
                  value={field.value ?? ''}
                  onChange={(e) => field.onChange(e.target.value || null)}
                  error={!!err.orderId}
                  helperText={err.orderId?.message ?? (orders.isError ? t('customerSupport.ordersFailed') : orderList.length === 0 && orders.isSuccess ? t('customerSupport.noOrders') : ' ')}
                  disabled={orders.isLoading}
                >
                  {!needsOrder && <MenuItem value="">{t('customerSupport.notAboutOrder')}</MenuItem>}
                  {prefillMissing && prefill && <MenuItem value={prefill}>{t('customerSupport.thisOrder')}</MenuItem>}
                  {orderList.map((o) => (
                    <MenuItem key={o.id} value={o.id}>
                      {o.orderNumber} · {o.sourceName} · {formatINR(o.totalPaise)} · {fmtDate(o.placedAt)}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
            <TextField label={t('customerSupport.subject')} {...register('subject')} error={!!err.subject} helperText={err.subject?.message ?? t('customerSupport.subjectHint')} slotProps={{ htmlInput: { maxLength: 120 } }} />
            <TextField
              label={t('customerSupport.description')}
              multiline
              minRows={4}
              {...register('description')}
              error={!!err.description}
              helperText={err.description?.message ?? t('customerSupport.descriptionHint')}
              slotProps={{ htmlInput: { maxLength: 2000 } }}
            />
            <Box>
              <Typography variant="body2" fontWeight={600} sx={{ mb: 1 }}>
                {t('customerSupport.photos')}
              </Typography>
              <Controller
                control={control}
                name="attachments"
                render={({ field }) => (
                  <ImageUploader value={field.value ?? []} onChange={field.onChange} folder="tickets" max={5} label={t('customerSupport.addPhoto')} helperText={t('customerSupport.photosHint')} />
                )}
              />
            </Box>
            {submitError && errorCode(submitError) === 'NOT_FOUND' ? <Alert severity="error">{t('customerSupport.orderNotYours')}</Alert> : null}
            <Box className="flex flex-wrap justify-end gap-2">
              <Button component={RouterLink} to="/support" disabled={isLoading}>
                {t('common.cancel')}
              </Button>
              <Button type="submit" variant="contained" disabled={isLoading}>
                {isLoading ? t('customerSupport.sending') : t('customerSupport.submit')}
              </Button>
            </Box>
          </Stack>
        </CardContent>
      </Card>
    </Box>
  );
}
