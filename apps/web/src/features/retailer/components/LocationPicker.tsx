import { useEffect, useState } from 'react';
import { CircleMarker, MapContainer, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { Alert, Box, Button, CircularProgress, Typography } from '@mui/material';
import MyLocationIcon from '@mui/icons-material/MyLocation';
import { useTheme } from '@mui/material/styles';
import { useTranslation } from 'react-i18next';

export const GADAG_CENTRE = { lat: 15.431, lng: 75.635 };

function ClickToPin({ onPick }: { onPick: (p: { lat: number; lng: number }) => void }) {
  useMapEvents({ click: (e) => onPick({ lat: Number(e.latlng.lat.toFixed(6)), lng: Number(e.latlng.lng.toFixed(6)) }) });
  return null;
}

function Recenter({ point }: { point: { lat: number; lng: number } | null }) {
  const map = useMap();
  useEffect(() => {
    if (point) map.setView([point.lat, point.lng], Math.max(map.getZoom(), 16));
  }, [point, map]);
  return null;
}

/**
 * Map pin for the shop location. Tap the map to place the pin, or use the device location.
 * A CircleMarker avoids Leaflet's default marker images, which break under bundlers.
 */
export function LocationPicker({
  value,
  onChange,
  error,
}: {
  value: { lat?: number; lng?: number };
  onChange: (p: { lat: number; lng: number }) => void;
  error?: string;
}) {
  const { t } = useTranslation('retailer');
  const theme = useTheme();
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const [recenter, setRecenter] = useState<{ lat: number; lng: number } | null>(null);
  const point = typeof value.lat === 'number' && typeof value.lng === 'number' ? { lat: value.lat, lng: value.lng } : null;

  const useMine = () => {
    if (!('geolocation' in navigator)) {
      setGeoError(t('register.location.unsupported'));
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const p = { lat: Number(pos.coords.latitude.toFixed(6)), lng: Number(pos.coords.longitude.toFixed(6)) };
        onChange(p);
        setRecenter(p);
        setLocating(false);
      },
      () => {
        setGeoError(t('register.location.denied'));
        setLocating(false);
      },
      { enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
    );
  };

  return (
    <Box>
      <Box className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <Typography variant="body2" color="text.secondary">
          {t('register.location.help')}
        </Typography>
        <Button variant="outlined" size="small" onClick={useMine} disabled={locating} startIcon={locating ? <CircularProgress size={16} /> : <MyLocationIcon />}>
          {locating ? t('register.location.locating') : t('register.location.useMine')}
        </Button>
      </Box>
      <Box sx={{ height: { xs: 260, sm: 340 }, borderRadius: 1, overflow: 'hidden', border: 1, borderColor: error ? 'error.main' : 'divider' }}>
        <MapContainer center={point ? [point.lat, point.lng] : [GADAG_CENTRE.lat, GADAG_CENTRE.lng]} zoom={point ? 16 : 13} style={{ height: '100%', width: '100%' }} scrollWheelZoom={false}>
          <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
          <ClickToPin onPick={onChange} />
          <Recenter point={recenter} />
          {point && (
            <CircleMarker
              center={[point.lat, point.lng]}
             
              pathOptions={{ color: theme.palette.primary.main, fillColor: theme.palette.secondary.main, fillOpacity: 0.9, weight: 3 }}
            />
          )}
        </MapContainer>
      </Box>
      <Typography variant="caption" color={error ? 'error' : 'text.secondary'} component="p" sx={{ mt: 0.5 }}>
        {error ?? (point ? t('register.location.pinned', { lat: point.lat.toFixed(5), lng: point.lng.toFixed(5) }) : t('register.location.pinRequired'))}
      </Typography>
      {geoError && (
        <Alert severity="warning" sx={{ mt: 1 }}>
          {geoError}
        </Alert>
      )}
    </Box>
  );
}
