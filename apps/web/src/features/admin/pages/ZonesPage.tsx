import { useState } from 'react';
import { Circle, CircleMarker, MapContainer, TileLayer, Tooltip as MapTooltip, useMapEvents } from 'react-leaflet';
import 'leaflet/dist/leaflet.css';
import { Alert, Box, Button, Card, Chip, IconButton, Stack, Switch, Tab, Tabs, Typography } from '@mui/material';
import { useTheme } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import EditOutlinedIcon from '@mui/icons-material/EditOutlined';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { useTranslation } from 'react-i18next';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { PageHeader } from '@/shared/components/Feedback';
import {
  useOpsDeleteLocationMutation,
  useOpsDeleteZoneMutation,
  useOpsLocationActiveMutation,
  useOpsLocationsQuery,
  useOpsZoneActiveMutation,
  useOpsZonesQuery,
  type LocationRow,
  type ZoneRow,
} from '../api/opsApi';
import { formatINR } from '../utils/format';
import { useRun } from '../components/ops/ui';
import { LocationDialog, ZoneDialog } from '../components/ops/ZoneForms';

const GADAG: [number, number] = [15.431, 75.635];
const NO_LOCATIONS: LocationRow[] = [];

type Point = { lat: number; lng: number };

function PickPoint({ onPick }: { onPick: (p: Point) => void }) {
  useMapEvents({ click: (e) => onPick({ lat: Number(e.latlng.lat.toFixed(5)), lng: Number(e.latlng.lng.toFixed(5)) }) });
  return null;
}

type Pending =
  | { kind: 'location-active'; row: LocationRow; next: boolean }
  | { kind: 'zone-active'; row: ZoneRow; next: boolean }
  | { kind: 'location-delete'; row: LocationRow }
  | { kind: 'zone-delete'; row: ZoneRow };

