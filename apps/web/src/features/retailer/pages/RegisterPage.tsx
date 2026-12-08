import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { Link as RouterLink, useNavigate, useSearchParams } from 'react-router-dom';
import { Controller, useFieldArray, useForm, type FieldPath } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Divider,
  IconButton,
  LinearProgress,
  MenuItem,
  Step,
  StepLabel,
  Stepper,
  TextField,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { useTranslation } from 'react-i18next';
import { SHOP_CATEGORIES, shopRegistrationSchema, type ShopRegistrationInput } from '@santhe/shared';
import { useAppSelector } from '@/app/store';
import { errorCode, errorMessage, fieldErrors } from '@/shared/api/baseApi';
import { ImageUploader } from '@/shared/components/ImageUploader';
import { ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { useToast } from '@/shared/components/Toast';
import { useRetailerApplicationsQuery, useRetailerRegisterMutation, useRetailerResubmitMutation } from '../api';
import { LocationPicker } from '../components/LocationPicker';
import { REGISTRATION_STEPS, stepForFields } from '../utils';

const LICENCE_TYPES = ['TRADE_LICENCE', 'FSSAI', 'DRUG_LICENCE', 'GST', 'SHOP_ESTABLISHMENT', 'OTHER'] as const;

type Form = ShopRegistrationInput;

/** Multi-step shop registration (any signed-in user). Also used to edit and resubmit a rejected application. */
export function RegisterPage() {
  const { t } = useTranslation('retailer');
  const theme = useTheme();
  const narrow = useMediaQuery(theme.breakpoints.down('sm'));
  const navigate = useNavigate();
  const toast = useToast();
  const user = useAppSelector((s) => s.auth.user);
  const [params] = useSearchParams();
  const resubmitId = params.get('resubmit');
  const apps = useRetailerApplicationsQuery(undefined, { skip: !resubmitId });
  const existing = useMemo(() => apps.data?.find((a) => a.id === resubmitId), [apps.data, resubmitId]);

  const [step, setStep] = useState(0);
  const [serverError, setServerError] = useState<string | null>(null);
  const [areaError, setAreaError] = useState<string | null>(null);
  const [register, registerState] = useRetailerRegisterMutation();
  const [resubmit, resubmitState] = useRetailerResubmitMutation();
  const submitting = registerState.isLoading || resubmitState.isLoading;

  const form = useForm<Form>({
    resolver: zodResolver(shopRegistrationSchema),
    mode: 'onTouched',
    defaultValues: {
      ownerName: user?.fullName ?? '',
      shopName: '',
      shopNameKn: '',
      phone: user?.phone ?? '',
      email: user?.email ?? null,
      category: 'GROCERY',
      addressLine: '',
      pincode: '',
      photos: [],
      businessName: '',
      gstin: '',
      licences: [],
      bankAccountNo: '',
      bankIfsc: '',
      bankHolder: user?.fullName ?? '',
      serviceRadiusKm: 3,
      openingTime: '07:00',
      closingTime: '22:00',
    },
  });
  const { control, handleSubmit, trigger, reset, setError, watch, setValue, formState } = form;
  const licences = useFieldArray({ control, name: 'licences' });

  useEffect(() => {
    if (existing) reset({ ...existing.form, email: existing.form.email || null, gstin: existing.form.gstin ?? '', bankAccountNo: '' });
  }, [existing, reset]);

  const current = REGISTRATION_STEPS[step]!;
  const last = step === REGISTRATION_STEPS.length - 1;
  const values = watch();
  const err = (name: string) => {
    const parts = name.split('.');
    let e: unknown = formState.errors;
    for (const p of parts) e = (e as Record<string, unknown> | undefined)?.[p];
    return (e as { message?: string } | undefined)?.message;
  };

  const next = async () => {
    const ok = await trigger(current.fields as Array<FieldPath<Form>>);
    if (ok) {
      setStep((s) => Math.min(s + 1, REGISTRATION_STEPS.length - 1));
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const onSubmit = handleSubmit(
    async (data) => {
      setServerError(null);
      setAreaError(null);
      try {
        if (resubmitId) await resubmit({ id: resubmitId, body: data }).unwrap();
        else await register(data).unwrap();
        toast(resubmitId ? t('register.resubmitted') : t('register.success'), 'success');
        navigate('/retailer/application', { replace: true });
      } catch (e) {
        if (errorCode(e) === 'OUT_OF_SERVICE_AREA') {
          setAreaError(t('register.location.outOfArea'));
          setStep(1);
          return;
        }
        const fe = fieldErrors(e);
        const names = Object.keys(fe);
        if (names.length) {
          for (const n of names) setError(n as FieldPath<Form>, { message: fe[n]?.[0] });
          const s = stepForFields(names);
          if (s >= 0) setStep(s);
        }
        setServerError(errorMessage(e));
      }
    },
    (errors) => {
      const s = stepForFields(Object.keys(errors));
      if (s >= 0) setStep(s);
    },
  );

  if (resubmitId && apps.isLoading) return <Shell title={t('register.title')}><LoadingSkeleton variant="detail" /></Shell>;
  if (resubmitId && apps.error) return <Shell title={t('register.title')}><ErrorState error={apps.error} onRetry={() => void apps.refetch()} /></Shell>;

  return (
    <Shell title={resubmitId ? t('register.resubmitTitle') : t('register.title')} subtitle={t('register.subtitle')}>
      {narrow ? (
        <Box sx={{ mb: 2 }}>
          <Typography variant="body2" color="text.secondary">
            {t('register.stepOf', { current: step + 1, total: REGISTRATION_STEPS.length })} · {t(`register.steps.${current.key}`)}
          </Typography>
          <LinearProgress variant="determinate" value={((step + 1) / REGISTRATION_STEPS.length) * 100} sx={{ mt: 1, borderRadius: 1 }} />
        </Box>
      ) : (
        <Stepper activeStep={step} alternativeLabel sx={{ mb: 3 }}>
          {REGISTRATION_STEPS.map((s) => (
            <Step key={s.key}>
              <StepLabel>{t(`register.steps.${s.key}`)}</StepLabel>
            </Step>
          ))}
        </Stepper>
      )}

      <Card>
        <CardContent component="form" noValidate onSubmit={(e) => e.preventDefault()} sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          {step === 0 && (
            <>
              <Typography variant="h4">{t('register.steps.owner')}</Typography>
              <Controller name="ownerName" control={control} render={({ field }) => <TextField {...field} required label={t('register.fields.ownerName')} error={!!err('ownerName')} helperText={err('ownerName')} autoComplete="name" />} />
              <Controller name="shopName" control={control} render={({ field }) => <TextField {...field} required label={t('register.fields.shopName')} error={!!err('shopName')} helperText={err('shopName')} />} />
              <Controller name="shopNameKn" control={control} render={({ field }) => <TextField {...field} value={field.value ?? ''} label={t('register.fields.shopNameKn')} error={!!err('shopNameKn')} helperText={err('shopNameKn') ?? t('common.optional')} lang="kn" />} />
              <Controller
                name="category"
                control={control}
                render={({ field }) => (
                  <TextField {...field} select required label={t('register.fields.category')} error={!!err('category')} helperText={err('category')}>
                    {SHOP_CATEGORIES.map((c) => (
                      <MenuItem key={c} value={c}>
                        {t(`categories.${c}`)}
                      </MenuItem>
                    ))}
                  </TextField>
                )}
              />
              <Box className="grid gap-4 sm:grid-cols-2">
                <Controller name="phone" control={control} render={({ field }) => <TextField {...field} required type="tel" label={t('register.fields.phone')} error={!!err('phone')} helperText={err('phone') ?? t('register.hints.phone')} autoComplete="tel" />} />
                <Controller
                  name="email"
                  control={control}
                  render={({ field }) => (
                    <TextField {...field} value={field.value ?? ''} onChange={(e) => field.onChange(e.target.value.trim() === '' ? null : e.target.value)} type="email" label={t('register.fields.email')} error={!!err('email')} helperText={err('email') ?? t('common.optional')} autoComplete="email" />
                  )}
                />
              </Box>
              <Box className="grid gap-4 sm:grid-cols-2">
                <Controller name="businessName" control={control} render={({ field }) => <TextField {...field} value={field.value ?? ''} label={t('register.fields.businessName')} error={!!err('businessName')} helperText={err('businessName') ?? t('common.optional')} />} />
                <Controller name="gstin" control={control} render={({ field }) => <TextField {...field} value={field.value ?? ''} onChange={(e) => field.onChange(e.target.value.toUpperCase())} label={t('register.fields.gstin')} error={!!err('gstin')} helperText={err('gstin') ?? t('register.hints.gstin')} />} />
              </Box>
            </>
          )}

          {step === 1 && (
            <>
              <Typography variant="h4">{t('register.steps.location')}</Typography>
              {areaError && <Alert severity="error">{areaError}</Alert>}
              <LocationPicker
                value={{ lat: values.lat, lng: values.lng }}
                onChange={(p) => {
                  setAreaError(null);
                  setValue('lat', p.lat, { shouldValidate: true });
                  setValue('lng', p.lng, { shouldValidate: true });
                }}
                error={err('lat') || err('lng') ? t('register.location.pinRequired') : undefined}
              />
              <Controller name="addressLine" control={control} render={({ field }) => <TextField {...field} required multiline minRows={2} label={t('register.fields.addressLine')} error={!!err('addressLine')} helperText={err('addressLine')} autoComplete="street-address" />} />
              <Box className="grid gap-4 sm:grid-cols-2">
                <Controller name="pincode" control={control} render={({ field }) => <TextField {...field} required label={t('register.fields.pincode')} error={!!err('pincode')} helperText={err('pincode')} slotProps={{ htmlInput: { inputMode: 'numeric', maxLength: 6 } }} autoComplete="postal-code" />} />
                <Controller
                  name="serviceRadiusKm"
                  control={control}
                  render={({ field }) => (
                    <TextField {...field} type="number" label={t('register.fields.serviceRadiusKm')} onChange={(e) => field.onChange(e.target.value === '' ? NaN : Number(e.target.value))} value={Number.isNaN(field.value) ? '' : field.value} error={!!err('serviceRadiusKm')} helperText={err('serviceRadiusKm') ?? t('register.hints.radius')} slotProps={{ htmlInput: { min: 0.5, max: 15, step: 0.5 } }} />
                  )}
                />
              </Box>
              <Box className="grid grid-cols-2 gap-4">
                <Controller name="openingTime" control={control} render={({ field }) => <TextField {...field} type="time" label={t('register.fields.openingTime')} error={!!err('openingTime')} helperText={err('openingTime')} slotProps={{ inputLabel: { shrink: true } }} />} />
                <Controller name="closingTime" control={control} render={({ field }) => <TextField {...field} type="time" label={t('register.fields.closingTime')} error={!!err('closingTime')} helperText={err('closingTime')} slotProps={{ inputLabel: { shrink: true } }} />} />
              </Box>
            </>
          )}

          {step === 2 && (
            <>
              <Typography variant="h4">{t('register.steps.photos')}</Typography>
              <Typography variant="body2" color="text.secondary">
                {t('register.hints.photos')}
              </Typography>
              <Controller
                name="photos"
                control={control}
                render={({ field }) => (
                  <ImageUploader value={field.value ?? []} onChange={(urls) => { field.onChange(urls); void trigger('photos'); }} folder="shops" max={6} label={t('register.addPhoto')} error={!!err('photos')} helperText={err('photos')} />
                )}
              />
            </>
          )}

          {step === 3 && (
            <>
              <Typography variant="h4">{t('register.steps.licences')}</Typography>
              <Typography variant="body2" color="text.secondary">
                {t('register.hints.licences')}
              </Typography>
              {licences.fields.length === 0 && (
                <Typography variant="body2" color="text.secondary">
                  {t('register.noLicences')}
                </Typography>
              )}
              {licences.fields.map((f, i) => (
                <Card key={f.id} variant="outlined">
                  <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <Box className="flex items-center justify-between">
                      <Typography fontWeight={600}>{t('register.licenceN', { n: i + 1 })}</Typography>
                      <IconButton aria-label={t('register.removeLicence')} onClick={() => licences.remove(i)}>
                        <DeleteOutlineIcon />
                      </IconButton>
                    </Box>
                    <Box className="grid gap-4 sm:grid-cols-2">
                      <Controller
                        name={`licences.${i}.type`}
                        control={control}
                        render={({ field }) => (
                          <TextField {...field} select label={t('register.fields.licenceType')} error={!!err(`licences.${i}.type`)} helperText={err(`licences.${i}.type`)}>
                            {LICENCE_TYPES.map((lt) => (
                              <MenuItem key={lt} value={lt}>
                                {t(`register.licenceTypes.${lt}`)}
                              </MenuItem>
                            ))}
                          </TextField>
                        )}
                      />
                      <Controller name={`licences.${i}.number`} control={control} render={({ field }) => <TextField {...field} label={t('register.fields.licenceNumber')} error={!!err(`licences.${i}.number`)} helperText={err(`licences.${i}.number`)} />} />
                    </Box>
                    <Controller
                      name={`licences.${i}.url`}
                      control={control}
                      render={({ field }) => (
                        <ImageUploader value={field.value ? [field.value] : []} onChange={(urls) => field.onChange(urls[0] ?? null)} folder="documents" allowPdf max={1} label={t('register.fields.licenceDocument')} />
                      )}
                    />
                  </CardContent>
                </Card>
              ))}
              <Button startIcon={<AddIcon />} variant="outlined" onClick={() => licences.append({ type: 'TRADE_LICENCE', number: '', url: null })} sx={{ alignSelf: 'flex-start' }}>
                {t('register.addLicence')}
              </Button>
            </>
          )}

          {step === 4 && (
            <>
              <Typography variant="h4">{t('register.steps.bank')}</Typography>
              {resubmitId && <Alert severity="info">{t('register.hints.bankAccountResubmit')}</Alert>}
              <Controller name="bankHolder" control={control} render={({ field }) => <TextField {...field} required label={t('register.fields.bankHolder')} error={!!err('bankHolder')} helperText={err('bankHolder')} />} />
              <Box className="grid gap-4 sm:grid-cols-2">
                <Controller name="bankAccountNo" control={control} render={({ field }) => <TextField {...field} required label={t('register.fields.bankAccountNo')} error={!!err('bankAccountNo')} helperText={err('bankAccountNo')} slotProps={{ htmlInput: { inputMode: 'numeric', autoComplete: 'off' } }} />} />
                <Controller name="bankIfsc" control={control} render={({ field }) => <TextField {...field} required onChange={(e) => field.onChange(e.target.value.toUpperCase())} label={t('register.fields.bankIfsc')} error={!!err('bankIfsc')} helperText={err('bankIfsc') ?? t('register.hints.ifsc')} />} />
              </Box>
              <Alert severity="info" variant="outlined">
                {t('register.bank.upiNote')}
              </Alert>
            </>
          )}

          {step === 5 && (
            <>
              <Typography variant="h4">{t('register.review.title')}</Typography>
              <ReviewSection title={t('register.steps.owner')} onEdit={() => setStep(0)} editLabel={t('register.review.edit')}>
                <ReviewLine label={t('register.fields.shopName')} value={`${values.shopName}${values.shopNameKn ? ` · ${values.shopNameKn}` : ''}`} />
                <ReviewLine label={t('register.fields.category')} value={t(`categories.${values.category}`)} />
                <ReviewLine label={t('register.fields.ownerName')} value={values.ownerName} />
                <ReviewLine label={t('register.fields.phone')} value={values.phone} />
                {values.email && <ReviewLine label={t('register.fields.email')} value={values.email} />}
                {values.gstin && <ReviewLine label={t('register.fields.gstin')} value={values.gstin} />}
              </ReviewSection>
              <ReviewSection title={t('register.steps.location')} onEdit={() => setStep(1)} editLabel={t('register.review.edit')}>
                <ReviewLine label={t('register.fields.addressLine')} value={`${values.addressLine}, ${values.pincode}`} />
                <ReviewLine label={t('register.review.pin')} value={values.lat != null && values.lng != null ? `${values.lat.toFixed(5)}, ${values.lng.toFixed(5)}` : '—'} />
                <ReviewLine label={t('register.review.hours')} value={`${values.openingTime} – ${values.closingTime} · ${values.serviceRadiusKm} km`} />
              </ReviewSection>
              <ReviewSection title={t('register.steps.photos')} onEdit={() => setStep(2)} editLabel={t('register.review.edit')}>
                <Box className="flex flex-wrap gap-2">
                  {(values.photos ?? []).map((p) => (
                    <Box key={p} component="img" src={p} alt="" sx={{ width: 64, height: 64, objectFit: 'cover', borderRadius: 1 }} />
                  ))}
                </Box>
              </ReviewSection>
              <ReviewSection title={t('register.steps.licences')} onEdit={() => setStep(3)} editLabel={t('register.review.edit')}>
                <Typography variant="body2">{values.licences?.length ? values.licences.map((l) => `${t(`register.licenceTypes.${l.type}`, { defaultValue: l.type })}: ${l.number}`).join(' · ') : t('register.noLicences')}</Typography>
              </ReviewSection>
              <ReviewSection title={t('register.steps.bank')} onEdit={() => setStep(4)} editLabel={t('register.review.edit')}>
                <ReviewLine label={t('register.fields.bankHolder')} value={values.bankHolder} />
                <ReviewLine label={t('register.fields.bankAccountNo')} value={values.bankAccountNo ? `••••${values.bankAccountNo.slice(-4)}` : '—'} />
                <ReviewLine label={t('register.fields.bankIfsc')} value={values.bankIfsc} />
              </ReviewSection>
              <Alert severity="info">{t('register.review.confirmNote')}</Alert>
            </>
          )}

          {serverError && <Alert severity="error">{serverError}</Alert>}

          <Divider />
          <Box className="flex items-center justify-between gap-2">
            <Button onClick={() => setStep((s) => Math.max(0, s - 1))} disabled={step === 0 || submitting}>
              {t('common.back')}
            </Button>
            {last ? (
              <Button variant="contained" size="large" onClick={() => void onSubmit()} disabled={submitting}>
                {submitting ? t('register.submitting') : resubmitId ? t('register.resubmit') : t('register.submit')}
              </Button>
            ) : (
              <Button variant="contained" size="large" onClick={() => void next()}>
                {t('common.next')}
              </Button>
            )}
          </Box>
        </CardContent>
      </Card>
    </Shell>
  );
}

function Shell({ title, subtitle, children }: { title: string; subtitle?: string; children: ReactNode }) {
  const { t } = useTranslation('retailer');
  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
      <Box className="mx-auto w-full max-w-3xl px-4 py-4 sm:py-8">
        <Button component={RouterLink} to="/retailer/application" startIcon={<ArrowBackIcon />} sx={{ mb: 1, ml: -1 }}>
          {t('application.title')}
        </Button>
        <Typography variant="h2" component="h1">
          {title}
        </Typography>
        {subtitle && (
          <Typography color="text.secondary" sx={{ mt: 0.5, mb: 3 }}>
            {subtitle}
          </Typography>
        )}
        {children}
      </Box>
    </Box>
  );
}

function ReviewSection({ title, onEdit, editLabel, children }: { title: string; onEdit: () => void; editLabel: string; children: ReactNode }) {
  return (
    <Box sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 2 }}>
      <Box className="mb-1 flex items-center justify-between gap-2">
        <Typography fontWeight={700}>{title}</Typography>
        <Button size="small" onClick={onEdit}>
          {editLabel}
        </Button>
      </Box>
      {children}
    </Box>
  );
}

function ReviewLine({ label, value }: { label: string; value: string }) {
  return (
    <Box className="flex flex-wrap justify-between gap-x-4 py-0.5">
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body2" sx={{ textAlign: 'right', wordBreak: 'break-word' }}>
        {value}
      </Typography>
    </Box>
  );
}
