import { useEffect, useMemo, useState } from 'react';
import { MapContainer, Marker, TileLayer, useMap, useMapEvents } from 'react-leaflet';
import L from 'leaflet';
import { Alert, Box, Button, CircularProgress } from '@mui/material';
import MyLocationOutlinedIcon from '@mui/icons-material/MyLocationOutlined';
import { useTranslation } from 'react-i18next';

export interface LatLngValue {
  lat: number;
  lng: number;
}

/** Gadag-Betageri centre – the default view when nothing is chosen yet. */
export const GADAG_CENTER: LatLngValue = { lat: 15.431, lng: 75.635 };

export const OSM_TILES = {
  url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
};

/** CSS-only map pin (no image assets, so it works with any bundler). */
export function pinIcon(color = '#1F5D3A', label = '') {
  return L.divIcon({
    className: 'santhe-pin',
    html: `<div style="position:relative;width:30px;height:40px;transform:translate(-15px,-40px)">
      <div style="width:30px;height:30px;border-radius:50% 50% 50% 0;background:${color};transform:rotate(-45deg);box-shadow:0 2px 6px rgba(0,0,0,.3);border:2px solid #fff"></div>
      <div style="position:absolute;top:7px;left:0;width:30px;text-align:center;color:#fff;font:700 12px Inter,sans-serif">${label}</div>
    </div>`,
    iconSize: [0, 0],
  });
}

export interface MapPickerProps {
  /** Selected point, or null when nothing is chosen yet. */
  value: LatLngValue | null;
  /** Called when the user taps the map, drags the pin or uses "Use my location". */
  onChange: (value: LatLngValue) => void;
  /** View centre when `value` is null. Default: Gadag-Betageri. */
  fallbackCenter?: LatLngValue;
  /** Map height in px. Default 260. */
  height?: number;
  /** Hide the "Use my location" button. */
  hideLocate?: boolean;
}

function ClickToSet({ onChange }: { onChange: (v: LatLngValue) => void }) {
  useMapEvents({ click: (e) => onChange({ lat: e.latlng.lat, lng: e.latlng.lng }) });
  return null;
}

function FollowValue({ value }: { value: LatLngValue | null }) {
  const map = useMap();
  useEffect(() => {
    if (value) map.setView([value.lat, value.lng], Math.max(map.getZoom(), 16), { animate: true });
  }, [map, value?.lat, value?.lng]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/**
 * Leaflet + OpenStreetMap location picker: tap to drop the pin, drag to adjust,
 * or use the device location. Coordinates are rounded to ~1 m (6 decimals).
 */
export function MapPicker({ value, onChange, fallbackCenter = GADAG_CENTER, height = 260, hideLocate }: MapPickerProps) {
  const { t } = useTranslation('customer');
  const [locating, setLocating] = useState(false);
  const [geoError, setGeoError] = useState<string | null>(null);
  const icon = useMemo(() => pinIcon(), []);
  const round = (v: LatLngValue) => ({ lat: Math.round(v.lat * 1e6) / 1e6, lng: Math.round(v.lng * 1e6) / 1e6 });
  const set = (v: LatLngValue) => onChange(round(v));
  const center = value ?? fallbackCenter;

  const locate = () => {
    if (!('geolocation' in navigator)) {
      setGeoError(t('location.gpsUnavailable'));
      return;
    }
    setLocating(true);
    setGeoError(null);
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        setLocating(false);
        set({ lat: pos.coords.latitude, lng: pos.coords.longitude });
      },
      (err) => {
        setLocating(false);
        setGeoError(err.code === err.PERMISSION_DENIED ? t('location.gpsDenied') : t('location.gpsUnavailable'));
      },
      { enableHighAccuracy: true, timeout: 12_000, maximumAge: 30_000 },
    );
  };

  return (
    <Box className="flex flex-col gap-2">
      <Box sx={{ height, borderRadius: 1, overflow: 'hidden', border: 1, borderColor: 'divider', position: 'relative', zIndex: 0 }}>
        <MapContainer center={[center.lat, center.lng]} zoom={value ? 16 : 13} style={{ height: '100%', width: '100%' }} scrollWheelZoom={false}>
          <TileLayer url={OSM_TILES.url} attribution={OSM_TILES.attribution} />
          <ClickToSet onChange={set} />
          <FollowValue value={value} />
          {value && (
            <Marker
              position={[value.lat, value.lng]}
              icon={icon}
              draggable
              eventHandlers={{
                dragend: (e) => {
                  const ll = (e.target as L.Marker).getLatLng();
                  set({ lat: ll.lat, lng: ll.lng });
                },
              }}
            />
          )}
        </MapContainer>
      </Box>
      {!hideLocate && (
        <Button
          variant="outlined"
          size="small"
          onClick={locate}
          disabled={locating}
          startIcon={locating ? <CircularProgress size={16} /> : <MyLocationOutlinedIcon />}
          sx={{ alignSelf: 'flex-start' }}
        >
          {locating ? t('location.locating') : t('addresses.form.useMyLocation')}
        </Button>
      )}
      {geoError && <Alert severity="warning">{geoError}</Alert>}
    </Box>
  );
}
