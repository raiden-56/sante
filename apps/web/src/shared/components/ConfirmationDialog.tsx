import { useState, type ReactNode } from 'react';
import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, TextField } from '@mui/material';

export interface ConfirmationDialogProps {
  open: boolean;
  title: string;
  body?: ReactNode;
  confirmLabel?: string;
  /** Destructive actions render a red button. */
  destructive?: boolean;
  /** When set, a reason textarea is shown and required (min length). */
  requireReason?: { label: string; minLength?: number };
  loading?: boolean;
  onConfirm: (reason?: string) => void;
  onClose: () => void;
}

/** Used for every destructive or irreversible action (reject, suspend, reverse payment, delete). */
export function ConfirmationDialog({
  open,
  title,
  body,
  confirmLabel = 'Confirm',
  destructive,
  requireReason,
  loading,
  onConfirm,
  onClose,
}: ConfirmationDialogProps) {
  const [reason, setReason] = useState('');
  const min = requireReason?.minLength ?? 5;
  const invalid = !!requireReason && reason.trim().length < min;

  return (
    <Dialog open={open} onClose={loading ? undefined : onClose} fullWidth maxWidth="xs" aria-labelledby="confirm-title">
      <DialogTitle id="confirm-title">{title}</DialogTitle>
      <DialogContent>
        {body && <DialogContentText component="div">{body}</DialogContentText>}
        {requireReason && (
          <TextField
            autoFocus
            multiline
            minRows={3}
            sx={{ mt: 2 }}
            label={requireReason.label}
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            helperText={invalid && reason.length > 0 ? `At least ${min} characters` : ' '}
            error={invalid && reason.length > 0}
          />
        )}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={loading}>
          Cancel
        </Button>
        <Button
          variant="contained"
          color={destructive ? 'error' : 'primary'}
          disabled={invalid || loading}
          onClick={() => {
            onConfirm(requireReason ? reason.trim() : undefined);
            setReason('');
          }}
        >
          {loading ? 'Please wait…' : confirmLabel}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