/** Towns (with PIN codes) and circular delivery zones, on a map of Gadag district. */
export default function ZonesPage() {
  const { t } = useTranslation('admin');
  const theme = useTheme();
  const locations = useOpsLocationsQuery();
  const zones = useOpsZonesQuery();
  const [locActive, la] = useOpsLocationActiveMutation();
  const [zoneActive, za] = useOpsZoneActiveMutation();
  const [delLoc, dl] = useOpsDeleteLocationMutation();
  const [delZone, dz] = useOpsDeleteZoneMutation();
  const run = useRun();
  const [tab, setTab] = useState<'zones' | 'locations'>('zones');
  const [picked, setPicked] = useState<Point | null>(null);
  const [editLoc, setEditLoc] = useState<LocationRow | null | 'new'>(null);
  const [editZone, setEditZone] = useState<ZoneRow | null | 'new'>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const locs = locations.data ?? NO_LOCATIONS;

  const confirmPending = (reason?: string) => {
    if (!pending) return;
    const done = (ok: boolean) => ok && setPending(null);
    switch (pending.kind) {
      case 'location-active':
        void run(() => locActive({ id: pending.row.id, isActive: pending.next, reason }).unwrap(), t('common.saved')).then(done);
        break;
      case 'zone-active':
        void run(() => zoneActive({ id: pending.row.id, isActive: pending.next, reason }).unwrap(), t('common.saved')).then(done);
        break;
      case 'location-delete':
        void run(() => delLoc({ id: pending.row.id, reason: reason! }).unwrap(), t('zones.deleted')).then(done);
        break;
      case 'zone-delete':
        void run(() => delZone({ id: pending.row.id, reason: reason! }).unwrap(), t('zones.deleted')).then(done);
        break;
    }
  };

  /** Activating needs no reason; pausing or deleting does. */
  const toggle = (p: Pending) => {
    if ((p.kind === 'location-active' || p.kind === 'zone-active') && p.next) {
      if (p.kind === 'location-active') void run(() => locActive({ id: p.row.id, isActive: true }).unwrap(), t('common.saved'));
      else void run(() => zoneActive({ id: p.row.id, isActive: true }).unwrap(), t('common.saved'));
      return;
    }
    setPending(p);
  };

  const zoneCols: Column<ZoneRow>[] = [
    {
      key: 'name',
      header: t('zones.zoneName'),
      render: (z) => (
        <Box>
          <strong>{z.name}</strong>
          <Typography variant="caption" display="block" color="text.secondary">
            {z.locationName} · {z.radiusKm} km
          </Typography>
        </Box>
      ),
    },
    {
      key: 'fees',
      header: t('zones.fees'),
      render: (z) => (
        <Typography variant="body2" component="span">
          {formatINR(z.baseDeliveryFeePaise)} + {formatINR(z.perKmFeePaise)}/km · {t('zones.freeAboveShort', { amount: formatINR(z.freeDeliveryAbovePaise) })}
        </Typography>
      ),
      hideOnMobile: true,
    },
    { key: 'min', header: t('zones.minOrder'), render: (z) => formatINR(z.minOrderPaise), hideOnMobile: true },
    { key: 'sources', header: t('zones.sources'), render: (z) => t('zones.sourcesValue', { w: z.warehouses, s: z.shops, r: z.riders }), hideOnMobile: true },
    { key: 'active', header: t('zones.activeOrders'), render: (z) => z.activeOrders, align: 'right' },
    {
      key: 'status',
      header: t('common.active'),
      render: (z) => (
        <Switch size="small" checked={z.isActive} onChange={(e) => toggle({ kind: 'zone-active', row: z, next: e.target.checked })} slotProps={{ input: { 'aria-label': t('zones.toggleZone', { name: z.name }) } }} />
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (z) => (
        <Box className="flex justify-end">
          <IconButton size="small" onClick={() => setEditZone(z)} aria-label={t('common.edit')}>
            <EditOutlinedIcon fontSize="small" />
          </IconButton>
          <IconButton size="small" color="error" onClick={() => setPending({ kind: 'zone-delete', row: z })} aria-label={t('common.delete')}>
            <DeleteOutlineIcon fontSize="small" />
          </IconButton>
        </Box>
      ),
    },
  ];

  const locCols: Column<LocationRow>[] = [
    {
      key: 'name',
      header: t('zones.townName'),
      render: (l) => (
        <Box>
          <strong>{l.name}</strong>
          <Typography variant="caption" display="block" color="text.secondary">
            {l.nameKn ?? ''} {l.district}
          </Typography>
        </Box>
      ),
    },
    {
      key: 'pins',
      header: t('zones.pincodes'),
      render: (l) => (
        <Box className="flex flex-wrap justify-end gap-0.5 sm:justify-start">
          {l.pincodes.length ? l.pincodes.map((p) => <Chip key={p} size="small" label={p} />) : '–'}
        </Box>
      ),
    },
    { key: 'zones', header: t('zones.zoneCount'), render: (l) => l.zoneCount, align: 'right' },
    {
      key: 'status',
      header: t('common.active'),
      render: (l) => (
        <Switch size="small" checked={l.isActive} onChange={(e) => toggle({ kind: 'location-active', row: l, next: e.target.checked })} slotProps={{ input: { 'aria-label': t('zones.toggleTown', { name: l.name }) } }} />
      ),
    },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (l) => (
        <Box className="flex justify-end">
          <IconButton size="small" onClick={() => setEditLoc(l)} aria-label={t('common.edit')}>
            <EditOutlinedIcon fontSize="small" />
          </IconButton>
          <IconButton size="small" color="error" onClick={() => setPending({ kind: 'location-delete', row: l })} aria-label={t('common.delete')}>
            <DeleteOutlineIcon fontSize="small" />
          </IconButton>
        </Box>
      ),
    },
  ];

  const pendingName = pending ? pending.row.name : '';
  const isDelete = pending?.kind === 'location-delete' || pending?.kind === 'zone-delete';
  const busy = la.isLoading || za.isLoading || dl.isLoading || dz.isLoading;

  return (
    <Box>
      <PageHeader
        title={t('nav.zones')}
        subtitle={t('zones.subtitle')}
        actions={
          <>
            <Button variant="outlined" startIcon={<AddIcon />} onClick={() => setEditLoc('new')}>
              {t('zones.addLocation')}
            </Button>
            <Button variant="contained" startIcon={<AddIcon />} onClick={() => setEditZone('new')} disabled={locs.length === 0}>
              {t('zones.addZone')}
            </Button>
          </>
        }
      />
      <Card sx={{ mb: 2, overflow: 'hidden' }}>
        <Box sx={{ height: { xs: 280, md: 380 } }} role="region" aria-label={t('zones.mapLabel')}>
          <MapContainer center={GADAG} zoom={9} style={{ height: '100%', width: '100%' }} scrollWheelZoom={false}>
            <TileLayer attribution='&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' url="https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png" />
            <PickPoint onPick={setPicked} />
            {(zones.data ?? []).map((z) => (
              <Circle
                key={z.id}
                center={[z.centerLat, z.centerLng]}
                radius={z.radiusKm * 1000}
                pathOptions={{
                  color: z.isActive ? theme.palette.primary.main : theme.palette.text.disabled,
                  fillColor: z.isActive ? theme.palette.primary.main : theme.palette.text.disabled,
                  fillOpacity: z.isActive ? 0.15 : 0.05,
                  dashArray: z.isActive ? undefined : '6 6',
                  weight: 2,
                }}
                eventHandlers={{ click: () => setEditZone(z) }}
              >
                <MapTooltip>
                  {z.locationName} · {z.name} ({z.radiusKm} km){z.isActive ? '' : ` · ${t('common.inactive')}`}
                </MapTooltip>
              </Circle>
            ))}
            {locs.map((l) => (
              <CircleMarker
                key={l.id}
                center={[l.centerLat, l.centerLng]}
               
                pathOptions={{ color: theme.palette.secondary.main, fillColor: theme.palette.secondary.main, fillOpacity: l.isActive ? 0.9 : 0.3 }}
              >
                <MapTooltip>{l.name}</MapTooltip>
              </CircleMarker>
            ))}
            {picked && <CircleMarker center={[picked.lat, picked.lng]} pathOptions={{ color: theme.palette.text.primary, fillOpacity: 0.6 }} />}
          </MapContainer>
        </Box>
        <Box className="flex flex-wrap items-center gap-2 px-3 py-2">
          <Typography variant="caption" color="text.secondary" sx={{ flex: 1, minWidth: 200 }}>
            {picked ? t('zones.picked', { lat: picked.lat, lng: picked.lng }) : t('zones.mapHint')}
          </Typography>
          {picked && (
            <>
              <Button size="small" onClick={() => setEditZone('new')} disabled={locs.length === 0}>
                {t('zones.zoneHere')}
              </Button>
              <Button size="small" onClick={() => setEditLoc('new')}>
                {t('zones.townHere')}
              </Button>
              <Button size="small" color="inherit" onClick={() => setPicked(null)}>
                {t('common.clear')}
              </Button>
            </>
          )}
        </Box>
      </Card>
      {locations.isSuccess && locs.length === 0 && (
        <Alert severity="info" sx={{ mb: 2 }}>
          {t('zones.noTownsYet')}
        </Alert>
      )}
      <Tabs value={tab} onChange={(_, v: 'zones' | 'locations') => setTab(v)} sx={{ mb: 2 }}>
        <Tab value="zones" label={`${t('zones.tabs.zones')} (${zones.data?.length ?? 0})`} />
        <Tab value="locations" label={`${t('zones.tabs.locations')} (${locs.length})`} />
      </Tabs>
      {tab === 'zones' ? (
        <DataTable columns={zoneCols} rows={zones.data} rowKey={(z) => z.id} loading={zones.isFetching} error={zones.error} onRetry={zones.refetch} emptyTitle={t('zones.noZones')} />
      ) : (
        <DataTable columns={locCols} rows={locations.data} rowKey={(l) => l.id} loading={locations.isFetching} error={locations.error} onRetry={locations.refetch} emptyTitle={t('zones.noTowns')} />
      )}

      <LocationDialog open={!!editLoc} onClose={() => setEditLoc(null)} initial={editLoc === 'new' ? null : editLoc} point={picked} />
      <ZoneDialog open={!!editZone} onClose={() => setEditZone(null)} initial={editZone === 'new' ? null : editZone} locations={locs} point={picked} />
      <ConfirmationDialog
        open={!!pending}
        title={isDelete ? t('zones.deleteTitle', { name: pendingName }) : t('zones.pauseTitle', { name: pendingName })}
        body={
          <Stack spacing={1}>
            <span>{isDelete ? t('zones.deleteBody') : t('zones.pauseBody')}</span>
            {pending?.kind === 'zone-delete' && pending.row.activeOrders > 0 && <Alert severity="warning">{t('zones.hasActiveOrders', { count: pending.row.activeOrders })}</Alert>}
          </Stack>
        }
        confirmLabel={isDelete ? t('common.delete') : t('zones.pause')}
        destructive
        requireReason={{ label: t('common.reason'), minLength: 5 }}
        loading={busy}
        onConfirm={confirmPending}
        onClose={() => setPending(null)}
      />
    </Box>
  );
}
