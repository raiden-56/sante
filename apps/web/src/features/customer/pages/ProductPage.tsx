import { useEffect, useMemo, useState } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import {
  Alert,
  Box,
  Breadcrumbs,
  Button,
  Card,
  CardActionArea,
  CardContent,
  Chip,
  Container,
  IconButton,
  Link,
  Radio,
  Rating,
  Stack,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import RemoveIcon from '@mui/icons-material/Remove';
import FavoriteIcon from '@mui/icons-material/Favorite';
import FavoriteBorderOutlinedIcon from '@mui/icons-material/FavoriteBorderOutlined';
import WarehouseOutlinedIcon from '@mui/icons-material/WarehouseOutlined';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import BoltOutlinedIcon from '@mui/icons-material/BoltOutlined';
import ShoppingBagOutlinedIcon from '@mui/icons-material/ShoppingBagOutlined';
import { motion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { formatINR, type OfferDTO } from '@santhe/shared';
import { setCartOpen, useAppDispatch } from '@/app/store';
import { ProductImage } from '@/shared/components/ProductImage';
import { localName } from '@/shared/components/ProductCard';
import { EmptyState, ErrorState, LoadingSkeleton } from '@/shared/components/Feedback';
import { useToast } from '@/shared/components/Toast';
import { errorMessage } from '@/shared/api/baseApi';
import { useCatalogProductQuery, useSetSavedProductMutation } from '../api';
import { unitPriceLabel, usePointArgs, useRequireSignIn } from '../hooks';
import { useCart } from '../components/CartContext';
import { useLocationDialog } from '../components/LocationDialog';
import { ProductRail, ReviewList } from '../components/CatalogBlocks';

export function ProductPage() {
  const { slug = '' } = useParams();
  const { t, i18n } = useTranslation('customer');
  const point = usePointArgs();
  const dispatch = useAppDispatch();
  const toast = useToast();
  const cart = useCart();
  const requireSignIn = useRequireSignIn();
  const { openLocation } = useLocationDialog();
  const { data: p, isLoading, error, refetch } = useCatalogProductQuery({ slug, ...point });
  const [setSaved, saveState] = useSetSavedProductMutation();
  const [variantId, setVariantId] = useState<string | null>(null);
  const [offerKey, setOfferKey] = useState<string | null>(null);
  const [imageIdx, setImageIdx] = useState(0);
  const [qty, setQty] = useState(1);

  useEffect(() => {
    setVariantId(null);
    setOfferKey(null);
    setImageIdx(0);
    setQty(1);
  }, [slug]);

  const lang = i18n.language;
  const selectedVariant = p ? p.variants.find((v) => v.id === (variantId ?? p.offer?.variantId ?? p.variants[0]?.id)) ?? p.variants[0] : undefined;
  const variantOffers = useMemo(() => (p && selectedVariant ? p.offers.filter((o) => o.variantId === selectedVariant.id) : []), [p, selectedVariant]);
  const keyOf = (o: OfferDTO) => `${o.sourceType}:${o.sourceId}`;
  const offer: OfferDTO | undefined = variantOffers.find((o) => keyOf(o) === offerKey) ?? variantOffers[0];
  const inCart = cart.quantityOf(offer);

  if (isLoading)
    return (
      <Container maxWidth="lg" sx={{ py: 2 }}>
        <LoadingSkeleton variant="detail" />
      </Container>
    );
  if (error || !p)
    return (
      <Container maxWidth="lg" sx={{ py: 2 }}>
        {(error as { status?: number } | undefined)?.status === 404 ? <EmptyState title={t('product.notFound')} /> : <ErrorState error={error} onRetry={refetch} />}
      </Container>
    );

  const name = localName(p.name, p.nameKn, lang);
  const altName = lang.startsWith('kn') ? p.name : p.nameKn;
  const price = offer?.pricePaise ?? selectedVariant?.basePricePaise ?? 0;
  const mrp = offer?.mrpPaise ?? selectedVariant?.mrpPaise ?? 0;
  const pct = mrp > price ? Math.round(((mrp - price) / mrp) * 100) : 0;
  const unit = selectedVariant ? unitPriceLabel(price, selectedVariant.unit, selectedVariant.unitValue) : null;
  const description = lang.startsWith('kn') && p.descriptionKn ? `${p.descriptionKn}\n\n${p.description ?? ''}` : p.description;

  const toggleSave = async () => {
    if (!requireSignIn(t('product.signInToSave'))) return;
    try {
      await setSaved({ productId: p.id, slug: p.slug, saved: !p.isSaved }).unwrap();
    } catch (e) {
      toast(errorMessage(e), 'error');
    }
  };

  const addToCart = async () => {
    if (!offer) return;
    const ok = await cart.setOfferQuantity(offer, inCart + qty);
    if (ok) {
      toast(t('product.addedToCart'), 'success');
      setQty(1);
    }
  };

  return (
    <Container maxWidth="lg" sx={{ py: 2 }} className="flex flex-col gap-5">
      <Breadcrumbs aria-label="breadcrumb">
        <Link component={RouterLink} to="/categories" underline="hover" color="inherit">
          {t('categories.title')}
        </Link>
        <Link component={RouterLink} to={`/c/${p.category.slug}`} underline="hover" color="inherit">
          {localName(p.category.name, p.category.nameKn, lang)}
        </Link>
        <Typography color="text.primary" noWrap sx={{ maxWidth: 200 }}>
          {name}
        </Typography>
      </Breadcrumbs>

      <Box className="grid gap-5 md:grid-cols-2">
        {/* Gallery */}
        <Box>
          <Box sx={{ position: 'relative', maxWidth: 460, mx: 'auto' }}>
            <ProductImage name={p.name} categorySlug={p.category.slug} src={p.images[imageIdx] ?? null} />
            <IconButton
              onClick={() => void toggleSave()}
              disabled={saveState.isLoading}
              aria-pressed={p.isSaved}
              aria-label={p.isSaved ? t('product.saved') : t('product.save')}
              sx={{ position: 'absolute', top: 10, right: 10, bgcolor: 'background.paper', '&:hover': { bgcolor: 'background.paper' } }}
              color={p.isSaved ? 'secondary' : 'default'}
            >
              <motion.span key={String(p.isSaved)} initial={{ scale: 0.6 }} animate={{ scale: 1 }} style={{ display: 'inline-flex' }}>
                {p.isSaved ? <FavoriteIcon /> : <FavoriteBorderOutlinedIcon />}
              </motion.span>
            </IconButton>
          </Box>
          {p.images.length > 1 && (
            <Box className="mt-2 flex justify-center gap-2">
              {p.images.map((src, i) => (
                <Box key={src} component="button" onClick={() => setImageIdx(i)} aria-label={`Image ${i + 1}`} sx={{ border: 2, borderColor: i === imageIdx ? 'primary.main' : 'divider', borderRadius: 1, p: 0, bgcolor: 'transparent', cursor: 'pointer' }}>
                  <ProductImage name={p.name} src={src} size={56} />
                </Box>
              ))}
            </Box>
          )}
        </Box>

        {/* Buy box */}
        <Box className="flex flex-col gap-3">
          <Box>
            {p.brand && (
              <Typography variant="body2" color="primary.main" fontWeight={600}>
                {p.brand.name}
                {p.brand.isLocal ? ` · ${t('product.localSpecial')}` : ''}
              </Typography>
            )}
            <Typography variant="h1" sx={{ fontSize: { xs: '1.6rem', md: '2rem' } }}>
              {name}
            </Typography>
            {altName && (
              <Typography color="text.secondary" lang={lang.startsWith('kn') ? 'en' : 'kn'}>
                {altName}
              </Typography>
            )}
            {p.ratingCount > 0 && (
              <Box className="mt-1 flex items-center gap-1">
                <Rating value={p.rating} precision={0.1} readOnly size="small" />
                <Typography variant="caption" color="text.secondary">
                  {p.rating.toFixed(1)} · {t('product.ratings', { count: p.ratingCount })}
                </Typography>
              </Box>
            )}
          </Box>

          {p.variants.length > 0 && (
            <Box>
              <Typography variant="body2" fontWeight={600} sx={{ mb: 0.75 }}>
                {t('product.variants')}
              </Typography>
              <Box className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={t('product.variants')}>
                {p.variants.map((v) => {
                  const best = p.offers.find((o) => o.variantId === v.id);
                  const selected = v.id === selectedVariant?.id;
                  return (
                    <Chip
                      key={v.id}
                      role="radio"
                      aria-checked={selected}
                      clickable
                      onClick={() => {
                        setVariantId(v.id);
                        setOfferKey(null);
                      }}
                      color={selected ? 'primary' : 'default'}
                      variant={selected ? 'filled' : 'outlined'}
                      label={`${v.label} · ${formatINR(best?.pricePaise ?? v.basePricePaise)}`}
                      sx={{ height: 36 }}
                    />
                  );
                })}
              </Box>
            </Box>
          )}

          <Box>
            <Box className="flex items-baseline gap-2">
              <Typography fontSize={28} fontWeight={800}>
                {formatINR(price)}
              </Typography>
              {mrp > price && (
                <Typography color="text.secondary" sx={{ textDecoration: 'line-through' }}>
                  {t('product.mrp')} {formatINR(mrp)}
                </Typography>
              )}
              {pct > 0 && <Chip size="small" color="secondary" label={t('product.off', { pct })} />}
            </Box>
            <Typography variant="caption" color="text.secondary">
              {unit ? `${t('product.perUnit', { price: formatINR(unit.pricePaise), unit: unit.per })} · ` : ''}
              {t('product.inclTaxes')}
            </Typography>
            {!offer && point.lat == null && (
              <Alert severity="info" sx={{ mt: 1 }} action={<Button color="inherit" size="small" onClick={openLocation}>{t('product.chooseLocation')}</Button>}>
                {t('product.priceWithoutLocation')}
              </Alert>
            )}
            {!offer && point.lat != null && (
              <Alert severity="warning" sx={{ mt: 1 }}>
                {t('product.notNearby')}
              </Alert>
            )}
          </Box>

          {variantOffers.length > 0 && (
            <Box>
              <Typography variant="body2" fontWeight={600}>
                {t('product.sellers')}
              </Typography>
              <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mb: 1 }}>
                {t('product.sellersHint')}
              </Typography>
              <Stack spacing={1} role="radiogroup" aria-label={t('product.sellers')}>
                {variantOffers.map((o, i) => {
                  const checked = offer ? keyOf(o) === keyOf(offer) : false;
                  return (
                    <Card key={keyOf(o)} sx={{ borderColor: checked ? 'primary.main' : undefined, borderWidth: checked ? 2 : 1 }}>
                      <CardActionArea onClick={() => setOfferKey(keyOf(o))} role="radio" aria-checked={checked} sx={{ p: 1.25 }}>
                        <Box className="flex items-center gap-1.5">
                          <Radio checked={checked} size="small" tabIndex={-1} sx={{ p: 0.5 }} />
                          <Box sx={{ color: 'primary.main' }}>{o.sourceType === 'WAREHOUSE' ? <WarehouseOutlinedIcon fontSize="small" /> : <StorefrontOutlinedIcon fontSize="small" />}</Box>
                          <Box sx={{ flex: 1, minWidth: 0 }}>
                            <Typography variant="body2" fontWeight={700} noWrap>
                              {o.sourceName}
                            </Typography>
                            <Typography variant="caption" color="text.secondary">
                              {o.sourceType === 'WAREHOUSE' ? t('product.warehouse') : t('product.shop')}
                              {o.distanceKm != null ? ` · ${t('units.km', { km: o.distanceKm.toFixed(1) })}` : ''}
                              {o.inStock ? (o.availableQty <= 5 ? ` · ${t('product.onlyLeft', { count: o.availableQty })}` : '') : ` · ${t('product.outOfStock')}`}
                            </Typography>
                          </Box>
                          <Box className="text-right">
                            <Typography variant="body2" fontWeight={700}>
                              {formatINR(o.pricePaise)}
                            </Typography>
                            {o.etaMinutes != null && o.inStock && (
                              <Typography variant="caption" color="primary.main" className="inline-flex items-center">
                                <BoltOutlinedIcon sx={{ fontSize: 13 }} />
                                {t('units.min', { min: o.etaMinutes })}
                              </Typography>
                            )}
                          </Box>
                        </Box>
                        {i === 0 && o.inStock && <Chip size="small" label={t('product.best')} color="success" variant="outlined" sx={{ mt: 0.75, ml: 4.5, height: 20 }} />}
                      </CardActionArea>
                    </Card>
                  );
                })}
              </Stack>
            </Box>
          )}

          {offer && (
            <Box className="flex flex-wrap items-center gap-2">
              <Box
                role="group"
                aria-label={t('product.quantity')}
                sx={{ display: 'inline-flex', alignItems: 'center', border: 1, borderColor: 'divider', borderRadius: '4px', height: 48 }}
              >
                <IconButton onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1} aria-label={t('product.decrease')}>
                  <RemoveIcon />
                </IconButton>
                <Typography fontWeight={700} sx={{ minWidth: 28, textAlign: 'center' }} aria-live="polite">
                  {qty}
                </Typography>
                <IconButton onClick={() => setQty((q) => Math.min(offer.availableQty - inCart, q + 1))} disabled={qty >= offer.availableQty - inCart} aria-label={t('product.increase')}>
                  <AddIcon />
                </IconButton>
              </Box>
              <Button
                variant="contained"
                size="large"
                startIcon={<ShoppingBagOutlinedIcon />}
                disabled={!offer.inStock || cart.isPending(offer) || inCart + qty > offer.availableQty}
                onClick={() => void addToCart()}
                sx={{ flex: 1, minWidth: 180 }}
              >
                {offer.inStock ? `${t('product.add')} · ${formatINR(offer.pricePaise * qty)}` : t('product.outOfStock')}
              </Button>
              {inCart > 0 && (
                <Button onClick={() => dispatch(setCartOpen(true))} sx={{ width: '100%' }}>
                  {t('product.inCart', { count: inCart })} · {t('product.goToCart')}
                </Button>
              )}
            </Box>
          )}
        </Box>
      </Box>

      {description && (
        <Card>
          <CardContent>
            <Typography variant="h3" component="h2" sx={{ mb: 1 }}>
              {t('product.description')}
            </Typography>
            <Typography variant="body2" sx={{ whiteSpace: 'pre-line' }}>
              {description}
            </Typography>
          </CardContent>
        </Card>
      )}

      <Card>
        <CardContent>
          <Typography variant="h3" component="h2" sx={{ mb: 1.5 }}>
            {t('product.reviews')}
          </Typography>
          <ReviewList reviews={p.reviews} emptyText={t('product.noReviews')} />
        </CardContent>
      </Card>

      {p.related.length > 0 && <ProductRail title={t('product.related')} items={p.related} viewAllHref={`/c/${p.category.slug}`} />}
    </Container>
  );
}
