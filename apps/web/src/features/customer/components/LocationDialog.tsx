import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Stack,
  TextField,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import CloseIcon from '@mui/icons-material/Close';
import MyLocationOutlinedIcon from '@mui/icons-material/MyLocationOutlined';
import HomeOutlinedIcon from '@mui/icons-material/HomeOutlined';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import { useTranslation } from 'react-i18next';
import { setDeliveryPoint, useAppDispatch, useAppSelector, type DeliveryPoint } from '@/app/store';
import { useAddressesQuery, useLazyPincodeLookupQuery, useLazyServiceabilityQuery, useServedLocationsQuery, type Serviceability } from '@/shared/api/addressApi';
import { localName } from '@/shared/components/ProductCard';

interface LocationDialogContextValue {
  openLocation: () => void;
}

const LocationDialogContext = createContext<LocationDialogContextValue>({ openLocation: () => undefined });

/** Open the delivery-location chooser from anywhere inside the customer layout. */
export const useLocationDialog = () => useContext(LocationDialogContext);

const DISMISSED_KEY = 'santhe:location-prompt-dismissed';

/** Provides `useLocationDialog()` and asks for a location on the first visit. */
export function LocationProvider({ children }: { children: ReactNode }) {
  const point = useAppSelector((s) => s.ui.deliveryPoint);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    let dismissed = false;
    try {
      dismissed = sessionStorage.getItem(DISMISSED_KEY) === '1';
    } catch {
      /* storage unavailable */
    }
    if (!point && !dismissed) setOpen(true);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const value = useMemo(() => ({ openLocation: () => setOpen(true) }), []);
  const close = useCallback(() => {
    setOpen(false);
    try {
      sessionStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      /* ignore */
    }
  }, []);

  return (
    <LocationDialogContext.Provider value={value}>
      {children}
      <LocationDialog open={open} onClose={close} />
    </LocationDialogContext.Provider>
  );
}

/**
 * Choose where to deliver: GPS, a saved address, a served town or a PIN code.
 * The choice is checked against the delivery zones; unserviceable points keep the dialog open
 * with the list of towns SANTHE serves.
 */
