import { useState } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import { Alert, Box, Button, ButtonBase, Card, CardActionArea, CardContent, CircularProgress, Stack, Typography } from '@mui/material';
import PowerSettingsNewRoundedIcon from '@mui/icons-material/PowerSettingsNewRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import LocationOffOutlinedIcon from '@mui/icons-material/LocationOffOutlined';
import { useTranslation } from 'react-i18next';
import { formatINR, type AssignmentDTO } from '@santhe/shared';
import { ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useAssignmentsQuery, useEarningsQuery, useRiderMeQuery, useSetAvailabilityMutation } from '../api';
import { useDeliveryError, useRiderLocation, type GeoState } from '../hooks';
import { OfferCard } from '../components/OfferCard';
import { vibrate } from '../utils';

export function HomePage() {
  const { t } = useTranslation('delivery');
  const me = useRiderMeQuery();
  const online = !!me.data?.isOnline;
  const earnings = useEarningsQuery(undefined, { pollingInterval: 60_000 });
  const active = useAssignmentsQuery('active', { pollingInterval: online ? 10_000 : 30_000 });
  const [setAvailability, toggle] = useSetAvailabilityMutation();
  const [toggleError, setToggleError] = useState<string | null>(null);
  const describeError = useDeliveryError();
  const geo = useRiderLocation(online);

  if (me.isLoading) return <LoadingSkeleton variant="list" count={3} />;
  if (me.error) return <ErrorState error={me.error} onRetry={() => void me.refetch()} />;

  const offers = (active.data ?? []).filter((a) => a.status === 'OFFERED');
  const current = (active.data ?? []).filter((a) => a.status === 'ACCEPTED' || a.status === 'PICKED_UP');

  const onToggle = async () => {
    setToggleError(null);
    try {
      await setAvailability(!online).unwrap();
      vibrate(25);
    } catch (e) {
      setToggleError(describeError(e));
    }
  };

  return (
    <Stack spacing={2}>
      {/* Today's earnings strip */}
      <Card component={RouterLink} to="/delivery/earnings" sx={{ textDecoration: 'none', color: 'inherit' }}>
        <CardContent className="flex items-center gap-3" sx={{ py: 1.5, '&:last-child': { pb: 1.5 } }}>
          <Box sx={{ flex: 1 }}>
            <Typography variant="caption" color="text.secondary">
              {t('home.todayEarnings')}
            </Typography>
            <Typography variant="h3" component="p" sx={{ fontFamily: 'Inter, sans-serif' }}>
              {earnings.data ? formatINR(earnings.data.todayPaise) : '–'}
            </Typography>
          </Box>
          <Box sx={{ textAlign: 'right' }}>
            <Typography variant="caption" color="text.secondary" component="div">
              {t('home.todayDeliveries', { count: earnings.data?.todayDeliveries ?? 0 })}
            </Typography>
            {earnings.data && earnings.data.cashInHandPaise > 0 && (
              <Typography variant="caption" color="warning.main" fontWeight={600} component="div">
                {t('home.cashInHand', { amount: formatINR(earnings.data.cashInHandPaise) })}
              </Typography>
            )}
          </Box>
          <ChevronRightRoundedIcon color="action" />
        </CardContent>
      </Card>

      {/* Big online / offline toggle */}
      <ButtonBase
        onClick={() => void onToggle()}
        disabled={toggle.isLoading}
        aria-pressed={online}
        aria-label={online ? t('home.goOffline') : t('home.goOnline')}
        sx={{
          borderRadius: 1,
          p: 2.5,
          gap: 2,
          justifyContent: 'flex-start',
          textAlign: 'left',
          bgcolor: online ? 'primary.main' : 'background.paper',
          color: online ? 'primary.contrastText' : 'text.primary',
          border: 1,
          borderColor: online ? 'primary.main' : 'divider',
          transition: 'background-color .2s',
          minHeight: 104,
        }}
      >
        <Box
          sx={{
            width: 64,
            height: 64,
            flexShrink: 0,
            borderRadius: '50%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            bgcolor: online ? 'rgba(255,255,255,0.18)' : 'action.hover',
          }}
        >
          {toggle.isLoading ? <CircularProgress size={28} color="inherit" /> : <PowerSettingsNewRoundedIcon sx={{ fontSize: 34 }} />}
        </Box>
        <Box>
          <Typography fontWeight={700} fontSize={20}>
            {online ? t('home.onlineTitle') : t('home.offlineTitle')}
          </Typography>
          <Typography variant="body2" sx={{ opacity: 0.85 }}>
            {online ? t('home.onlineHint') : t('home.offlineHint')}
          </Typography>
        </Box>
      </ButtonBase>
      {toggleError && <Alert severity="error" onClose={() => setToggleError(null)}>{toggleError}</Alert>}

      {online && <LocationNotice state={geo.state} onRetry={geo.retry} lastSentAt={geo.lastSentAt} />}

      {/* Tasks in progress */}
      {current.map((a) => (
        <CurrentTaskCard key={a.id} a={a} />
      ))}

      {/* Incoming offers */}
      {offers.map((o) => (
        <OfferCard key={o.id} offer={o} riderPosition={geo.position} />
      ))}

      {active.error && <ErrorState error={active.error} onRetry={() => void active.refetch()} />}

      {online && !active.isLoading && !active.error && offers.length === 0 && current.length === 0 && (
        <Box className="flex flex-col items-center gap-1 py-8 text-center" role="status">
          <CircularProgress size={28} thickness={3} sx={{ mb: 1 }} aria-hidden />
          <Typography variant="h5">{t('home.waitingTitle')}</Typography>
          <Typography variant="body2" color="text.secondary" sx={{ maxWidth: 300 }}>
            {t('home.waitingBody')}
          </Typography>
        </Box>
      )}
      {!online && current.length === 0 && (
        <Typography variant="body2" color="text.secondary" textAlign="center" sx={{ py: 2 }}>
          {t('home.offlineBody')}
        </Typography>
      )}
    </Stack>
  );
}

