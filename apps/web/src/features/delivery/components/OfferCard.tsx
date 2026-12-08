import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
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
  LinearProgress,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import { useTranslation } from 'react-i18next';
import { formatINR, haversineKm, type AssignmentDTO, type LatLng } from '@santhe/shared';
import { useToast } from '@/shared/components/Toast';
import { useRespondToOfferMutation } from '../api';
import { useDeliveryError, useNow } from '../hooks';
import { OFFER_WINDOW_SECONDS, offerSecondsLeft, vibrate } from '../utils';

const REJECT_REASONS = ['tooFar', 'vehicleIssue', 'busy', 'unsafeArea'] as const;

/** Incoming delivery offer with a 60-second countdown. */
export function OfferCard({ offer, riderPosition }: { offer: AssignmentDTO; riderPosition: LatLng | null }) {
  const { t } = useTranslation('delivery');
  const navigate = useNavigate();
  const toast = useToast();
  const describeError = useDeliveryError();
  const now = useNow(1000);
  const [respond, { isLoading }] = useRespondToOfferMutation();
  const [rejectOpen, setRejectOpen] = useState(false);
  const [reasonKey, setReasonKey] = useState<(typeof REJECT_REASONS)[number] | 'other'>('tooFar');
  const [otherReason, setOtherReason] = useState('');
  const [error, setError] = useState<string | null>(null);

  const left = offerSecondsLeft(offer.offeredAt, now);
  const expired = left === 0;
  const src = offer.order.source;
  const toPickupKm = riderPosition ? haversineKm(riderPosition, src) : null;

  const accept = async () => {
    setError(null);
    try {
      await respond({ id: offer.id, accept: true }).unwrap();
      vibrate(40);
      navigate(`/delivery/tasks/${offer.id}`);
    } catch (e) {
      setError(describeError(e));
    }
  };

  const reject = async () => {
    const reason = reasonKey === 'other' ? otherReason.trim() : t(`offer.reasons.${reasonKey}`);
    try {
      await respond({ id: offer.id, accept: false, reason: reason || undefined }).unwrap();
      setRejectOpen(false);
      toast(t('offer.rejected'), 'info');
    } catch (e) {
      setRejectOpen(false);
      setError(describeError(e));
    }
  };

  return (
    <Card sx={{ borderColor: 'secondary.main', borderWidth: 2 }} aria-live="assertive">
      <LinearProgress
        variant="determinate"
        value={(left / OFFER_WINDOW_SECONDS) * 100}
        color={left <= 15 ? 'secondary' : 'primary'}
        aria-label={t('offer.timeLeft', { count: left })}
        sx={{ height: 6 }}
      />
      <CardContent>
        <Box className="flex items-center justify-between gap-2">
          <Typography variant="body2" color="secondary.main" fontWeight={700}>
            {t('offer.title')}
          </Typography>
          <Chip
            size="small"
            color={expired ? 'default' : left <= 15 ? 'secondary' : 'primary'}
            label={expired ? t('offer.expired') : t('offer.secondsLeft', { count: left })}
          />
        </Box>
        <Box className="mt-1 flex items-start gap-2">
          <StorefrontOutlinedIcon color="action" sx={{ mt: 0.25 }} />
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h4">{src.name}</Typography>
            <Typography variant="body2" color="text.secondary">
              {src.addressLine}
            </Typography>
          </Box>
        </Box>
        <Box className="mt-3 grid grid-cols-3 gap-2">
          <Stat label={t('offer.earning')} value={formatINR(offer.earningPaise)} accent />
          <Stat label={t('offer.tripDistance')} value={t('common.km', { value: offer.order.distanceKm.toFixed(1) })} />
          <Stat label={t('offer.toPickup')} value={toPickupKm != null ? t('common.km', { value: toPickupKm.toFixed(1) }) : '–'} />
        </Box>
        <Typography variant="body2" color="text.secondary" sx={{ mt: 1.5 }}>
          {t('offer.summary', { count: offer.order.itemCount, area: offer.order.address.city })} ·{' '}
          {offer.order.paymentType === 'COD' ? t('payment.cod') : t('payment.upi')}
        </Typography>
        {error && (
          <Alert severity="error" sx={{ mt: 1.5 }}>
            {error}
          </Alert>
        )}
        <Stack direction="row" spacing={1.5} sx={{ mt: 2 }}>
          <Button variant="outlined" color="inherit" size="large" disabled={isLoading || expired} onClick={() => setRejectOpen(true)} sx={{ flex: 1 }}>
            {t('offer.reject')}
          </Button>
          <Button variant="contained" size="large" disabled={isLoading || expired} onClick={() => void accept()} sx={{ flex: 2 }}>
            {isLoading ? t('common.wait') : t('offer.accept')}
          </Button>
        </Stack>
      </CardContent>

      <Dialog open={rejectOpen} onClose={() => setRejectOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>{t('offer.rejectTitle')}</DialogTitle>
        <DialogContent>
          <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1} role="radiogroup" aria-label={t('offer.rejectTitle')}>
            {[...REJECT_REASONS, 'other' as const].map((r) => (
              <Chip
                key={r}
                role="radio"
                aria-checked={reasonKey === r}
                label={t(`offer.reasons.${r}`)}
                color={reasonKey === r ? 'primary' : 'default'}
                variant={reasonKey === r ? 'filled' : 'outlined'}
                onClick={() => setReasonKey(r)}
              />
            ))}
          </Stack>
          {reasonKey === 'other' && (
            <TextField
              sx={{ mt: 2 }}
              label={t('offer.reasonLabel')}
              value={otherReason}
              onChange={(e) => setOtherReason(e.target.value.slice(0, 200))}
              autoFocus
            />
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setRejectOpen(false)}>{t('common.back')}</Button>
          <Button
            variant="contained"
            color="error"
            disabled={isLoading || (reasonKey === 'other' && otherReason.trim().length < 3)}
            onClick={() => void reject()}
          >
            {t('offer.confirmReject')}
          </Button>
        </DialogActions>
      </Dialog>
    </Card>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: boolean }) {
  return (
    <Box sx={{ bgcolor: 'background.default', borderRadius: 1, p: 1.25, textAlign: 'center' }}>
      <Typography variant="caption" color="text.secondary" component="div" noWrap>
        {label}
      </Typography>
      <Typography fontWeight={700} sx={{ color: accent ? 'primary.main' : 'text.primary', fontSize: 17 }} noWrap>
        {value}
      </Typography>
    </Box>
  );
}