export function LocationDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t, i18n } = useTranslation('customer');
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const dispatch = useAppDispatch();
  const signedIn = useAppSelector((s) => !!s.auth.user);
  const current = useAppSelector((s) => s.ui.deliveryPoint);
  const towns = useServedLocationsQuery(undefined, { skip: !open });
  const addresses = useAddressesQuery(undefined, { skip: !open || !signedIn });
  const [checkServiceability] = useLazyServiceabilityQuery();
  const [lookupPin, pinState] = useLazyPincodeLookupQuery();
  const [pin, setPin] = useState('');
  const [gps, setGps] = useState<'idle' | 'locating' | 'denied' | 'unavailable'>('idle');
  const [checking, setChecking] = useState(false);
  const [result, setResult] = useState<Serviceability | null>(null);
  const [pinError, setPinError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setResult(null);
      setPinError(null);
      setGps('idle');
    }
  }, [open]);

  const choose = async (p: DeliveryPoint) => {
    setChecking(true);
    setResult(null);
    dispatch(setDeliveryPoint(p));
    try {
      const s = await checkServiceability({ lat: Math.round(p.lat * 1e4) / 1e4, lng: Math.round(p.lng * 1e4) / 1e4 }).unwrap();
      setResult(s);
      if (s.serviceable) onClose();
    } catch {
      onClose();
    } finally {
      setChecking(false);
    }
  };

  const useGps = () => {
    if (!('geolocation' in navigator)) return setGps('unavailable');
    setGps('locating');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setGps('idle');
        void choose({ addressId: null, label: t('location.currentLocation'), lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      (err) => setGps(err.code === err.PERMISSION_DENIED ? 'denied' : 'unavailable'),
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 60_000 },
    );
  };

  const findPin = async () => {
    setPinError(null);
    let res;
    try {
      res = await lookupPin(pin).unwrap();
    } catch (err) {
      // Only a 404 means "not a served PIN"; anything else is a server or network problem.
      const status = (err as { status?: unknown } | undefined)?.status;
      return setPinError(t(status === 404 ? 'location.pincodeNotFound' : 'location.pincodeUnavailable'));
    }
    void choose({ addressId: null, label: `${localName(res.location.name, res.location.nameKn, i18n.language)} ${pin}`, lat: res.centerLat, lng: res.centerLng });
  };

  return (
    <Dialog open={open} onClose={onClose} fullScreen={fullScreen} fullWidth maxWidth="xs" aria-labelledby="location-title">
      <DialogTitle id="location-title" className="flex items-start justify-between gap-2">
        <Box>
          <Typography variant="h3" component="span" sx={{ display: 'block' }}>
            {t('location.title')}
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {t('location.subtitle')}
          </Typography>
        </Box>
        <IconButton onClick={onClose} aria-label={t('actions.close', { ns: 'common' })} edge="end">
          <CloseIcon />
        </IconButton>
      </DialogTitle>
      <DialogContent className="flex flex-col gap-2.5">
        <Button
          variant="contained"
          size="large"
          startIcon={gps === 'locating' ? <CircularProgress size={18} color="inherit" /> : <MyLocationOutlinedIcon />}
          onClick={useGps}
          disabled={gps === 'locating' || checking}
        >
          {gps === 'locating' ? t('location.locating') : t('location.useGps')}
        </Button>
        {(gps === 'denied' || gps === 'unavailable') && <Alert severity="warning">{gps === 'denied' ? t('location.gpsDenied') : t('location.gpsUnavailable')}</Alert>}

        {checking && (
          <Typography variant="body2" color="text.secondary" className="flex items-center gap-1">
            <CircularProgress size={14} /> {t('location.checking')}
          </Typography>
        )}
        {result && !result.serviceable && (
          <Alert severity="error">
            <Typography fontWeight={700}>{t('location.notServiceable')}</Typography>
            <Typography variant="body2">{result.message}</Typography>
          </Alert>
        )}

        {signedIn && !!addresses.data?.length && (
          <>
            <Typography variant="body2" fontWeight={700} sx={{ mt: 1 }}>
              {t('location.savedAddresses')}
            </Typography>
            <List dense disablePadding>
              {addresses.data.map((a) => (
                <ListItemButton
                  key={a.id}
                  selected={current?.addressId === a.id}
                  disabled={checking}
                  onClick={() => void choose({ addressId: a.id, label: `${a.label} · ${a.city}`, lat: a.lat, lng: a.lng })}
                  sx={{ borderRadius: 1 }}
                >
                  <ListItemIcon sx={{ minWidth: 36 }}>
                    <HomeOutlinedIcon />
                  </ListItemIcon>
                  <ListItemText primary={a.label} secondary={`${a.line1}, ${a.city}`} slotProps={{ secondary: { noWrap: true } }} />
                  {!a.serviceable && <Chip size="small" color="warning" variant="outlined" label={t('addresses.notServiceable')} />}
                </ListItemButton>
              ))}
            </List>
          </>
        )}

        <Divider sx={{ my: 0.5 }} />
        <Typography variant="body2" fontWeight={700}>
          {result && !result.serviceable ? t('location.servedTowns') : t('location.pickTown')}
        </Typography>
        <Box className="flex flex-wrap gap-1.5">
          {towns.isLoading && <CircularProgress size={18} />}
          {towns.data?.map((l) => (
            <Chip
              key={l.id}
              icon={<PlaceOutlinedIcon />}
              label={localName(l.name, l.nameKn, i18n.language)}
              onClick={() => void choose({ addressId: null, label: localName(l.name, l.nameKn, i18n.language), lat: l.centerLat, lng: l.centerLng })}
              disabled={checking}
              variant="outlined"
              clickable
            />
          ))}
        </Box>

        <Stack
          direction="row"
          spacing={1}
          component="form"
          onSubmit={(e) => {
            e.preventDefault();
            void findPin();
          }}
          sx={{ mt: 1 }}
        >
          <TextField
            size="small"
            label={t('location.pincodeLabel')}
            value={pin}
            onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
            error={!!pinError}
            helperText={pinError ?? undefined}
            slotProps={{ htmlInput: { inputMode: 'numeric', autoComplete: 'postal-code' } }}
          />
          <Button type="submit" variant="outlined" disabled={!/^5\d{5}$/.test(pin) || pinState.isFetching || checking} sx={{ minHeight: 40 }}>
            {t('location.find')}
          </Button>
        </Stack>
      </DialogContent>
    </Dialog>
  );
}
