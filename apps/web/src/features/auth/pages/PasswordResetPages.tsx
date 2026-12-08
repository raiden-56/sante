import { useState } from 'react';
import { Link as RouterLink, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Box, Button, Link, Stack, TextField } from '@mui/material';
import MarkEmailReadOutlinedIcon from '@mui/icons-material/MarkEmailReadOutlined';
import TaskAltIcon from '@mui/icons-material/TaskAlt';
import { useTranslation } from 'react-i18next';
import { forgotPasswordSchema, password } from '@santhe/shared';
import { errorMessage } from '@/shared/api/baseApi';
import { EmptyState } from '@/shared/components/Feedback';
import { AuthLayout } from '../components/AuthLayout';
import { useForgotPasswordMutation, useResetPasswordMutation } from '../api';

type ForgotValues = z.input<typeof forgotPasswordSchema>;

export function ForgotPasswordPage() {
  const { t } = useTranslation('auth');
  const [sentTo, setSentTo] = useState<string | null>(null);
  const [send, state] = useForgotPasswordMutation();
  const form = useForm<ForgotValues>({ resolver: zodResolver(forgotPasswordSchema), defaultValues: { email: '' } });
  const { errors } = form.formState;

  const submit = form.handleSubmit(async (v) => {
    const parsed = forgotPasswordSchema.parse(v);
    try {
      await send(parsed).unwrap();
      setSentTo(parsed.email);
    } catch {
      /* error rendered from state */
    }
  });

  return (
    <AuthLayout title={t('forgot.title')} subtitle={sentTo ? undefined : t('forgot.subtitle')}>
      {sentTo ? (
        <EmptyState
          icon={<MarkEmailReadOutlinedIcon fontSize="inherit" />}
          title={t('forgot.sentTitle')}
          body={t('forgot.sentBody', { email: sentTo })}
          action={
            <Button component={RouterLink} to="/login" variant="contained">
              {t('forgot.back')}
            </Button>
          }
        />
      ) : (
        <Box component="form" noValidate onSubmit={submit}>
          <Stack spacing={2}>
            <TextField
              {...form.register('email')}
              type="email"
              label={t('forgot.emailLabel')}
              autoComplete="email"
              autoFocus
              error={!!errors.email}
              helperText={errors.email?.message ?? ' '}
            />
            {state.error && <Alert severity="error">{errorMessage(state.error)}</Alert>}
            <Button type="submit" variant="contained" size="large" disabled={state.isLoading}>
              {state.isLoading ? t('forgot.submitting') : t('forgot.submit')}
            </Button>
            <Link component={RouterLink} to="/login" variant="body2" sx={{ alignSelf: 'center' }}>
              {t('forgot.back')}
            </Link>
          </Stack>
        </Box>
      )}
    </AuthLayout>
  );
}

const resetForm = z.object({ password, confirm: z.string() }).refine((v) => v.password === v.confirm, {
  path: ['confirm'],
  message: 'mismatch',
});
type ResetValues = z.input<typeof resetForm>;

export function ResetPasswordPage() {
  const { t } = useTranslation('auth');
  const [params] = useSearchParams();
  const token = params.get('token') ?? '';
  const [done, setDone] = useState(false);
  const [reset, state] = useResetPasswordMutation();
  const form = useForm<ResetValues>({ resolver: zodResolver(resetForm), defaultValues: { password: '', confirm: '' } });
  const { errors } = form.formState;

  const submit = form.handleSubmit(async (v) => {
    try {
      await reset({ token, password: v.password }).unwrap();
      setDone(true);
    } catch {
      /* error rendered from state */
    }
  });

  if (token.length < 20) {
    return (
      <AuthLayout title={t('reset.title')}>
        <Alert severity="warning" sx={{ mb: 2 }}>
          {t('reset.missingToken')}
        </Alert>
        <Button component={RouterLink} to="/forgot-password" variant="contained" fullWidth>
          {t('reset.requestNew')}
        </Button>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title={t('reset.title')} subtitle={done ? undefined : t('reset.subtitle')}>
      {done ? (
        <EmptyState
          icon={<TaskAltIcon fontSize="inherit" />}
          title={t('reset.doneTitle')}
          body={t('reset.doneBody')}
          action={
            <Button component={RouterLink} to="/login" variant="contained">
              {t('reset.signIn')}
            </Button>
          }
        />
      ) : (
        <Box component="form" noValidate onSubmit={submit}>
          <Stack spacing={1.5}>
            <TextField
              {...form.register('password')}
              type="password"
              label={t('reset.passwordLabel')}
              autoComplete="new-password"
              autoFocus
              error={!!errors.password}
              helperText={errors.password?.message ?? t('register.passwordHelper')}
            />
            <TextField
              {...form.register('confirm')}
              type="password"
              label={t('reset.confirmLabel')}
              autoComplete="new-password"
              error={!!errors.confirm}
              helperText={errors.confirm ? t('reset.mismatch') : ' '}
            />
            {state.error && (
              <Alert
                severity="error"
                action={
                  <Button component={RouterLink} to="/forgot-password" color="inherit" size="small">
                    {t('reset.requestNew')}
                  </Button>
                }
              >
                {errorMessage(state.error)}
              </Alert>
            )}
            <Button type="submit" variant="contained" size="large" disabled={state.isLoading}>
              {state.isLoading ? t('reset.submitting') : t('reset.submit')}
            </Button>
          </Stack>
        </Box>
      )}
    </AuthLayout>
  );
}
