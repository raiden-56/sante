import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { AnimatePresence, motion } from 'framer-motion';
import { Link as RouterLink } from 'react-router-dom';
import { Alert, Box, Button, IconButton, InputAdornment, Link, Stack, TextField } from '@mui/material';
import FingerprintIcon from '@mui/icons-material/Fingerprint';
import VisibilityOutlinedIcon from '@mui/icons-material/VisibilityOutlined';
import VisibilityOffOutlinedIcon from '@mui/icons-material/VisibilityOffOutlined';
import { useTranslation } from 'react-i18next';
import { loginSchema, type AuthResponseDTO } from '@santhe/shared';
import { errorCode, errorDetails, errorMessage } from '@/shared/api/baseApi';
import { useToast } from '@/shared/components/Toast';
import { useLoginMutation, useOtpRequestMutation, useOtpVerifyMutation, type OtpRequestResult } from '../api';
import { isPasskeyCancel, useCountdown, usePasskeySignIn, webAuthnSupported } from '../hooks';
import { CodeStep, PhoneStep } from './OtpSteps';

type Done = (auth: AuthResponseDTO) => void;

/** Mobile OTP: phone → code (→ name for a new number). */
export function OtpSignIn({ onSignedIn }: { onSignedIn: Done }) {
  const { t } = useTranslation('auth');
  const toast = useToast();
  const [phone, setPhone] = useState<string | null>(null);
  const [sent, setSent] = useState<OtpRequestResult | null>(null);
  const [needName, setNeedName] = useState(false);
  const { seconds, restart } = useCountdown();
  const [requestOtp, requestState] = useOtpRequestMutation();
  const [verifyOtp, verifyState] = useOtpVerifyMutation();
  const [error, setError] = useState<string | null>(null);

  const send = async (p: string, isResend = false) => {
    setError(null);
    try {
      const res = await requestOtp({ phone: p }).unwrap();
      setPhone(p);
      setSent(res);
      restart(res.resendAfterSeconds);
      if (isResend) toast(t('otp.resent'), 'success');
    } catch (err) {
      const wait = errorDetails<{ retryAfterSeconds?: number }>(err)?.retryAfterSeconds;
      if (errorCode(err) === 'OTP_COOLDOWN' && wait) {
        setPhone(p);
        restart(wait);
      }
      setError(errorMessage(err));
    }
  };

  const verify = async (v: { code: string; fullName?: string }) => {
    if (!phone) return;
    setError(null);
    try {
      onSignedIn(await verifyOtp({ phone, code: v.code, fullName: v.fullName }).unwrap());
    } catch (err) {
      if (errorCode(err) === 'NAME_REQUIRED') {
        setNeedName(true);
        return;
      }
      setError(errorMessage(err));
    }
  };

  const reset = () => {
    setSent(null);
    setNeedName(false);
    setError(null);
  };

  return (
    <AnimatePresence mode="wait" initial={false}>
      {!sent || !phone ? (
        <motion.div key="phone" initial={{ opacity: 0, x: -12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -12 }}>
          <PhoneStep defaultPhone={phone ?? ''} submitting={requestState.isLoading} error={error} onSubmit={(p) => void send(p)} />
        </motion.div>
      ) : (
        <motion.div key="code" initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 12 }}>
          <CodeStep
            sentTo={sent.sentTo}
            devCode={sent.devCode}
            needName={needName}
            resendIn={seconds}
            resending={requestState.isLoading}
            submitting={verifyState.isLoading}
            error={error}
            onSubmit={(v) => void verify(v)}
            onResend={() => void send(phone, true)}
            onChangeNumber={reset}
          />
        </motion.div>
      )}
    </AnimatePresence>
  );
}

type LoginValues = z.input<typeof loginSchema>;

/** Email + password. */
export function EmailSignIn({ onSignedIn }: { onSignedIn: Done }) {
  const { t } = useTranslation('auth');
  const [login, state] = useLoginMutation();
  const [show, setShow] = useState(false);
  const form = useForm<LoginValues>({ resolver: zodResolver(loginSchema), defaultValues: { email: '', password: '' } });
  const { errors } = form.formState;

  const submit = form.handleSubmit(async (v) => {
    try {
      onSignedIn(await login(loginSchema.parse(v)).unwrap());
    } catch {
      /* shown below from state.error */
    }
  });

  return (
    <Box component="form" noValidate onSubmit={submit}>
      <Stack spacing={2}>
        <TextField
          {...form.register('email')}
          type="email"
          label={t('email.emailLabel')}
          autoComplete="username"
          error={!!errors.email}
          helperText={errors.email?.message ?? ' '}
        />
        <TextField
          {...form.register('password')}
          type={show ? 'text' : 'password'}
          label={t('email.passwordLabel')}
          autoComplete="current-password"
          error={!!errors.password}
          helperText={errors.password?.message ?? ' '}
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
        <Button type="submit" variant="contained" size="large" disabled={state.isLoading}>
          {state.isLoading ? t('email.signingIn') : t('email.signIn')}
        </Button>
        <Link component={RouterLink} to="/forgot-password" variant="body2" sx={{ alignSelf: 'center' }}>
          {t('login.forgot')}
        </Link>
      </Stack>
    </Box>
  );
}

/** Prominent passkey button. Renders nothing when the browser has no WebAuthn. */
export function PasskeyButton({ onSignedIn }: { onSignedIn: Done }) {
  const { t } = useTranslation('auth');
  const { signIn, loading } = usePasskeySignIn();
  const [message, setMessage] = useState<{ severity: 'info' | 'error'; text: string } | null>(null);
  if (!webAuthnSupported()) return null;

  const run = async () => {
    setMessage(null);
    try {
      onSignedIn(await signIn());
    } catch (err) {
      if (isPasskeyCancel(err)) setMessage({ severity: 'info', text: t('login.passkeyCancelled') });
      else setMessage({ severity: 'error', text: errorMessage(err, t('login.passkeyFailed')) });
    }
  };

  return (
    <Stack spacing={1}>
      <Button
        variant="outlined"
        size="large"
        startIcon={<FingerprintIcon />}
        onClick={() => void run()}
        disabled={loading}
        sx={{ borderWidth: 1.5, '&:hover': { borderWidth: 1.5 }, py: 1.25 }}
      >
        {loading ? t('login.passkeyWorking') : t('login.passkey')}
      </Button>
      {message && <Alert severity={message.severity}>{message.text}</Alert>}
    </Stack>
  );
}
