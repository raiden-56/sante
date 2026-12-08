import { Suspense, useCallback, useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useLocation, useNavigate, useOutlet, useSearchParams } from 'react-router-dom';
import {
  Alert,
  AppBar,
  Badge,
  BottomNavigation,
  BottomNavigationAction,
  Box,
  Button,
  CircularProgress,
  Container,
  IconButton,
  Paper,
  Toolbar,
  Typography,
} from '@mui/material';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import KeyboardArrowDownOutlinedIcon from '@mui/icons-material/KeyboardArrowDownOutlined';
import ShoppingBagOutlinedIcon from '@mui/icons-material/ShoppingBagOutlined';
import PersonOutlineOutlinedIcon from '@mui/icons-material/PersonOutlineOutlined';
import HomeOutlinedIcon from '@mui/icons-material/HomeOutlined';
import GridViewOutlinedIcon from '@mui/icons-material/GridViewOutlined';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { setCartOpen, setLocale, useAppDispatch, useAppSelector } from '@/app/store';
import { NotificationBell } from '@/shared/components/NotificationBell';
import { SearchBar, type SearchSuggestionGroup } from '@/shared/components/SearchBar';
import { CartDrawer } from '@/shared/components/CartDrawer';
import { localName } from '@/shared/components/ProductCard';
import { useCatalogSuggestQuery } from '../api';
import { useDeliveryPoint, useRecentSearches } from '../hooks';
import { CartProvider, useCart } from './CartContext';
import { market } from '@/app/market';
import { LocationProvider, useLocationDialog } from './LocationDialog';

/** Instant search wired to /catalog/search/suggest and recent searches. */
function ConnectedSearchBar({ dense }: { dense?: boolean }) {
  const { t, i18n } = useTranslation('customer');
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const [q, setQ] = useState('');
  const { recent, add, clear } = useRecentSearches();
  const suggest = useCatalogSuggestQuery(q, { skip: q.length < 2 });
  const lang = i18n.language;

  const groups = useMemo<SearchSuggestionGroup[]>(() => {
    const d = q.length >= 2 ? suggest.data : undefined;
    if (!d) return [];
    return [
      {
        key: 'products',
        title: t('search.products'),
        items: d.products.map((p) => ({ id: `p:${p.slug}`, label: localName(p.name, p.nameKn, lang), secondary: lang.startsWith('kn') ? p.name : p.nameKn ?? undefined, href: `/p/${p.slug}`, image: { name: p.name, src: p.imageUrl } })),
      },
      { key: 'categories', title: t('search.categories'), items: d.categories.map((c) => ({ id: `c:${c.slug}`, label: localName(c.name, c.nameKn, lang), href: `/c/${c.slug}` })) },
      { key: 'brands', title: t('search.brands'), items: d.brands.map((b) => ({ id: `b:${b.slug}`, label: b.name, href: `/search?brand=${b.slug}` })) },
      { key: 'shops', title: t('search.shops'), items: d.shops.map((s) => ({ id: `s:${s.id}`, label: localName(s.name, s.nameKn, lang), secondary: t(`shops.category.${s.category}`), href: `/shops/${s.id}` })) },
    ];
  }, [suggest.data, q, t, lang]);

  return (
    <SearchBar
      dense={dense}
      defaultValue={location.pathname === '/search' ? params.get('q') ?? '' : ''}
      onQueryChange={setQ}
      groups={groups}
      loading={suggest.isFetching}
      recent={recent}
      onClearRecent={clear}
      onSubmit={(value) => {
        add(value);
        navigate(`/search?q=${encodeURIComponent(value)}`);
      }}
      onNavigate={(href) => navigate(href)}
    />
  );
}

