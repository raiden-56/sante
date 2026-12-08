import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Box, Button, Card, CardContent, Chip, Container, Stack, Tab, Tabs, Typography } from '@mui/material';
import AddLocationAltOutlinedIcon from '@mui/icons-material/AddLocationAltOutlined';
import FavoriteBorderOutlinedIcon from '@mui/icons-material/FavoriteBorderOutlined';
import { useTranslation } from 'react-i18next';
import { setDeliveryPoint, useAppDispatch, useAppSelector } from '@/app/store';
import { useAddressesQuery, useDeleteAddressMutation, useSetDefaultAddressMutation, type SavedAddress } from '@/shared/api/addressApi';
import { errorMessage } from '@/shared/api/baseApi';
import { AddressFormDialog } from '@/shared/components/AddressSelector';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { EmptyState, ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { useToast } from '@/shared/components/Toast';
import { useFavouriteShopsQuery, useSavedProductsQuery, useSetFavouriteShopMutation } from '../api';
import { usePointArgs } from '../hooks';
import { ConnectedProductCard, ShopCard } from '../components/CatalogBlocks';

/** /account/addresses – address book with add/edit (map pin), default and delete. */
export function AddressesPage() {
  const { t } = useTranslation('customer');
  const toast = useToast();
  const dispatch = useAppDispatch();
  const point = useAppSelector((s) => s.ui.deliveryPoint);
  const { data, isLoading, error, refetch } = useAddressesQuery();
  const [editing, setEditing] = useState<SavedAddress | null | undefined>(undefined);
  const [deleting, setDeleting] = useState<SavedAddress | null>(null);
  const [remove, removeState] = useDeleteAddressMutation();
  const [makeDefault] = useSetDefaultAddressMutation();

  const deliverHere = (a: SavedAddress) => {
    dispatch(setDeliveryPoint({ addressId: a.id, label: `${a.label} · ${a.city}`, lat: a.lat, lng: a.lng }));
    toast(`${t('location.deliverTo')} ${a.label}`, 'success');
  };

  return (
    <Container maxWidth="md" sx={{ py: 2 }}>
      <PageHeader
        title={t('addresses.title')}
        actions={
          <Button variant="contained" startIcon={<AddLocationAltOutlinedIcon />} onClick={() => setEditing(null)}>
            {t('addresses.add')}
          </Button>
        }
      />
      {isLoading ? (
        <LoadingSkeleton count={3} />
      ) : error ? (
        <ErrorState error={error} onRetry={refetch} />
      ) : !data?.length ? (
        <EmptyState
          title={t('addresses.empty')}
          body={t('addresses.emptyBody')}
          icon={<AddLocationAltOutlinedIcon fontSize="inherit" />}
          action={
            <Button variant="contained" onClick={() => setEditing(null)}>
              {t('addresses.add')}
            </Button>
          }
        />
      ) : (
        <Stack spacing={1.5}>
          {data.map((a) => (
            <Card key={a.id}>
              <CardContent className="flex flex-col gap-1">
                <Box className="flex flex-wrap items-center gap-1">
                  <Typography fontWeight={700}>{a.label}</Typography>
                  {a.isDefault && <Chip size="small" color="primary" label={t('addresses.default')} />}
                  {!a.serviceable && <Chip size="small" color="warning" variant="outlined" label={t('addresses.notServiceable')} />}
                  {point?.addressId === a.id && <Chip size="small" variant="outlined" label={t('location.deliverTo')} />}
                </Box>
                <Typography variant="body2" color="text.secondary">
                  {[a.line1, a.line2, a.landmark].filter(Boolean).join(', ')}
                </Typography>
                <Typography variant="body2" color="text.secondary">
                  {a.city} {a.pincode} · {a.contactName}, {a.contactPhone}
                </Typography>
                <Box className="mt-1 flex flex-wrap gap-1">
                  {a.serviceable && point?.addressId !== a.id && (
                    <Button size="small" variant="outlined" onClick={() => deliverHere(a)}>
                      {t('addresses.deliverHere')}
                    </Button>
                  )}
                  <Button size="small" onClick={() => setEditing(a)}>
                    {t('actions.edit', { ns: 'common' })}
                  </Button>
                  {!a.isDefault && (
                    <Button size="small" onClick={() => void makeDefault(a.id).unwrap().catch((e: unknown) => toast(errorMessage(e), 'error'))}>
                      {t('addresses.makeDefault')}
                    </Button>
                  )}
                  <Button size="small" color="error" onClick={() => setDeleting(a)}>
                    {t('addresses.delete')}
                  </Button>
                </Box>
              </CardContent>
            </Card>
          ))}
        </Stack>
      )}

      <AddressFormDialog open={editing !== undefined} initial={editing ?? null} onClose={() => setEditing(undefined)} />
      <ConfirmationDialog
        open={!!deleting}
        title={t('addresses.deleteTitle')}
        body={t('addresses.deleteBody')}
        confirmLabel={t('addresses.delete')}
        destructive
        loading={removeState.isLoading}
        onClose={() => setDeleting(null)}
        onConfirm={async () => {
          if (!deleting) return;
          try {
            await remove(deleting.id).unwrap();
            if (point?.addressId === deleting.id) dispatch(setDeliveryPoint({ ...point, addressId: null }));
            toast(t('addresses.deleted'), 'success');
            setDeleting(null);
          } catch (e) {
            toast(errorMessage(e), 'error');
          }
        }}
      />
    </Container>
  );
}

/** /account/saved – saved products and favourite shops. */
export function SavedPage() {
  const { t } = useTranslation('customer');
  const toast = useToast();
  const [params, setParams] = useSearchParams();
  const tab = params.get('tab') === 'shops' ? 'shops' : 'products';
  const point = usePointArgs();
  const products = useSavedProductsQuery(point, { skip: tab !== 'products' });
  const shops = useFavouriteShopsQuery(point, { skip: tab !== 'shops' });
  const [setFav] = useSetFavouriteShopMutation();

  return (
    <Container maxWidth="lg" sx={{ py: 2 }}>
      <PageHeader title={t('saved.title')} />
      <Tabs value={tab} onChange={(_, v: string) => setParams({ tab: v }, { replace: true })} sx={{ mb: 2, borderBottom: 1, borderColor: 'divider' }}>
        <Tab value="products" label={t('saved.products')} />
        <Tab value="shops" label={t('saved.shops')} />
      </Tabs>
      {tab === 'products' ? (
        products.isLoading ? (
          <LoadingSkeleton variant="cards" count={5} />
        ) : products.error ? (
          <ErrorState error={products.error} onRetry={products.refetch} />
        ) : !products.data?.length ? (
          <EmptyState title={t('saved.emptyProducts')} icon={<FavoriteBorderOutlinedIcon fontSize="inherit" />} />
        ) : (
          <Box className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {products.data.map((p) => (
              <ConnectedProductCard key={p.id} product={p} />
            ))}
          </Box>
        )
      ) : shops.isLoading ? (
        <LoadingSkeleton count={3} />
      ) : shops.error ? (
        <ErrorState error={shops.error} onRetry={shops.refetch} />
      ) : !shops.data?.length ? (
        <EmptyState title={t('saved.emptyShops')} icon={<FavoriteBorderOutlinedIcon fontSize="inherit" />} />
      ) : (
        <Box className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
          {shops.data.map((s) => (
            <ShopCard key={s.id} shop={s} favourite onToggleFavourite={() => void setFav({ shopId: s.id, favourite: false }).unwrap().catch((e: unknown) => toast(errorMessage(e), 'error'))} />
          ))}
        </Box>
      )}
    </Container>
  );
}
