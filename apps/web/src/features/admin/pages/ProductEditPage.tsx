import { useEffect } from 'react';
import { useNavigate, useParams, Link as RouterLink } from 'react-router-dom';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { Alert, Box, Button, Card, CardContent, Chip, FormControlLabel, IconButton, InputAdornment, MenuItem, Switch, TextField, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { useTranslation } from 'react-i18next';
import { UNITS, productSchema, type UnitOfMeasure } from '@santhe/shared';
import { ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { ImageUploader } from '@/shared/components/ImageUploader';
import { StatusChip } from '@/shared/components/StatusChip';
import { useOpsBrandsQuery, useOpsCategoriesQuery, useOpsProductQuery, useOpsSaveProductMutation, type ProductDetail } from '../api/opsApi';
import { useRun } from '../components/ops/ui';
import { paiseToRupeeString, rupeesToPaiseOrNull } from '../components/ops/opsUtils';

interface VariantForm {
  id?: string;
  sku: string;
  barcode: string;
  label: string;
  unit: UnitOfMeasure;
  unitValue: string;
  mrp: string;
  base: string;
}

interface ProductForm {
  name: string;
  nameKn: string;
  description: string;
  descriptionKn: string;
  categoryId: string;
  brandId: string;
  images: string[];
  tags: string;
  isLocalSpecial: boolean;
  isFestival: boolean;
  variants: VariantForm[];
}

const emptyVariant = (): VariantForm => ({ sku: '', barcode: '', label: '', unit: 'PIECE', unitValue: '1', mrp: '', base: '' });

function toForm(p: ProductDetail | undefined): ProductForm {
  if (!p) {
    return { name: '', nameKn: '', description: '', descriptionKn: '', categoryId: '', brandId: '', images: [], tags: '', isLocalSpecial: false, isFestival: false, variants: [emptyVariant()] };
  }
  return {
    name: p.name,
    nameKn: p.nameKn ?? '',
    description: p.description ?? '',
    descriptionKn: p.descriptionKn ?? '',
    categoryId: p.categoryId,
    brandId: p.brandId ?? '',
    images: p.images,
    tags: p.tags.join(', '),
    isLocalSpecial: p.isLocalSpecial,
    isFestival: p.isFestival,
    variants: p.variants
      .filter((v) => v.isActive)
      .map((v) => ({
        id: v.id,
        sku: v.sku,
        barcode: v.barcode ?? '',
        label: v.label,
        unit: v.unit,
        unitValue: String(v.unitValue),
        mrp: paiseToRupeeString(v.mrpPaise),
        base: paiseToRupeeString(v.basePricePaise),
      })),
  };
}

/** Create or edit a catalogue product with its variants. Prices are typed in ₹ and sent as paise. */
export default function ProductEditPage() {
  const { id } = useParams();
  const isNew = !id;
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const product = useOpsProductQuery(id ?? '', { skip: isNew });
  const { data: categories } = useOpsCategoriesQuery();
  const { data: brands } = useOpsBrandsQuery({ pageSize: 100 });
  const [save, { isLoading: saving }] = useOpsSaveProductMutation();
  const run = useRun();
  const { register, control, handleSubmit, reset, setError, formState } = useForm<ProductForm>({ defaultValues: toForm(undefined) });
  const variants = useFieldArray({ control, name: 'variants', keyName: 'fieldKey' });
  const err = formState.errors;

  useEffect(() => {
    if (product.data) reset(toForm(product.data));
  }, [product.data, reset]);

  const submit = handleSubmit(async (f) => {
    const body = {
      name: f.name,
      nameKn: f.nameKn || null,
      description: f.description || null,
      descriptionKn: f.descriptionKn || null,
      categoryId: f.categoryId,
      brandId: f.brandId || null,
      images: f.images,
      tags: f.tags
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean),
      isLocalSpecial: f.isLocalSpecial,
      isFestival: f.isFestival,
      variants: f.variants.map((v) => ({
        ...(v.id ? { id: v.id } : {}),
        sku: v.sku,
        barcode: v.barcode || null,
        label: v.label,
        unit: v.unit,
        unitValue: Number(v.unitValue),
        mrpPaise: rupeesToPaiseOrNull(v.mrp) ?? 0,
        basePricePaise: rupeesToPaiseOrNull(v.base) ?? 0,
      })),
    };
    const parsed = productSchema.safeParse(body);
    if (!parsed.success) {
      for (const issue of parsed.error.issues) {
        const [head, idx, field] = issue.path;
        if (head === 'variants' && typeof idx === 'number' && typeof field === 'string') {
          const map: Record<string, keyof VariantForm> = { mrpPaise: 'mrp', basePricePaise: 'base' };
          setError(`variants.${idx}.${map[field] ?? (field as keyof VariantForm)}` as `variants.${number}.sku`, { message: issue.message });
        } else if (typeof head === 'string') setError(head as keyof ProductForm, { message: issue.message });
      }
      return;
    }
    const badPrice = parsed.data.variants.findIndex((v) => v.basePricePaise > v.mrpPaise);
    if (badPrice >= 0) {
      setError(`variants.${badPrice}.base`, { message: t('catalogue.priceAboveMrp') });
      return;
    }
    let savedId: string | undefined;
    const ok = await run(async () => {
      const r = await save({ id, body: parsed.data }).unwrap();
      savedId = r.id;
    }, t('common.saved'));
    if (ok && isNew && savedId) navigate(`/admin/catalogue/products/${savedId}`, { replace: true });
  });

  if (!isNew && product.isLoading) return <LoadingSkeleton variant="detail" />;
  if (!isNew && (product.error || !product.data)) return <ErrorState error={product.error} onRetry={product.refetch} />;

  return (
    <Box component="form" onSubmit={submit} noValidate>
      <Button component={RouterLink} to="/admin/catalogue" startIcon={<ArrowBackIcon />} sx={{ mb: 1 }}>
        {t('nav.catalogue')}
      </Button>
      <PageHeader
        title={isNew ? t('catalogue.addProduct') : product.data!.name}
        subtitle={
          !isNew && (
            <Box component="span" className="inline-flex flex-wrap items-center gap-2">
              <StatusChip status={product.data!.status === 'PENDING_APPROVAL' ? 'PENDING' : product.data!.status} />
              {product.data!.slug}
              {product.data!.createdByShop && <Chip size="small" label={`${t('catalogue.createdBy')}: ${product.data!.createdByShop.name}`} />}
            </Box>
          )
        }
        actions={
          <Button type="submit" variant="contained" disabled={saving}>
            {saving ? t('common.saving') : t('common.save')}
          </Button>
        }
      />
      <Box className="grid gap-3 lg:grid-cols-3">
        <Card className="lg:col-span-2">
          <CardContent className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <TextField label={t('catalogue.name')} {...register('name')} error={!!err.name} helperText={err.name?.message} />
            <TextField label={t('catalogue.nameKn')} {...register('nameKn')} />
            <Controller
              control={control}
              name="categoryId"
              render={({ field }) => (
                <TextField select label={t('catalogue.category')} {...field} error={!!err.categoryId} helperText={err.categoryId?.message}>
                  {(categories ?? []).map((c) => (
                    <MenuItem key={c.id} value={c.id}>
                      {c.parentName ? `${c.parentName} › ${c.name}` : c.name}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
            <Controller
              control={control}
              name="brandId"
              render={({ field }) => (
                <TextField select label={t('catalogue.brand')} {...field}>
                  <MenuItem value="">{t('common.none')}</MenuItem>
                  {(brands?.data ?? []).map((b) => (
                    <MenuItem key={b.id} value={b.id}>
                      {b.name}
                    </MenuItem>
                  ))}
                </TextField>
              )}
            />
            <TextField label={t('catalogue.description')} multiline minRows={3} {...register('description')} className="sm:col-span-2" />
            <TextField label={t('catalogue.descriptionKn')} multiline minRows={3} {...register('descriptionKn')} className="sm:col-span-2" />
            <TextField label={t('catalogue.tags')} {...register('tags')} helperText={t('catalogue.tagsHint')} className="sm:col-span-2" />
            <Controller
              control={control}
              name="isLocalSpecial"
              render={({ field }) => <FormControlLabel control={<Switch checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />} label={t('catalogue.localSpecial')} />}
            />
            <Controller
              control={control}
              name="isFestival"
              render={({ field }) => <FormControlLabel control={<Switch checked={!!field.value} onChange={(e) => field.onChange(e.target.checked)} />} label={t('catalogue.festival')} />}
            />
          </CardContent>
        </Card>
        <Card>
          <CardContent>
            <Typography variant="h5" sx={{ mb: 1 }}>
              {t('catalogue.images')}
            </Typography>
            <Controller control={control} name="images" render={({ field }) => <ImageUploader value={field.value} onChange={field.onChange} folder="products" max={8} label={t('catalogue.addImage')} />} />
          </CardContent>
        </Card>
        <Card className="lg:col-span-3">
          <CardContent>
            <Box className="mb-2 flex items-center justify-between gap-2">
              <Typography variant="h5">{t('catalogue.variants')}</Typography>
              <Button startIcon={<AddIcon />} onClick={() => variants.append(emptyVariant())}>
                {t('catalogue.addVariant')}
              </Button>
            </Box>
            {err.variants?.message && <Alert severity="error">{err.variants.message}</Alert>}
            {!isNew && (
              <Typography variant="caption" color="text.secondary" component="p" sx={{ mb: 1 }}>
                {t('catalogue.variantRemoveNote')}
              </Typography>
            )}
            {variants.fields.map((v, i) => {
              const ve = err.variants?.[i];
              return (
                <Box key={v.fieldKey} className="mb-3 grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-8" sx={{ borderBottom: 1, borderColor: 'divider', pb: 2 }}>
                  <TextField size="small" label={t('catalogue.sku')} {...register(`variants.${i}.sku`)} error={!!ve?.sku} helperText={ve?.sku?.message} />
                  <TextField size="small" label={t('catalogue.barcode')} {...register(`variants.${i}.barcode`)} />
                  <TextField size="small" label={t('catalogue.label')} placeholder="500 g" {...register(`variants.${i}.label`)} error={!!ve?.label} helperText={ve?.label?.message} />
                  <Controller
                    control={control}
                    name={`variants.${i}.unit`}
                    render={({ field }) => (
                      <TextField select size="small" label={t('catalogue.unit')} {...field}>
                        {UNITS.map((u) => (
                          <MenuItem key={u} value={u}>
                            {t(`catalogue.units.${u}`)}
                          </MenuItem>
                        ))}
                      </TextField>
                    )}
                  />
                  <TextField size="small" label={t('catalogue.unitValue')} inputMode="decimal" {...register(`variants.${i}.unitValue`)} error={!!ve?.unitValue} helperText={ve?.unitValue?.message} />
                  <TextField
                    size="small"
                    label={t('catalogue.mrp')}
                    inputMode="decimal"
                    {...register(`variants.${i}.mrp`)}
                    error={!!ve?.mrp}
                    helperText={ve?.mrp?.message}
                    slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> } }}
                  />
                  <TextField
                    size="small"
                    label={t('catalogue.basePrice')}
                    inputMode="decimal"
                    {...register(`variants.${i}.base`)}
                    error={!!ve?.base}
                    helperText={ve?.base?.message}
                    slotProps={{ input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> } }}
                  />
                  <Box className="flex items-start justify-end">
                    <IconButton color="error" disabled={variants.fields.length <= 1} onClick={() => variants.remove(i)} aria-label={t('catalogue.removeVariant')}>
                      <DeleteOutlineIcon />
                    </IconButton>
                  </Box>
                </Box>
              );
            })}
          </CardContent>
        </Card>
      </Box>
    </Box>
  );
}
