import { useEffect, useMemo, useState } from 'react';
import { MapContainer, Marker, TileLayer, Tooltip, useMap } from 'react-leaflet';
import L from 'leaflet';
import { Box, Button, Card, CardContent, Rating, Stack, TextField, Typography } from '@mui/material';
import { useTranslation } from 'react-i18next';
import { OSM_TILES, pinIcon, type LatLngValue } from '@/shared/components/MapPicker';
import { ProductImage } from '@/shared/components/ProductImage';
import { localName } from '@/shared/components/ProductCard';
import { useToast } from '@/shared/components/Toast';
import { errorMessage } from '@/shared/api/baseApi';
import { useCreateReviewMutation, useReviewTargetsQuery } from '../api';

function FitBounds({ points }: { points: LatLngValue[] }) {
  const map = useMap();
  const key = points.map((p) => `${p.lat.toFixed(4)},${p.lng.toFixed(4)}`).join('|');
  useEffect(() => {
    if (points.length === 0) return;
    if (points.length === 1) map.setView([points[0]!.lat, points[0]!.lng], 15);
    else map.fitBounds(L.latLngBounds(points.map((p) => [p.lat, p.lng] as [number, number])), { padding: [36, 36], maxZoom: 16 });
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return null;
}

/** Live delivery map: store, home and (when known) the rider's latest position. */
export function DeliveryMap({ store, home, rider, labels }: { store: LatLngValue; home: LatLngValue; rider: LatLngValue | null; labels: { store: string; home: string; rider: string } }) {
  const icons = useMemo(() => ({ store: pinIcon('#C8641E', 'S'), home: pinIcon('#1F5D3A', 'H'), rider: pinIcon('#23262A', 'R') }), []);
  const points = [store, home, ...(rider ? [rider] : [])];
  return (
    <Box sx={{ height: 260, borderRadius: 1, overflow: 'hidden', border: 1, borderColor: 'divider', position: 'relative', zIndex: 0 }}>
      <MapContainer center={[home.lat, home.lng]} zoom={14} style={{ height: '100%', width: '100%' }} scrollWheelZoom={false}>
        <TileLayer url={OSM_TILES.url} attribution={OSM_TILES.attribution} />
        <FitBounds points={points} />
        <Marker position={[store.lat, store.lng]} icon={icons.store}>
          <Tooltip>{labels.store}</Tooltip>
        </Marker>
        <Marker position={[home.lat, home.lng]} icon={icons.home}>
          <Tooltip>{labels.home}</Tooltip>
        </Marker>
        {rider && (
          <Marker position={[rider.lat, rider.lng]} icon={icons.rider}>
            <Tooltip>{labels.rider}</Tooltip>
          </Marker>
        )}
      </MapContainer>
    </Box>
  );
}

function ReviewRow({ title, image, onSubmit, existing }: { title: string; image?: { name: string; src: string | null }; existing: number | null; onSubmit: (rating: number, comment: string) => Promise<void> }) {
  const { t } = useTranslation('customer');
  const [rating, setRating] = useState<number | null>(null);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <Box className="flex flex-col gap-1">
      <Box className="flex items-center gap-1.5">
        {image && <ProductImage name={image.name} src={image.src} size={36} />}
        <Typography variant="body2" fontWeight={600} sx={{ flex: 1, minWidth: 0 }} noWrap>
          {title}
        </Typography>
        {existing != null ? (
          <Typography variant="caption" color="success.main">
            {t('review.yourRating', { rating: existing })}
          </Typography>
        ) : (
          <Rating value={rating} onChange={(_, v) => setRating(v)} aria-label={title} />
        )}
      </Box>
      {existing == null && rating != null && (
        <Box className="flex items-start gap-1.5">
          <TextField size="small" placeholder={t('review.comment')} value={comment} onChange={(e) => setComment(e.target.value.slice(0, 1000))} multiline maxRows={3} />
          <Button
            variant="contained"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              try {
                await onSubmit(rating, comment);
              } finally {
                setBusy(false);
              }
            }}
          >
            {t('review.submit')}
          </Button>
        </Box>
      )}
    </Box>
  );
}

/** After delivery: rate the shop and each product of the order (one review each). */
export function ReviewPrompt({ orderId }: { orderId: string }) {
  const { t, i18n } = useTranslation('customer');
  const toast = useToast();
  const { data } = useReviewTargetsQuery(orderId);
  const [create] = useCreateReviewMutation();
  if (!data?.canReview) return null;
  const submit = (target: { productId?: string; shopId?: string }) => async (rating: number, comment: string) => {
    try {
      await create({ orderId, ...target, rating, comment: comment.trim() || null }).unwrap();
      toast(t('review.thanks'), 'success');
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };
  return (
    <Card>
      <CardContent>
        <Typography variant="h3" component="h2">
          {t('review.title')}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          {t('review.subtitle')}
        </Typography>
        <Stack spacing={1.5}>
          {data.shop && (
            <ReviewRow
              title={`${t('review.shop')}: ${localName(data.shop.name, data.shop.nameKn, i18n.language)}`}
              existing={data.shop.myRating}
              onSubmit={submit({ shopId: data.shop.shopId })}
            />
          )}
          {data.products.map((p) => (
            <ReviewRow
              key={p.productId}
              title={localName(p.name, p.nameKn, i18n.language)}
              image={{ name: p.name, src: p.imageUrl }}
              existing={p.myRating}
              onSubmit={submit({ productId: p.productId })}
            />
          ))}
        </Stack>
      </CardContent>
    </Card>
  );
}