function LocationButton() {
  const { t } = useTranslation('customer');
  const { openLocation } = useLocationDialog();
  const { point, serviceability, isFetching } = useDeliveryPoint();
  const area = serviceability?.zone?.locationName;
  return (
    <Button
      onClick={openLocation}
      color="inherit"
      sx={{ textAlign: 'left', justifyContent: 'flex-start', px: 1, minWidth: 0, maxWidth: { xs: 200, sm: 260 }, display: 'flex', gap: 0.5 }}
      aria-label={point ? `${t('location.deliverTo')} ${point.label}. ${t('location.change')}` : t('location.choose')}
    >
      <PlaceOutlinedIcon fontSize="small" sx={{ color: market.turmeric.main }} />
      <Box sx={{ minWidth: 0 }}>
        {point && serviceability?.etaMinutes != null ? (
          <Typography noWrap sx={{ display: 'block', lineHeight: 1.1, fontWeight: 800, fontSize: { xs: 15, sm: 16 }, color: market.turmeric.main, letterSpacing: '-0.01em' }}>
            <Box component="span" sx={{ display: { xs: 'inline', sm: 'none' } }}>
              {t('location.deliveryInShort', { min: serviceability.etaMinutes })}
            </Box>
            <Box component="span" sx={{ display: { xs: 'none', sm: 'inline' } }}>
              {t('location.deliveryIn', { min: serviceability.etaMinutes })}
            </Box>
          </Typography>
        ) : (
          <Typography variant="caption" sx={{ display: 'block', lineHeight: 1.1, opacity: 0.8 }} noWrap>
            {t('location.deliverTo')}
          </Typography>
        )}
        <Typography variant="body2" fontWeight={600} noWrap sx={{ lineHeight: 1.25, opacity: 0.92, fontSize: 13 }}>
          {point ? (area && !point.label.includes(area) ? `${point.label}, ${area}` : point.label) : t('location.choose')}
          {isFetching && <CircularProgress size={10} sx={{ ml: 0.5 }} />}
        </Typography>
      </Box>
      <KeyboardArrowDownOutlinedIcon fontSize="small" />
    </Button>
  );
}

function CartButton() {
  const { t } = useTranslation('customer');
  const dispatch = useAppDispatch();
  const { itemCount } = useCart();
  const reduce = useReducedMotion();
  return (
    <IconButton onClick={() => dispatch(setCartOpen(true))} aria-label={`${t('nav.cart')}, ${t('cart.items', { count: itemCount })}`}>
      <Badge
        color="secondary"
        max={99}
        badgeContent={
          itemCount > 0 ? (
            <motion.span key={itemCount} initial={reduce ? false : { scale: 1.6 }} animate={{ scale: 1 }} transition={{ type: 'spring', stiffness: 500, damping: 18 }}>
              {itemCount > 99 ? '99+' : itemCount}
            </motion.span>
          ) : undefined
        }
      >
        <ShoppingBagOutlinedIcon />
      </Badge>
    </IconButton>
  );
}

function ConnectedCartDrawer() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const open = useAppSelector((s) => s.ui.cartOpen);
  const cart = useCart();
  const close = useCallback(() => dispatch(setCartOpen(false)), [dispatch]);
  return (
    <CartDrawer
      open={open}
      onClose={close}
      carts={cart.carts}
      isLoading={cart.isLoading}
      error={cart.error}
      onRetry={cart.refetch}
      signedIn={cart.signedIn}
      onSignIn={() => {
        close();
        navigate(`/login?next=${encodeURIComponent(location.pathname)}`);
      }}
      onViewCart={() => {
        close();
        navigate('/cart');
      }}
      onStartShopping={() => {
        close();
        navigate('/');
      }}
      {...cart.actions}
    />
  );
}

