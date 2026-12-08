import { Link as RouterLink, useLocation, useNavigate } from 'react-router-dom';
import { Alert, Box, Button, Container, Stack } from '@mui/material';
import ShoppingBagOutlinedIcon from '@mui/icons-material/ShoppingBagOutlined';
import InfoOutlinedIcon from '@mui/icons-material/InfoOutlined';
import { useTranslation } from 'react-i18next';
import { useAppSelector } from '@/app/store';
import { CartSourceCard } from '@/shared/components/CartDrawer';
import { EmptyState, ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { useCart } from '../components/CartContext';
import { useLocationDialog } from '../components/LocationDialog';

/** Full cart: one card per fulfilment source, each with its own bill and checkout. */
export function CartPage() {
  const { t } = useTranslation('customer');
  const cart = useCart();
  const navigate = useNavigate();
  const location = useLocation();
  const point = useAppSelector((s) => s.ui.deliveryPoint);
  const { openLocation } = useLocationDialog();
  const carts = (cart.carts ?? []).filter((c) => c.items.length > 0);
  const activeSources = carts.filter((c) => c.items.some((i) => !i.savedForLater)).length;

  return (
    <Container maxWidth="md" sx={{ py: 2 }}>
      <PageHeader title={t('cart.title')} />
      {!cart.signedIn ? (
        <EmptyState
          title={t('cart.signInTitle')}
          body={t('cart.signInBody')}
          action={
            <Button variant="contained" onClick={() => navigate(`/login?next=${encodeURIComponent(location.pathname)}`)}>
              {t('nav.signIn')}
            </Button>
          }
        />
      ) : cart.isLoading ? (
        <LoadingSkeleton count={3} />
      ) : cart.error ? (
        <ErrorState error={cart.error} onRetry={cart.refetch} />
      ) : carts.length === 0 ? (
        <EmptyState
          title={t('cart.empty')}
          body={t('cart.emptyBody')}
          icon={<ShoppingBagOutlinedIcon fontSize="inherit" />}
          action={
            <Button component={RouterLink} to="/" variant="contained">
              {t('cart.startShopping')}
            </Button>
          }
        />
      ) : (
        <Stack spacing={2}>
          {!point && (
            <Alert
              severity="info"
              action={
                <Button color="inherit" size="small" onClick={openLocation}>
                  {t('location.choose')}
                </Button>
              }
            >
              {t('cart.priceOnCheckout')}
            </Alert>
          )}
          {activeSources > 1 && (
            <Alert severity="info" icon={<InfoOutlinedIcon />}>
              {t('cart.separateOrders')}
            </Alert>
          )}
          <Box className="flex flex-col gap-3">
            {carts.map((c) => (
              <CartSourceCard key={c.id} cart={c} {...cart.actions} />
            ))}
          </Box>
        </Stack>
      )}
    </Container>
  );
}
