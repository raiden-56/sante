import { useCallback, useEffect, useState, type ReactNode } from 'react';
import {
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  InputAdornment,
  Link,
  MenuItem,
  TextField,
  Typography,
} from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import { useTranslation } from 'react-i18next';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { useToast } from '@/shared/components/Toast';
import { errorMessage } from '@/shared/api/baseApi';
import type { ApprovalStatus } from '@santhe/shared';
import { isPdf, pctToBps } from './opsUtils';

/** Debounced search box (writes to the caller after 350 ms of no typing). */
export function SearchBox({ value, onChange, placeholder }: { value: string | undefined; onChange: (v: string) => void; placeholder?: string }) {
  const { t } = useTranslation('admin');
  const [text, setText] = useState(value ?? '');
  useEffect(() => setText(value ?? ''), [value]);
  useEffect(() => {
    if (text === (value ?? '')) return;
    const h = setTimeout(() => onChange(text.trim()), 350);
    return () => clearTimeout(h);
  }, [text, value, onChange]);
  return (
    <TextField
      size="small"
      value={text}
      onChange={(e) => setText(e.target.value)}
      placeholder={placeholder ?? t('common.search')}
      aria-label={placeholder ?? t('common.search')}
      sx={{ width: { xs: '100%', sm: 260 } }}
      slotProps={{ input: { startAdornment: <InputAdornment position="start"><SearchIcon fontSize="small" /></InputAdornment> } }}
    />
  );
}

/** Select used in list toolbars. An empty value means "All". */
export function SelectFilter({
  label,
  value,
  options,
  onChange,
  allLabel,
  width = 180,
}: {
  label: string;
  value: string | undefined;
  options: Array<{ value: string; label: string }>;
  onChange: (v: string) => void;
  allLabel?: string;
  width?: number;
}) {
  const { t } = useTranslation('admin');
  return (
    <TextField select size="small" label={label} value={value ?? ''} onChange={(e) => onChange(e.target.value)} sx={{ width: { xs: '100%', sm: width } }}>
      <MenuItem value="">{allLabel ?? t('common.all')}</MenuItem>
      {options.map((o) => (
        <MenuItem key={o.value} value={o.value}>
          {o.label}
        </MenuItem>
      ))}
    </TextField>
  );
}

export function InfoRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <Box className="flex items-start justify-between gap-3 py-1" sx={{ borderBottom: 1, borderColor: 'divider', '&:last-child': { borderBottom: 0 } }}>
      <Typography variant="body2" color="text.secondary" sx={{ minWidth: 120 }}>
        {label}
      </Typography>
      <Box sx={{ textAlign: 'right', fontSize: 14, wordBreak: 'break-word' }}>{children ?? '–'}</Box>
    </Box>
  );
}

export function SectionCard({ title, actions, children }: { title: ReactNode; actions?: ReactNode; children: ReactNode }) {
  return (
    <Card>
      <CardContent>
        <Box className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <Typography variant="h5" component="h2">
            {title}
          </Typography>
          {actions}
        </Box>
        {children}
      </CardContent>
    </Card>
  );
}

/** Thumbnails for photos / documents / QR images; PDFs show an icon. Opens in a new tab. */
export function MediaGrid({ items, size = 96 }: { items: Array<{ url: string; label?: string }>; size?: number }) {
  const { t } = useTranslation('admin');
  if (!items.length) return <Typography variant="body2" color="text.secondary">{t('ops.noFiles')}</Typography>;
  return (
    <Box className="flex flex-wrap gap-2">
      {items.map((it) => (
        <Link key={it.url} href={it.url} target="_blank" rel="noopener noreferrer" underline="none" aria-label={it.label ?? t('ops.openFile')}>
          <Box sx={{ width: size, borderRadius: 1, overflow: 'hidden', border: 1, borderColor: 'divider', bgcolor: 'background.default' }}>
            {isPdf(it.url) ? (
              <Box className="flex flex-col items-center justify-center gap-1" sx={{ height: size }}>
                <DescriptionOutlinedIcon color="action" />
                <Typography variant="caption">PDF</Typography>
              </Box>
            ) : (
              <Box component="img" src={it.url} alt={it.label ?? ''} loading="lazy" sx={{ width: size, height: size, objectFit: 'cover', display: 'block' }} />
            )}
            {it.label && (
              <Typography variant="caption" component="div" noWrap sx={{ px: 0.5, color: 'text.secondary' }}>
                {it.label}
              </Typography>
            )}
          </Box>
        </Link>
      ))}
    </Box>
  );
}