function ServiceabilityBanner() {
  const { t } = useTranslation('customer');
  const { openLocation } = useLocationDialog();
  const { point, serviceability } = useDeliveryPoint();
  if (!point || !serviceability) return null;
  if (serviceability.serviceable && serviceability.sourcesInRange > 0) return null;
  return (
    <Container maxWidth="lg" sx={{ pt: 1.5 }}>
      <Alert
        severity={serviceability.serviceable ? 'info' : 'warning'}
        action={
          <Button color="inherit" size="small" onClick={openLocation}>
            {t('location.change')}
          </Button>
        }
      >
        <strong>{serviceability.serviceable ? t('location.noEta') : t('location.notServiceable')}.</strong> {serviceability.serviceable ? '' : serviceability.message}
      </Alert>
    </Container>
  );
}

const NAV = [
  { to: '/', key: 'home', icon: <HomeOutlinedIcon /> },
  { to: '/categories', key: 'categories', icon: <GridViewOutlinedIcon /> },
  { to: '/orders', key: 'orders', icon: <ReceiptLongOutlinedIcon /> },
  { to: '/account', key: 'account', icon: <PersonOutlineOutlinedIcon /> },
] as const;

function activeNav(pathname: string) {
  if (pathname === '/') return '/';
  if (pathname.startsWith('/categories') || pathname.startsWith('/c/')) return '/categories';
  if (pathname.startsWith('/orders')) return '/orders';
  if (pathname.startsWith('/account') || pathname.startsWith('/support')) return '/account';
  return false;
}

