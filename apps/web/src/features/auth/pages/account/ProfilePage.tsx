import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { Alert, Box, Button, Card, CardContent, Stack, TextField } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { profileUpdateSchema } from '@santhe/shared';
import { setUser, useAppDispatch, useAppSelector } from '@/app/store';
import { errorMessage, fieldErrors } from '@/shared/api/baseApi';
import { useToast } from '@/shared/components/Toast';
import { AccountPage } from '../../components/AccountPage';
import { useUpdateProfileMutation } from '../../api';

/** Name is required here; an empty email field means "leave unchanged". */
const formSchema = z
  .object({ fullName: z.string(), email: z.string() })
  .transform((v) => ({ fullName: v.fullName, email: v.email.trim() ? v.email : undefined }))
  .pipe(profileUpdateSchema.required({ fullName: true }));

type FormIn = z.input<typeof formSchema>;
type FormOut = z.output<typeof formSchema>;

export function ProfilePage() {
  const { t } = useTranslation('auth');
  const user = useAppSelector((s) => s.auth.user);
  const dispatch = useAppDispatch();
  const toast = useToast();
  const [save, state] = useUpdateProfileMutation();
  const form = useForm<FormIn, unknown, FormOut>({
    resolver: zodResolver(formSchema),
    values: { fullName: user?.fullName ?? '', email: user?.email ?? '' },
  });
  const { errors, isDirty } = form.formState;
  if (!user) return null;

  const submit = form.handleSubmit(async (v) => {
    try {
      const updated = await save(v).unwrap();
      dispatch(setUser(updated));
      form.reset({ fullName: updated.fullName, email: updated.email ?? '' });
      toast(t('profile.saved'), 'success');
    } catch (err) {
      for (const [field, messages] of Object.entries(fieldErrors(err))) {
        if (messages[0]) form.setError(field as keyof FormIn, { message: messages[0] });
      }
    }
  });

  return (
    <AccountPage title={t('profile.title')} subtitle={t('profile.subtitle')}>
      <Card>
        <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
          <Box component="form" noValidate onSubmit={submit}>
            <Stack spacing={1.5}>
              <TextField
                {...form.register('fullName')}
                label={t('profile.fullName')}
                autoComplete="name"
                error={!!errors.fullName}
                helperText={errors.fullName?.message ?? ' '}
              />
              <TextField
                {...form.register('email')}
                type="email"
                label={t('profile.email')}
                autoComplete="email"
                error={!!errors.email}
                helperText={errors.email?.message ?? ' '}
              />
              <TextField
                label={t('profile.phone')}
                value={user.phone ?? t('profile.noPhone')}
                disabled
                helperText={t('profile.phoneNote')}
              />
              {state.error && <Alert severity="error">{errorMessage(state.error)}</Alert>}
              <Box>
                <Button type="submit" variant="contained" disabled={!isDirty || state.isLoading}>
                  {state.isLoading ? t('profile.saving') : t('profile.save')}
                </Button>
              </Box>
            </Stack>
          </Box>
        </CardContent>
      </Card>
    </AccountPage>
  );
}
