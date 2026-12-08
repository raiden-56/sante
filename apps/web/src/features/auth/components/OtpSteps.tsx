import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Box, Button, InputAdornment, Link, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { otpRequestSchema, otpVerifySchema } from '@santhe/shared';
import { OTP_LENGTH, onlyDigits } from '../utils';

type PhoneInput = z.input<typeof otpRequestSchema>;
type PhoneOutput = z.output<typeof otpRequestSchema>;

/** Step 1: mobile number. Validated with the shared schema, which normalises to +91XXXXXXXXXX. */
export function PhoneStep({
  defaultPhone = '',
  submitting,
  error,
  onSubmit,
}: {
  defaultPhone?: string;
  submitting?: boolean;
  error?: string | null;
  onSubmit: (phone: string) => void;
}) {
  const { t } = useTranslation('auth');
  const form = useForm<PhoneInput, unknown, PhoneOutput>({
    resolver: zodResolver(otpRequestSchema),
    defaultValues: { phone: defaultPhone.replace(/^\+91/, '') },
  });
  const phoneError = form.formState.errors.phone;

  return (
    <Box component="form" noValidate onSubmit={form.handleSubmit((v) => onSubmit(v.phone))}>
      <Stack spacing={2}>
        <TextField
          {...form.register('phone')}
          label={t('otp.phoneLabel')}
          type="tel"
          autoComplete="tel-national"
          autoFocus
          error={!!phoneError}
          helperText={phoneError ? t('otp.errors.phone') : t('otp.phoneHelper')}
          slotProps={{
            input: { startAdornment: <InputAdornment position="start">+91</InputAdornment> },
            htmlInput: { inputMode: 'tel', maxLength: 16 },
          }}
        />
        {error && <Alert severity="error">{error}</Alert>}
        <Button type="submit" variant="contained" size="large" disabled={submitting}>
          {submitting ? t('otp.sending') : t('otp.sendCode')}
        </Button>
      </Stack>
    </Box>
  );
}

/** The (hidden) empty name field means "not given", which the shared schema expresses as undefined. */
const codeSchema = z
  .object({ code: z.string(), fullName: z.string() })
  .transform((v) => ({ code: v.code, fullName: v.fullName.trim() || undefined }))
  .pipe(otpVerifySchema.pick({ code: true, fullName: true }));
type CodeValues = z.input<typeof codeSchema>;
type CodeOutput = z.output<typeof codeSchema>;

/** Step 2: the 6-digit code, plus the name when this number has no account yet. */
export function CodeStep({
  sentTo,
  devCode,
  needName,
  resendIn,
  resending,
  submitting,
  error,
  onSubmit,
  onResend,
  onChangeNumber,
}: {
  sentTo: string;
  devCode?: string | null;
  needName?: boolean;
  resendIn: number;
  resending?: boolean;
  submitting?: boolean;
  error?: string | null;
  onSubmit: (values: { code: string; fullName?: string }) => void;
  onResend: () => void;
  onChangeNumber: () => void;
}) {
  const { t } = useTranslation('auth');
  const form = useForm<CodeValues, unknown, CodeOutput>({
    resolver: zodResolver(
      codeSchema.superRefine((v, ctx) => {
        if (needName && !v.fullName) ctx.addIssue({ code: 'custom', path: ['fullName'], message: 'required' });
      }),
    ),
    defaultValues: { code: '', fullName: '' },
  });
  const { errors } = form.formState;
  const codeField = form.register('code');

  return (
    <Box
      component="form"
      noValidate
      onSubmit={form.handleSubmit((v) => onSubmit({ code: v.code, fullName: needName ? v.fullName : undefined }))}
    >
      <Stack spacing={2}>
        <Typography variant="body2" color="text.secondary">
          {t('otp.sentTo', { phone: sentTo })}{' '}
          <Link component="button" type="button" variant="body2" onClick={onChangeNumber}>
            {t('otp.changeNumber')}
          </Link>
        </Typography>

        {devCode && (
          <Alert severity="warning" variant="outlined" data-testid="otp-dev-hint">
            {t('otp.devHint', { code: devCode })}
          </Alert>
        )}

        <TextField
          {...codeField}
          onChange={(e) => {
            e.target.value = onlyDigits(e.target.value);
            void codeField.onChange(e);
          }}
          label={t('otp.codeLabel')}
          autoComplete="one-time-code"
          autoFocus={!needName}
          error={!!errors.code}
          helperText={errors.code ? t('otp.errors.code') : ' '}
          slotProps={{
            htmlInput: {
              inputMode: 'numeric',
              pattern: '[0-9]*',
              maxLength: OTP_LENGTH,
              style: { letterSpacing: '0.5em', fontSize: '1.35rem', fontWeight: 600, textAlign: 'center' },
            },
          }}
        />

        {needName && (
          <Box>
            <Typography variant="h5" component="h2">
              {t('otp.nameTitle')}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
              {t('otp.nameHelper')}
            </Typography>
            <TextField
              {...form.register('fullName')}
              label={t('otp.nameLabel')}
              autoComplete="name"
              autoFocus
              error={!!errors.fullName}
              helperText={errors.fullName ? t('otp.errors.name') : ' '}
            />
          </Box>
        )}

        {error && <Alert severity="error">{error}</Alert>}

        <Button type="submit" variant="contained" size="large" disabled={submitting}>
          {submitting ? t('otp.verifying') : needName ? t('otp.createAccount') : t('otp.verify')}
        </Button>
        <Button variant="text" onClick={onResend} disabled={resendIn > 0 || resending}>
          {resendIn > 0 ? t('otp.resendIn', { seconds: resendIn }) : t('otp.resend')}
        </Button>
      </Stack>
    </Box>
  );
}
