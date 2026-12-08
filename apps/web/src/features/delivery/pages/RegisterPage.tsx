import { useEffect, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Controller, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  MenuItem,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import { useTranslation } from 'react-i18next';
import { VEHICLE_TYPES, riderRegistrationSchema } from '@santhe/shared';
import { errorCode, fieldErrors } from '@/shared/api/baseApi';
import { ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { ImageUploader } from '@/shared/components/ImageUploader';
import { useAppSelector } from '@/app/store';
import { usePublicLocationsQuery, useRegisterRiderMutation, useRiderMeQuery, type RiderRegistrationBody } from '../api';
import { useDeliveryError } from '../hooks';
import { RiderShell } from '../components/RiderShell';

const DOC_TYPES = ['DRIVING_LICENCE', 'RC', 'PHOTO', 'AADHAAR_MASKED'] as const;
type DocType = (typeof DOC_TYPES)[number];

export function RegisterPage() {
  const { t, i18n } = useTranslation('delivery');
  const navigate = useNavigate();
  const describeError = useDeliveryError();
  const user = useAppSelector((s) => s.auth.user);
  const me = useRiderMeQuery();
  const locations = usePublicLocationsQuery();
  const [register, state] = useRegisterRiderMutation();
  const [error, setError] = useState<string | null>(null);

  const form = useForm<RiderRegistrationBody>({
    resolver: zodResolver(riderRegistrationSchema),
    defaultValues: { vehicleType: 'MOTORCYCLE', vehicleNumber: '', licenceNumber: '', homeZoneId: null, documents: [] },
  });

  // Re-applying after a rejection: start from the previous application.
  const previous = me.data;
  useEffect(() => {
    if (previous && previous.status === 'REJECTED') {
      form.reset({
        vehicleType: previous.vehicleType,
        vehicleNumber: previous.vehicleNumber,
        licenceNumber: previous.licenceNumber,
        homeZoneId: previous.homeZoneId,
        documents: (previous.documents ?? []).filter((d): d is { type: DocType; url: string } => (DOC_TYPES as readonly string[]).includes(d.type)).map((d) => ({ type: d.type, url: d.url })),
      });
    }
  }, [previous, form]);

  if (user?.roles.includes('DELIVERY_PARTNER') && previous?.status === 'APPROVED') return <Navigate to="/delivery" replace />;
  if (me.isLoading) {
    return (
      <RiderShell>
        <LoadingSkeleton variant="detail" />
      </RiderShell>
    );
  }
  if (me.error) {
    return (
      <RiderShell>
        <ErrorState error={me.error} onRetry={() => void me.refetch()} />
      </RiderShell>
    );
  }
  if (previous && previous.status !== 'REJECTED') return <Navigate to="/delivery/status" replace />;

  const zones = (locations.data ?? []).flatMap((l) =>
    (l.zones ?? [])
      .filter((z) => z.isActive !== false)
      .map((z) => ({ id: z.id, label: `${z.name} · ${i18n.language === 'kn' && l.nameKn ? l.nameKn : l.name}` })),
  );
  const errors = form.formState.errors;

  const submit = form.handleSubmit(async (values) => {
    setError(null);
    if (!values.documents.some((d) => d.type === 'DRIVING_LICENCE')) {
      form.setError('documents', { message: 'licence' });
      return;
    }
    try {
      await register({ ...values, homeZoneId: values.homeZoneId || null }).unwrap();
      navigate('/delivery/status', { replace: true });
    } catch (e) {
      if (errorCode(e) === 'ALREADY_APPLIED') {
        navigate('/delivery/status', { replace: true });
        return;
      }
      const fe = fieldErrors(e);
      for (const [k, v] of Object.entries(fe)) form.setError(k as keyof RiderRegistrationBody, { message: v[0] });
      setError(describeError(e));
    }
  });

  return (
    <RiderShell>
      <Stack spacing={2} component="form" onSubmit={(e) => void submit(e)} noValidate>
        <Box>
          <Typography variant="h2" component="h1">
            {t('register.title')}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {t('register.subtitle')}
          </Typography>
        </Box>
        {previous?.status === 'REJECTED' && (
          <Alert severity="warning">
            {t('status.rejectedTitle')}: {previous.rejectionReason ?? t('status.noReason')}
          </Alert>
        )}

        <Card>
          <CardContent>
            <Stack spacing={2}>
              <Box>
                <Typography variant="body2" fontWeight={600} sx={{ mb: 1 }}>
                  {t('register.vehicleType')}
                </Typography>
                <Controller
                  name="vehicleType"
                  control={form.control}
                  render={({ field }) => (
                    <ToggleButtonGroup
                      exclusive
                      value={field.value}
                      onChange={(_, v) => v && field.onChange(v)}
                      aria-label={t('register.vehicleType')}
                      className="grid grid-cols-2"
                      sx={{ gap: 1, '& .MuiToggleButton-root': { border: 1, borderColor: 'divider', borderRadius: '4px !important', ml: '0 !important' } }}
                    >
                      {VEHICLE_TYPES.map((v) => (
                        <ToggleButton key={v} value={v} sx={{ py: 1.25 }}>
                          {t(`vehicle.${v}`)}
                        </ToggleButton>
                      ))}
                    </ToggleButtonGroup>
                  )}
                />
              </Box>
              <TextField
                label={t('register.vehicleNumber')}
                placeholder="KA26 AB 1234"
                {...form.register('vehicleNumber')}
                error={!!errors.vehicleNumber}
                helperText={errors.vehicleNumber ? t('register.vehicleNumberError') : t('register.vehicleNumberHint')}
                slotProps={{ htmlInput: { autoCapitalize: 'characters' } }}
              />
              <TextField
                label={t('register.licenceNumber')}
                placeholder="KA2620190001234"
                {...form.register('licenceNumber')}
                error={!!errors.licenceNumber}
                helperText={errors.licenceNumber ? t('register.licenceError') : ' '}
                slotProps={{ htmlInput: { autoCapitalize: 'characters' } }}
              />
              {locations.error ? (
                <Alert severity="warning">{t('register.zonesUnavailable')}</Alert>
              ) : zones.length > 0 ? (
                <Controller
                  name="homeZoneId"
                  control={form.control}
                  render={({ field }) => (
                    <TextField
                      select
                      label={t('register.homeZone')}
                      value={field.value ?? ''}
                      onChange={(e) => field.onChange(e.target.value || null)}
                      helperText={t('register.homeZoneHint')}
                    >
                      <MenuItem value="">{t('register.noZone')}</MenuItem>
                      {zones.map((z) => (
                        <MenuItem key={z.id} value={z.id}>
                          {z.label}
                        </MenuItem>
                      ))}
                    </TextField>
                  )}
                />
              ) : null}
            </Stack>
          </CardContent>
        </Card>

        <Card>
          <CardContent>
            <Typography variant="h5">{t('register.documents')}</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              {t('register.documentsHint')}
            </Typography>
            <Controller
              name="documents"
              control={form.control}
              render={({ field }) => (
                <Stack spacing={2}>
                  {DOC_TYPES.map((type) => {
                    const urls = field.value.filter((d) => d.type === type).map((d) => d.url);
                    return (
                      <Box key={type}>
                        <Typography variant="body2" fontWeight={600} sx={{ mb: 0.75 }}>
                          {t(`documents.${type}`)} {type === 'DRIVING_LICENCE' ? '*' : ''}
                        </Typography>
                        <ImageUploader
                          value={urls}
                          onChange={(next) => field.onChange([...field.value.filter((d) => d.type !== type), ...next.map((url) => ({ type, url }))])}
                          folder="documents"
                          allowPdf
                          max={type === 'RC' ? 2 : 1}
                          label={t('register.upload')}
                          helperText={type === 'AADHAAR_MASKED' ? t('register.aadhaarHint') : undefined}
                        />
                      </Box>
                    );
                  })}
                  {errors.documents && <Alert severity="error">{t('register.documentsError')}</Alert>}
                </Stack>
              )}
            />
          </CardContent>
        </Card>

        {error && <Alert severity="error">{error}</Alert>}

        <Button type="submit" variant="contained" size="large" disabled={state.isLoading} sx={{ minHeight: 52 }}>
          {state.isLoading ? t('common.wait') : t('register.submit')}
        </Button>
        <Typography variant="caption" color="text.secondary" textAlign="center">
          {t('register.privacy')}
        </Typography>
      </Stack>
    </RiderShell>
  );
}