function CurrentTaskCard({ a }: { a: AssignmentDTO }) {
  const { t } = useTranslation('delivery');
  return (
    <Card sx={{ borderColor: 'primary.main', borderWidth: 2 }}>
      <CardActionArea component={RouterLink} to={`/delivery/tasks/${a.id}`}>
        <CardContent>
          <Box className="flex items-center justify-between gap-2">
            <Typography variant="body2" color="primary.main" fontWeight={700}>
              {t('home.currentTask')}
            </Typography>
            <StatusChip status={a.order.status} />
          </Box>
          <Typography variant="h4" sx={{ mt: 0.5 }}>
            {a.order.source.name}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {t('home.taskTo', { number: a.order.orderNumber, area: a.order.address.city })}
          </Typography>
          <Box className="mt-2 flex items-center justify-between">
            <Typography fontWeight={700}>{formatINR(a.earningPaise)}</Typography>
            <Button component="span" endIcon={<ChevronRightRoundedIcon />} size="small">
              {t('home.openTask')}
            </Button>
          </Box>
        </CardContent>
      </CardActionArea>
    </Card>
  );
}

function LocationNotice({ state, onRetry, lastSentAt }: { state: GeoState; onRetry: () => void; lastSentAt: number | null }) {
  const { t } = useTranslation('delivery');
  if (state === 'active') {
    return (
      <Typography variant="caption" color="text.secondary" sx={{ px: 0.5 }}>
        {lastSentAt ? t('location.sharing') : t('location.locating')}
      </Typography>
    );
  }
  if (state === 'off') return null;
  if (state === 'requesting' || state === 'prompt') {
    return <Alert severity="info">{t('location.prompt')}</Alert>;
  }
  return (
    <Alert
      severity={state === 'denied' ? 'error' : 'warning'}
      icon={<LocationOffOutlinedIcon />}
      action={
        state !== 'unsupported' ? (
          <Button color="inherit" size="small" onClick={onRetry}>
            {t('common.retry')}
          </Button>
        ) : undefined
      }
    >
      {t(`location.${state}`)}
    </Alert>
  );
}
