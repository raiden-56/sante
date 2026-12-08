import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  List,
  ListItem,
  ListItemIcon,
  ListItemText,
  Stack,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import FingerprintIcon from '@mui/icons-material/Fingerprint';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import PhoneAndroidOutlinedIcon from '@mui/icons-material/PhoneAndroidOutlined';
import ComputerOutlinedIcon from '@mui/icons-material/ComputerOutlined';
import LogoutIcon from '@mui/icons-material/Logout';
import { useTranslation } from 'react-i18next';
import { startRegistration, WebAuthnError } from '@simplewebauthn/browser';
import { password as passwordRule, type PasskeyDTO, type SessionDTO } from '@santhe/shared';
import { setUser, useAppDispatch, useAppSelector } from '@/app/store';
import { errorMessage } from '@/shared/api/baseApi';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { useToast } from '@/shared/components/Toast';
import { AccountPage } from '../../components/AccountPage';
import {
  useChangePasswordMutation,
  useDeletePasskeyMutation,
  usePasskeyRegisterOptionsMutation,
  usePasskeyRegisterVerifyMutation,
  usePasskeysQuery,
  useRenamePasskeyMutation,
  useRevokeOtherSessionsMutation,
  useRevokeSessionMutation,
  useSessionsQuery,
} from '../../api';
import { isPasskeyCancel, useRefreshUser, useSignOut, webAuthnSupported } from '../../hooks';
import { formatDateTime } from '../../utils';

// ── Password ──

function PasswordCard() {
  const { t } = useTranslation('auth');
  const user = useAppSelector((s) => s.auth.user)!;
  const dispatch = useAppDispatch();
  const toast = useToast();
  const [change, state] = useChangePasswordMutation();
  const hasPassword = user.hasPassword;

  const schema = z
    .object({ currentPassword: z.string(), newPassword: passwordRule, confirm: z.string() })
    .superRefine((v, ctx) => {
      if (hasPassword && !v.currentPassword) ctx.addIssue({ code: 'custom', path: ['currentPassword'], message: 'required' });
      if (v.newPassword !== v.confirm) ctx.addIssue({ code: 'custom', path: ['confirm'], message: 'mismatch' });
    });
  type Values = z.input<typeof schema>;
  const form = useForm<Values>({ resolver: zodResolver(schema), defaultValues: { currentPassword: '', newPassword: '', confirm: '' } });
  const { errors } = form.formState;

  const submit = form.handleSubmit(async (v) => {
    try {
      const updated = await change({ currentPassword: hasPassword ? v.currentPassword : undefined, newPassword: v.newPassword }).unwrap();
      dispatch(setUser(updated));
      form.reset();
      toast(t('security.password.saved'), 'success');
    } catch {
      /* shown from state.error */
    }
  });

  return (
    <Card>
      <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
        <Typography variant="h4" component="h2">
          {hasPassword ? t('security.password.changeTitle') : t('security.password.setTitle')}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {hasPassword ? t('security.password.changeBody') : t('security.password.setBody')}
        </Typography>
        {!user.email && (
          <Alert severity="info" sx={{ mb: 2 }}>
            {t('security.password.needEmail')}
          </Alert>
        )}
        <Box component="form" noValidate onSubmit={submit}>
          {/* Hidden username helps password managers save the right account. */}
          <input type="text" name="username" autoComplete="username" value={user.email ?? user.phone ?? ''} readOnly hidden />
          <Stack spacing={1.5}>
            {hasPassword && (
              <TextField
                {...form.register('currentPassword')}
                type="password"
                label={t('security.password.current')}
                autoComplete="current-password"
                error={!!errors.currentPassword}
                helperText={errors.currentPassword ? t('security.password.currentRequired') : ' '}
              />
            )}
            <TextField
              {...form.register('newPassword')}
              type="password"
              label={t('security.password.new')}
              autoComplete="new-password"
              error={!!errors.newPassword}
              helperText={errors.newPassword?.message ?? t('register.passwordHelper')}
            />
            <TextField
              {...form.register('confirm')}
              type="password"
              label={t('security.password.confirm')}
              autoComplete="new-password"
              error={!!errors.confirm}
              helperText={errors.confirm ? t('security.password.mismatch') : ' '}
            />
            {state.error && <Alert severity="error">{errorMessage(state.error)}</Alert>}
            <Box>
              <Button type="submit" variant="contained" disabled={state.isLoading}>
                {state.isLoading ? t('security.password.saving') : t('security.password.save')}
              </Button>
            </Box>
          </Stack>
        </Box>
      </CardContent>
    </Card>
  );
}

// ── Passkeys ──