/** Runs a mutation, toasts success or the API error message. Returns true on success. */
export function useRun() {
  const toast = useToast();
  return useCallback(
    async (fn: () => Promise<unknown>, success?: string): Promise<boolean> => {
      try {
        await fn();
        if (success) toast(success, 'success');
        return true;
      } catch (e) {
        toast(errorMessage(e), 'error');
        return false;
      }
    },
    [toast],
  );
}

/**
 * Approve / reject / suspend controls for shops and riders. Reject and suspend require a reason.
 * With `withCommission`, approving asks for an optional commission % override.
 */
export function DecisionActions({
  status,
  name,
  withCommission,
  onDecide,
  loading,
}: {
  status: ApprovalStatus;
  name: string;
  withCommission?: boolean;
  onDecide: (decision: 'APPROVED' | 'REJECTED' | 'SUSPENDED', reason?: string, commissionBps?: number) => Promise<boolean>;
  loading?: boolean;
}) {
  const { t } = useTranslation('admin');
  const [open, setOpen] = useState<null | 'APPROVED' | 'REJECTED' | 'SUSPENDED'>(null);
  const [pct, setPct] = useState('');
  const canApprove = ['DRAFT', 'PENDING', 'REJECTED', 'SUSPENDED'].includes(status);
  const canReject = ['DRAFT', 'PENDING'].includes(status);
  const canSuspend = status === 'APPROVED';
  const pctBps = pctToBps(pct);
  const pctInvalid = pct.trim() !== '' && (pctBps === null || pctBps < 0 || pctBps > 5000);

  const decide = async (d: 'APPROVED' | 'REJECTED' | 'SUSPENDED', reason?: string) => {
    const ok = await onDecide(d, reason, d === 'APPROVED' && withCommission && pctBps !== null ? pctBps : undefined);
    if (ok) {
      setOpen(null);
      setPct('');
    }
  };

  return (
    <Box className="flex flex-wrap gap-2">
      {canApprove && (
        <Button variant="contained" disabled={loading} onClick={() => (withCommission ? setOpen('APPROVED') : void decide('APPROVED'))}>
          {status === 'SUSPENDED' ? t('common.reactivate') : t('common.approve')}
        </Button>
      )}
      {canReject && (
        <Button variant="outlined" color="error" disabled={loading} onClick={() => setOpen('REJECTED')}>
          {t('common.reject')}
        </Button>
      )}
      {canSuspend && (
        <Button variant="outlined" color="error" disabled={loading} onClick={() => setOpen('SUSPENDED')}>
          {t('common.suspend')}
        </Button>
      )}

      <Dialog open={open === 'APPROVED'} onClose={loading ? undefined : () => setOpen(null)} fullWidth maxWidth="xs">
        <DialogTitle>{t('ops.approveTitle', { name })}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {t('ops.approveBody')}
          </Typography>
          <TextField
            label={t('ops.commissionPct')}
            value={pct}
            onChange={(e) => setPct(e.target.value)}
            inputMode="decimal"
            error={pctInvalid}
            helperText={pctInvalid ? t('ops.commissionInvalid') : t('ops.commissionHint')}
            slotProps={{ input: { endAdornment: <InputAdornment position="end">%</InputAdornment> } }}
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setOpen(null)} disabled={loading}>
            {t('common.cancel')}
          </Button>
          <Button variant="contained" disabled={loading || pctInvalid} onClick={() => void decide('APPROVED')}>
            {t('common.approve')}
          </Button>
        </DialogActions>
      </Dialog>

      <ConfirmationDialog
        open={open === 'REJECTED' || open === 'SUSPENDED'}
        title={open === 'SUSPENDED' ? t('ops.suspendTitle', { name }) : t('ops.rejectTitle', { name })}
        body={open === 'SUSPENDED' ? t('ops.suspendBody') : t('ops.rejectBody')}
        confirmLabel={open === 'SUSPENDED' ? t('common.suspend') : t('common.reject')}
        destructive
        requireReason={{ label: t('common.reason'), minLength: 5 }}
        loading={loading}
        onConfirm={(reason) => open && void decide(open, reason)}
        onClose={() => setOpen(null)}
      />
    </Box>
  );
}

/** Active / inactive pill. */
export function ActiveChip({ active }: { active: boolean }) {
  const { t } = useTranslation('admin');
  return <Chip size="small" variant="outlined" color={active ? 'success' : 'default'} label={active ? t('common.active') : t('common.inactive')} />;
}
