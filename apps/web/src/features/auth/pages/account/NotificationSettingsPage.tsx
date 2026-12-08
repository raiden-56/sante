import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { Alert, Box, Button, Card, CardContent, List, ListItem, ListItemText, Stack, Switch, Typography } from '@mui/material';
import NotificationsActiveOutlinedIcon from '@mui/icons-material/NotificationsActiveOutlined';
import NotificationsOffOutlinedIcon from '@mui/icons-material/NotificationsOffOutlined';
import { useTranslation } from 'react-i18next';
import { errorMessage } from '@/shared/api/baseApi';
import { ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { useToast } from '@/shared/components/Toast';
import { AccountPage } from '../../components/AccountPage';
import {
  useNotificationPrefsQuery,
  usePushPublicKeyQuery,
  usePushSubscribeMutation,
  usePushUnsubscribeMutation,
  useSaveNotificationPrefsMutation,
  type NotificationPrefs,
} from '../../api';
import { urlBase64ToUint8Array } from '../../utils';

const PREF_KEYS: Array<keyof NotificationPrefs> = ['orderUpdates', 'promotions', 'push', 'sms', 'email'];

function PreferencesCard() {
  const { t } = useTranslation('auth');
  const toast = useToast();
  const prefs = useNotificationPrefsQuery();
  const [save, saveState] = useSaveNotificationPrefsMutation();

  const toggle = async (key: keyof NotificationPrefs, value: boolean) => {
    if (!prefs.data) return;
    try {
      await save({ ...prefs.data, [key]: value }).unwrap();
      toast(t('notifications.saved'), 'success');
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  return (
    <Card>
      <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
        <Typography variant="h4" component="h2" sx={{ mb: 1 }}>
          {t('notifications.prefsTitle')}
        </Typography>
        {prefs.isLoading ? (
          <LoadingSkeleton count={3} />
        ) : prefs.isError || !prefs.data ? (
          <ErrorState error={prefs.error} onRetry={() => void prefs.refetch()} />
        ) : (
          <List disablePadding>
            {PREF_KEYS.map((key) => (
              <ListItem
                key={key}
                divider
                disableGutters
                secondaryAction={
                  <Switch
                    edge="end"
                    checked={prefs.data![key]}
                    disabled={saveState.isLoading}
                    onChange={(e) => void toggle(key, e.target.checked)}
                    slotProps={{ input: { 'aria-labelledby': `pref-${key}` } }}
                  />
                }
                sx={{ pr: 8 }}
              >
                <ListItemText
                  id={`pref-${key}`}
                  primary={t(`notifications.prefs.${key}`)}
                  secondary={t(`notifications.prefs.${key}Hint`)}
                  slotProps={{ primary: { fontWeight: 600 } }}
                />
              </ListItem>
            ))}
          </List>
        )}
      </CardContent>
    </Card>
  );
}

type PushStatus = 'checking' | 'unsupported' | 'no-worker' | 'denied' | 'on' | 'off';

const pushCapable = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

/** Uses the PWA's existing service worker (push-sw.js is imported into it); never registers a new one. */
async function currentRegistration(): Promise<ServiceWorkerRegistration | null> {
  if (!pushCapable()) return null;
  return (await navigator.serviceWorker.getRegistration()) ?? null;
}

function PushCard() {
  const { t } = useTranslation('auth');
  const toast = useToast();
  const key = usePushPublicKeyQuery();
  const [subscribe] = usePushSubscribeMutation();
  const [unsubscribe] = usePushUnsubscribeMutation();
  const [status, setStatus] = useState<PushStatus>('checking');
  const [busy, setBusy] = useState(false);

  const detect = useCallback(async () => {
    if (!pushCapable()) return setStatus('unsupported');
    if (Notification.permission === 'denied') return setStatus('denied');
    const reg = await currentRegistration();
    if (!reg) return setStatus('no-worker');
    setStatus((await reg.pushManager.getSubscription()) ? 'on' : 'off');
  }, []);

  useEffect(() => {
    void detect();
  }, [detect]);

  const enable = async () => {
    if (!key.data?.publicKey) return;
    setBusy(true);
    try {
      const permission = await Notification.requestPermission();
      if (permission !== 'granted') {
        setStatus(permission === 'denied' ? 'denied' : 'off');
        return;
      }
      const reg = await currentRegistration();
      if (!reg) return setStatus('no-worker');
      const sub =
        (await reg.pushManager.getSubscription()) ??
        (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(key.data.publicKey) }));
      const json = sub.toJSON();
      if (!json.endpoint || !json.keys?.p256dh || !json.keys.auth) throw new Error('Incomplete subscription');
      await subscribe({ endpoint: json.endpoint, keys: { p256dh: json.keys.p256dh, auth: json.keys.auth } }).unwrap();
      setStatus('on');
      toast(t('notifications.push.enabled'), 'success');
    } catch (err) {
      toast(errorMessage(err, t('notifications.push.failed')), 'error');
    } finally {
      setBusy(false);
    }
  };

  const disable = async () => {
    setBusy(true);
    try {
      const sub = await (await currentRegistration())?.pushManager.getSubscription();
      if (sub) {
        await unsubscribe({ endpoint: sub.endpoint })
          .unwrap()
          .catch(() => undefined);
        await sub.unsubscribe();
      }
      setStatus('off');
      toast(t('notifications.push.disabledNow'), 'success');
    } catch (err) {
      toast(errorMessage(err, t('notifications.push.failed')), 'error');
    } finally {
      setBusy(false);
    }
  };

  let body: ReactNode;
  if (key.isLoading || status === 'checking') body = <LoadingSkeleton count={1} />;
  else if (key.isError) body = <ErrorState error={key.error} onRetry={() => void key.refetch()} />;
  else if (!key.data?.enabled) body = <Alert severity="info">{t('notifications.push.pending')}</Alert>;
  else if (status === 'unsupported') body = <Alert severity="info">{t('notifications.push.unsupported')}</Alert>;
  else if (status === 'no-worker') body = <Alert severity="info">{t('notifications.push.noWorker')}</Alert>;
  else if (status === 'denied') body = <Alert severity="warning">{t('notifications.push.denied')}</Alert>;
  else
    body = (
      <Stack spacing={1.5} alignItems="flex-start">
        {status === 'on' && <Alert severity="success">{t('notifications.push.enabled')}</Alert>}
        {status === 'on' ? (
          <Button variant="outlined" startIcon={<NotificationsOffOutlinedIcon />} onClick={() => void disable()} disabled={busy}>
            {t('notifications.push.disable')}
          </Button>
        ) : (
          <Button variant="contained" startIcon={<NotificationsActiveOutlinedIcon />} onClick={() => void enable()} disabled={busy}>
            {t('notifications.push.enable')}
          </Button>
        )}
      </Stack>
    );

  return (
    <Card>
      <CardContent sx={{ p: { xs: 2, sm: 3 } }}>
        <Typography variant="h4" component="h2">
          {t('notifications.push.title')}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {t('notifications.push.body')}
        </Typography>
        <Box>{body}</Box>
      </CardContent>
    </Card>
  );
}

export function NotificationSettingsPage() {
  const { t } = useTranslation('auth');
  return (
    <AccountPage title={t('notifications.title')} subtitle={t('notifications.subtitle')}>
      <Stack spacing={2}>
        <PushCard />
        <PreferencesCard />
      </Stack>
    </AccountPage>
  );
}