function Shell() {
  const { t, i18n } = useTranslation('customer');
  const dispatch = useAppDispatch();
  const location = useLocation();
  const navigate = useNavigate();
  const outlet = useOutlet();
  const reduce = useReducedMotion();
  const signedIn = useAppSelector((s) => !!s.auth.user);
  const locale = useAppSelector((s) => s.ui.locale);

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [location.pathname]);

  const year = new Date().getFullYear();

  return (
    <Box className="flex min-h-screen flex-col" sx={{ bgcolor: 'background.default' }}>
      <a href="#main" className="sr-only focus:not-sr-only">
        Skip to content
      </a>
      <AppBar
        position="sticky"
        sx={(th) => ({
          bgcolor: th.palette.mode === 'dark' ? '#163C27' : market.forest.main,
          color: '#fff',
          '& .MuiIconButton-root': { color: '#fff' },
        })}
      >
        <Container maxWidth="lg" disableGutters>
          <Toolbar sx={{ gap: { xs: 0.5, sm: 1.5 }, px: { xs: 1, sm: 2 }, minHeight: { xs: 60, sm: 68 } }}>
            <Typography
              component={RouterLink}
              to="/"
              aria-label="SANTHE home"
              sx={{ fontFamily: '"Fraunces", Georgia, serif', fontWeight: 700, fontSize: { xs: 22, sm: 26 }, color: '#fff', textDecoration: 'none', letterSpacing: '-0.02em', mr: { xs: 0, sm: 1 }, display: 'inline-flex', alignItems: 'baseline' }}
            >
              SANTHE
              <Box component="span" aria-hidden sx={{ width: 7, height: 7, borderRadius: '50%', bgcolor: market.turmeric.main, ml: 0.4 }} />
            </Typography>
            <LocationButton />
            <Box sx={{ flex: 1, display: { xs: 'none', md: 'block' }, maxWidth: 560, mx: 'auto' }}>
              <ConnectedSearchBar dense />
            </Box>
            <Box sx={{ flex: { xs: 1, md: 0 } }} />
            <Button
              size="small"
              color="inherit"
              onClick={() => dispatch(setLocale(locale === 'kn' ? 'en' : 'kn'))}
              aria-label={t('language', { ns: 'common' })}
              sx={{ minWidth: 0, px: 1, fontWeight: 700 }}
              lang={locale === 'kn' ? 'en' : 'kn'}
            >
              {locale === 'kn' ? 'EN' : 'ಕನ್ನಡ'}
            </Button>
            <NotificationBell />
            <CartButton />
            <IconButton
              component={RouterLink}
              to={signedIn ? '/account' : `/login?next=${encodeURIComponent(location.pathname)}`}
              aria-label={signedIn ? t('nav.account') : t('nav.signIn')}
              sx={{ display: { xs: 'none', md: 'inline-flex' } }}
            >
              <PersonOutlineOutlinedIcon />
            </IconButton>
          </Toolbar>
          <Box sx={{ display: { xs: 'block', md: 'none' }, px: 1.5, pb: 1.25 }}>
            <ConnectedSearchBar dense />
          </Box>
        </Container>
      </AppBar>

      <ServiceabilityBanner />

      <Box component="main" id="main" sx={{ flex: 1, pb: { xs: 'calc(72px + env(safe-area-inset-bottom))', md: 4 } }}>
        <Suspense
          fallback={
            <Box className="flex justify-center py-16">
              <CircularProgress />
            </Box>
          }
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={location.pathname}
              initial={reduce ? { opacity: 0 } : { opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? { opacity: 0 } : { opacity: 0, y: -6 }}
              transition={{ duration: 0.16, ease: 'easeOut' }}
            >
              {outlet}
            </motion.div>
          </AnimatePresence>
        </Suspense>
      </Box>

      <Box component="footer" sx={{ display: { xs: 'none', md: 'block' }, borderTop: 1, borderColor: 'divider', bgcolor: 'background.paper', py: 4 }}>
        <Container maxWidth="lg" className="flex flex-wrap justify-between gap-6">
          <Box sx={{ maxWidth: 460 }}>
            <Typography sx={{ fontFamily: '"Fraunces", Georgia, serif', fontWeight: 700, fontSize: 22, color: 'primary.main' }}>SANTHE · ಸಂತೆ</Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
              {t('footer.about')}
            </Typography>
            <Typography variant="body2" color="text.secondary" sx={{ mt: 0.5 }}>
              {t('footer.towns')}
            </Typography>
          </Box>
          <Box className="flex flex-col gap-1">
            <Button component={RouterLink} to="/orders" size="small" sx={{ justifyContent: 'flex-start' }}>
              {t('footer.orders')}
            </Button>
            <Button component={RouterLink} to="/shops" size="small" sx={{ justifyContent: 'flex-start' }}>
              {t('nav.shops')}
            </Button>
            <Button component={RouterLink} to="/support" size="small" sx={{ justifyContent: 'flex-start' }}>
              {t('footer.help')}
            </Button>
            <Typography variant="caption" color="text.secondary" sx={{ mt: 1 }} lang={i18n.language}>
              {t('footer.rights', { year })}
            </Typography>
          </Box>
        </Container>
      </Box>

      <Paper
        elevation={0}
        sx={{ position: 'fixed', bottom: 0, left: 0, right: 0, display: { xs: 'block', md: 'none' }, borderTop: 1, borderColor: 'divider', zIndex: (th) => th.zIndex.appBar }}
        className="safe-bottom"
      >
        <BottomNavigation showLabels value={activeNav(location.pathname)} component="nav" aria-label="Main">
          {NAV.map((n) => (
            <BottomNavigationAction
              key={n.to}
              value={n.to}
              label={t(`nav.${n.key}`)}
              icon={n.icon}
              onClick={() => navigate(n.to === '/account' && !signedIn ? `/login?next=${encodeURIComponent('/account')}` : n.to)}
              sx={{ minWidth: 0 }}
            />
          ))}
        </BottomNavigation>
      </Paper>

      <ConnectedCartDrawer />
    </Box>
  );
}

/**
 * Storefront layout: sticky top bar (wordmark, delivery location with live ETA, search, language,
 * notifications, cart badge, account), animated page transitions, mobile bottom navigation and a
 * desktop footer. Provides the location chooser and the shared cart state to every page.
 */
export function CustomerLayout() {
  return (
    <LocationProvider>
      <CartProvider>
        <Shell />
      </CartProvider>
    </LocationProvider>
  );
}
