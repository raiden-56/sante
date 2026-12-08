import { useState } from 'react';
import { Link as RouterLink, Navigate, useSearchParams } from 'react-router-dom';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Box, Button, IconButton, InputAdornment, Link, Stack, TextField, Typography } from '@mui/material';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import { useTranslation } from 'react-i18next';
import { registerSchema } from '@santhe/shared';
import { useAppSelector } from '@/app/store';
import { errorMessage, fieldErrors } from '@/shared/api/baseApi';
import { AuthLayout } from '../components/AuthLayout';
import { useRegisterMutation } from '../api';
import { useCompleteSignIn } from '../hooks';
import { postSignInPath } from '../utils';

/** The phone is optional: an empty field must not trip the Indian-mobile validation. */
const formSchema = z
  .object({
    fullName: z.string(),
    email: z.string(),
    phone: z.string().optional(),
    password: z.string(),
  })
  .transform((v) => ({ ...v, phone: v.phone?.trim() ? v.phone : undefined }))
  .pipe(registerSchema);

type FormIn = z.input<typeof formSchema>;
type FormOut = z.output<typeof formSchema>;

export function RegisterPage() {
  const { t } = useTranslation('auth');
  const [show, setShow] = useState(false);
  const [registerUser, state] = useRegisterMutation();
  const complete = useCompleteSignIn();
  const { user, ready } = useAppSelector((s) => s.auth);
  const [params] = useSearchParams();
  const form = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(formSchema),
    defaultValues: { fullName: '', email: '', phone: '', password: '' },
  });
  const { errors } = form.formState;

  if (ready && user) return <Navigate to={postSignInPath(user.roles, params.get('next'))} replace />;

  const submit = form.handleSubmit(async (v) => {
    try {
      complete(await registerUser(v).unwrap());
    } catch (err) {
      for (const [field, messages] of Object.entries(fieldErrors(err))) {
        if (messages[0]) form.setError(field as keyof FormIn, { message: messages[0] });
      }
    }
  });

  const loginHref = params.get('next') ? `/login?next=${encodeURIComponent(params.get('next')!)}` : '/login';

  return (
    <AuthLayout title={t('register.title')} subtitle={t('register.subtitle')}>
      <Box component="form" noValidate onSubmit={submit}>
        <Stack spacing={1.5}>
          <TextField
            {...form.register('fullName')}
            label={t('register.nameLabel')}
            autoComplete="name"
            autoFocus
            error={!!errors.fullName}
            helperText={errors.fullName?.message ?? ' '}
          />
          <TextField
            {...form.register('email')}
            type="email"
            label={t('register.emailLabel')}
            autoComplete="email"
            error={!!errors.email}
            helperText={errors.email?.message ?? ' '}
          />
          <TextField
            {...form.register('phone')}
            type="tel"
            label={t('register.phoneLabel')}
            autoComplete="tel-national"
            error={!!errors.phone}
            helperText={errors.phone?.message ?? ' '}
            slotProps={{ htmlInput: { inputMode: 'tel' } }}
          />
          <TextField
            {...form.register('password')}
            type={show ? 'text' : 'password'}
            label={t('register.passwordLabel')}
            autoComplete="new-password"
            error={!!errors.password}
            helperText={errors.password?.message ?? t('register.passwordHelper')}
            slotProps={{
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      onClick={() => setShow((s) => !s)}
                      edge="end"
                      aria-label={show ? t('email.hidePassword') : t('email.showPassword')}
                    >
                      {show ? <VisibilityOffOutlinedIcon /> : <VisibilityOutlinedIcon />}
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }}
          />
          {state.error && <Alert severity="error">{errorMessage(state.error)}</Alert>}
          <Button type="submit" variant="contained" size="large" disabled={state.isLoading} sx={{ mt: 1 }}>
            {state.isLoading ? t('register.submitting') : t('register.submit')}
          </Button>
          <Typography variant="body2" color="text.secondary" align="center" sx={{ pt: 1 }}>
            {t('register.haveAccount')}{' '}
            <Link component={RouterLink} to={loginHref} fontWeight={600}>
              {t('register.signIn')}
            </Link>
          </Typography>
          <Typography variant="caption" color="text.secondary" align="center">
            <Link component={RouterLink} to={loginHref} color="inherit">
              {t('register.preferOtp')}
            </Link>
          </Typography>
        </Stack>
      </Box>
    </AuthLayout>
  );
}
