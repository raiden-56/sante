import { createContext, useCallback, useContext, useState, type ReactNode } from 'react';
import { Alert, Snackbar, type AlertColor } from '@mui/material';

interface ToastMsg {
  id: number;
  message: string;
  severity: AlertColor;
}

const ToastContext = createContext<(message: string, severity?: AlertColor) => void>(() => undefined);

/** Lightweight toast queue. `const toast = useToast(); toast('Saved', 'success')` */
export function ToastProvider({ children }: { children: ReactNode }) {
  const [queue, setQueue] = useState<ToastMsg[]>([]);
  const push = useCallback((message: string, severity: AlertColor = 'info') => {
    setQueue((q) => [...q, { id: Date.now() + Math.random(), message, severity }]);
  }, []);
  const current = queue[0];
  const close = () => setQueue((q) => q.slice(1));
  return (
    <ToastContext.Provider value={push}>
      {children}
      <Snackbar
        key={current?.id}
        open={!!current}
        autoHideDuration={3500}
        onClose={(_, reason) => reason !== 'clickaway' && close()}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        sx={{ bottom: { xs: 84, sm: 24 } }}
      >
        {current ? (
          <Alert onClose={close} severity={current.severity} variant="filled" sx={{ width: '100%' }}>
            {current.message}
          </Alert>
        ) : undefined}
      </Snackbar>
    </ToastContext.Provider>
  );
}

export const useToast = () => useContext(ToastContext);
