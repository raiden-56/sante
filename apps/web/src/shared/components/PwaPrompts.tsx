import { useEffect, useState } from 'react';
import { Button, Snackbar, Alert } from '@mui/material';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { useTranslation } from 'react-i18next';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

/** Shows "new version available" and the install prompt (when the browser offers one). */
export function PwaPrompts() {
  const { t } = useTranslation();
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(_url, reg) {
      // Check for updates every hour while the app stays open.
      if (reg) setInterval(() => void reg.update(), 60 * 60 * 1000);
    },
  });
  const [installEvent, setInstallEvent] = useState<BeforeInstallPromptEvent | null>(null);
  const [installDismissed, setInstallDismissed] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallEvent(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', onPrompt);
    return () => window.removeEventListener('beforeinstallprompt', onPrompt);
  }, []);

  return (
    <>
      <Snackbar open={needRefresh} anchorOrigin={{ vertical: 'top', horizontal: 'center' }}>
        <Alert
          severity="info"
          variant="filled"
          action={
            <>
              <Button color="inherit" size="small" onClick={() => void updateServiceWorker(true)}>
                {t('update.reload')}
              </Button>
              <Button color="inherit" size="small" onClick={() => setNeedRefresh(false)}>
                {t('actions.close')}
              </Button>
            </>
          }
        >
          {t('update.available')}
        </Alert>
      </Snackbar>
      <Snackbar open={!!installEvent && !installDismissed} anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }} sx={{ bottom: { xs: 84, sm: 24 } }}>
        <Alert
          severity="success"
          icon={false}
          action={
            <>
              <Button
                color="inherit"
                size="small"
                onClick={async () => {
                  await installEvent?.prompt();
                  setInstallEvent(null);
                }}
              >
                {t('install.cta')}
              </Button>
              <Button color="inherit" size="small" onClick={() => setInstallDismissed(true)}>
                {t('actions.close')}
              </Button>
            </>
          }
        >
          <strong>{t('install.title')}</strong> — {t('install.body')}
        </Alert>
      </Snackbar>
    </>
  );
}