function PasskeysCard() {
  const { t } = useTranslation('auth');
  const locale = useAppSelector((s) => s.ui.locale);
  const toast = useToast();
  const refreshUser = useRefreshUser();
  const list = usePasskeysQuery();
  const [getOptions, optionsState] = usePasskeyRegisterOptionsMutation();
  const [verify, verifyState] = usePasskeyRegisterVerifyMutation();
  const [rename, renameState] = useRenamePasskeyMutation();
  const [remove, removeState] = useDeletePasskeyMutation();
  const [renaming, setRenaming] = useState<PasskeyDTO | null>(null);
  const [nickname, setNickname] = useState('');
  const [removing, setRemoving] = useState<PasskeyDTO | null>(null);
  const [error, setError] = useState<string | null>(null);
  const supported = webAuthnSupported();
  const adding = optionsState.isLoading || verifyState.isLoading;

  const add = async () => {
    setError(null);
    try {
      const optionsJSON = await getOptions().unwrap();
      const response = await startRegistration({ optionsJSON });
      await verify({ response }).unwrap();
      await refreshUser();
      toast(t('security.passkeys.added'), 'success');
    } catch (err) {
      if (isPasskeyCancel(err)) toast(t('security.passkeys.cancelled'), 'info');
      else if (err instanceof WebAuthnError && err.code === 'ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED') setError(t('security.passkeys.alreadyAdded'));
      else setError(errorMessage(err));
    }
  };

  const saveName = async () => {
    if (!renaming) return;
    try {
      await rename({ id: renaming.id, nickname: nickname.trim() }).unwrap();
      toast(t('security.passkeys.renamed'), 'success');
      setRenaming(null);
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const confirmRemove = async () => {
    if (!removing) return;
    try {
      await remove(removing.id).unwrap();
      await refreshUser();
      toast(t('security.passkeys.removed'), 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setRemoving(null);
    }
  };

  return (
    <Card>
      <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
        <Box className="flex flex-wrap items-start justify-between gap-3">
          <Box className="min-w-0 flex-1">
            <Typography variant="h4" component="h2">
              {t('security.passkeys.title')}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 480 }}>
              {t('security.passkeys.body')}
            </Typography>
          </Box>
          {supported && (
            <Button variant="contained" startIcon={<FingerprintIcon />} onClick={() => void add()} disabled={adding}>
              {adding ? t('security.passkeys.adding') : t('security.passkeys.add')}
            </Button>
          )}
        </Box>
        {!supported && (
          <Alert severity="info" sx={{ mt: 2 }}>
            {t('security.passkeys.unsupported')}
          </Alert>
        )}
        {error && (
          <Alert severity="error" sx={{ mt: 2 }} onClose={() => setError(null)}>
            {error}
          </Alert>
        )}

        <Box sx={{ mt: 2 }}>
          {list.isLoading ? (
            <LoadingSkeleton count={2} />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : !list.data?.length ? (
            <EmptyState icon={<FingerprintIcon fontSize="inherit" />} title={t('security.passkeys.empty')} body={t('security.passkeys.emptyBody')} />
          ) : (
            <List disablePadding>
              {list.data.map((p) => (
                <ListItem
                  key={p.id}
                  divider
                  disableGutters
                  secondaryAction={
                    <Box className="flex">
                      <Tooltip title={t('security.passkeys.rename')}>
                        <IconButton
                          aria-label={`${t('security.passkeys.rename')} ${p.nickname ?? t('security.passkeys.unnamed')}`}
                          onClick={() => {
                            setRenaming(p);
                            setNickname(p.nickname ?? '');
                          }}
                        >
                          <EditOutlinedIcon />
                        </IconButton>
                      </Tooltip>
                      <Tooltip title={t('security.passkeys.remove')}>
                        <IconButton
                          edge="end"
                          aria-label={`${t('security.passkeys.remove')} ${p.nickname ?? t('security.passkeys.unnamed')}`}
                          onClick={() => setRemoving(p)}
                        >
                          <DeleteOutlineIcon />
                        </IconButton>
                      </Tooltip>
                    </Box>
                  }
                  sx={{ pr: 12 }}
                >
                  <ListItemIcon sx={{ minWidth: 40, color: 'primary.main' }}>
                    <FingerprintIcon />
                  </ListItemIcon>
                  <ListItemText
                    primary={p.nickname ?? t('security.passkeys.unnamed')}
                    secondary={
                      <>
                        {p.lastUsedAt
                          ? t('security.passkeys.lastUsed', { date: formatDateTime(p.lastUsedAt, locale) })
                          : t('security.passkeys.neverUsed')}
                        {' · '}
                        {p.backedUp ? t('security.passkeys.synced') : t('security.passkeys.deviceBound')}
                      </>
                    }
                    slotProps={{ primary: { fontWeight: 600 } }}
                  />
                </ListItem>
              ))}
            </List>
          )}
        </Box>
      </CardContent>

      <Dialog open={!!renaming} onClose={() => setRenaming(null)} fullWidth maxWidth="xs">
        <DialogTitle>{t('security.passkeys.renameTitle')}</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            sx={{ mt: 1 }}
            label={t('security.passkeys.nickname')}
            helperText={t('security.passkeys.nicknameHelper')}
            value={nickname}
            onChange={(e) => setNickname(e.target.value.slice(0, 40))}
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setRenaming(null)}>{t('common:actions.cancel')}</Button>
          <Button variant="contained" onClick={() => void saveName()} disabled={renameState.isLoading}>
            {t('common:actions.save')}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmationDialog
        open={!!removing}
        title={t('security.passkeys.removeTitle')}
        body={t('security.passkeys.removeBody')}
        confirmLabel={t('security.passkeys.remove')}
        destructive
        loading={removeState.isLoading}
        onConfirm={() => void confirmRemove()}
        onClose={() => setRemoving(null)}
      />
    </Card>
  );
}

// ── Sessions ──

const isMobileAgent = (s: SessionDTO) => /android|iphone|ipad|ios|mobile/i.test(`${s.deviceName ?? ''} ${s.userAgent ?? ''}`);

function SessionsCard() {
  const { t } = useTranslation('auth');
  const locale = useAppSelector((s) => s.ui.locale);
  const toast = useToast();
  const { signOut } = useSignOut();
  const list = useSessionsQuery();
  const [revoke, revokeState] = useRevokeSessionMutation();
  const [revokeOthers, othersState] = useRevokeOtherSessionsMutation();
  const [target, setTarget] = useState<SessionDTO | null>(null);
  const [confirmOthers, setConfirmOthers] = useState(false);
  const others = list.data?.filter((s) => !s.current).length ?? 0;

  const doRevoke = async () => {
    if (!target) return;
    try {
      await revoke(target.id).unwrap();
      if (target.current) {
        await signOut();
        return;
      }
      toast(t('security.sessions.revoked'), 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setTarget(null);
    }
  };

  const doRevokeOthers = async () => {
    try {
      const res = await revokeOthers().unwrap();
      toast(t('security.sessions.othersRevoked', { count: res.revoked }), 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setConfirmOthers(false);
    }
  };

  return (
    <Card>
      <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
        <Box className="flex flex-wrap items-start justify-between gap-3">
          <Box className="min-w-0 flex-1">
            <Typography variant="h4" component="h2">
              {t('security.sessions.title')}
            </Typography>
            <Typography variant="body2" color="text.secondary">
              {t('security.sessions.body')}
            </Typography>
          </Box>
          {others > 0 && (
            <Button variant="outlined" color="error" startIcon={<LogoutIcon />} onClick={() => setConfirmOthers(true)}>
              {t('security.sessions.revokeOthers')}
            </Button>
          )}
        </Box>
        <Box sx={{ mt: 2 }}>
          {list.isLoading ? (
            <LoadingSkeleton count={2} />
          ) : list.isError ? (
            <ErrorState error={list.error} onRetry={() => void list.refetch()} />
          ) : (
            <List disablePadding>
              {list.data?.map((s) => (
                <ListItem
                  key={s.id}
                  divider
                  disableGutters
                  secondaryAction={
                    <Button size="small" color="error" onClick={() => setTarget(s)}>
                      {t('security.sessions.revoke')}
                    </Button>
                  }
                  sx={{ pr: 12 }}
                >
                  <ListItemIcon sx={{ minWidth: 40, color: 'primary.main' }}>
                    {isMobileAgent(s) ? <PhoneAndroidOutlinedIcon /> : <ComputerOutlinedIcon />}
                  </ListItemIcon>
                  <ListItemText
                    primary={
                      <Box component="span" className="inline-flex flex-wrap items-center gap-2">
                        <span>{s.deviceName ?? t('security.sessions.unknownDevice')}</span>
                        {s.current && <Chip size="small" color="success" label={t('security.sessions.current')} />}
                      </Box>
                    }
                    secondary={[
                      t('security.sessions.lastActive', { date: formatDateTime(s.lastUsedAt, locale) }),
                      t('security.sessions.since', { date: formatDateTime(s.createdAt, locale) }),
                      s.ipAddress,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                    slotProps={{ primary: { fontWeight: 600 } }}
                  />
                </ListItem>
              ))}
            </List>
          )}
          {list.isSuccess && others === 0 && (
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
              {t('security.sessions.empty')}
            </Typography>
          )}
        </Box>
      </CardContent>

      <ConfirmationDialog
        open={!!target}
        title={t('security.sessions.revokeTitle')}
        body={target?.current ? t('security.sessions.revokeCurrentBody') : t('security.sessions.revokeBody')}
        confirmLabel={t('security.sessions.revoke')}
        destructive
        loading={revokeState.isLoading}
        onConfirm={() => void doRevoke()}
        onClose={() => setTarget(null)}
      />
      <ConfirmationDialog
        open={confirmOthers}
        title={t('security.sessions.revokeOthersTitle')}
        body={t('security.sessions.revokeOthersBody')}
        confirmLabel={t('security.sessions.revokeOthers')}
        destructive
        loading={othersState.isLoading}
        onConfirm={() => void doRevokeOthers()}
        onClose={() => setConfirmOthers(false)}
      />
    </Card>
  );
}

export function SecurityPage() {
  const { t } = useTranslation('auth');
  const user = useAppSelector((s) => s.auth.user);
  if (!user) return null;
  return (
    <AccountPage title={t('security.title')} subtitle={t('security.subtitle')}>
      <Stack spacing={2}>
        <PasskeysCard />
        <PasswordCard />
        <SessionsCard />
      </Stack>
    </AccountPage>
  );
}
