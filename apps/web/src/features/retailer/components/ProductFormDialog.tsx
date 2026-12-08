import { useEffect, useState } from 'react';
import { Controller, useFieldArray, useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  IconButton,
  MenuItem,
  TextField,
  Typography,
  useMediaQuery,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import AddIcon from '@mui/icons-material/Add';
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutline';
import { useTranslation } from 'react-i18next';
import { UNITS, productSchema, type ProductInput } from '@santhe/shared';
import { errorMessage, fieldErrors } from '@/shared/api/baseApi';
import { ImageUploader } from '@/shared/components/ImageUploader';
import { useToast } from '@/shared/components/Toast';
import { useRetailerBrandsQuery, useRetailerCategoriesQuery, useRetailerCreateProductMutation, useRetailerUpdateProductMutation } from '../api';
import type { OwnProductDTO } from '../types';
import { RupeeField } from './MoneyFields';

type Form = z.input<typeof productSchema>;

const emptyVariant = (): Form['variants'][number] => ({ sku: '', barcode: null, label: '', unit: 'PIECE', unitValue: 1, mrpPaise: NaN, basePricePaise: NaN });

function toForm(p: OwnProductDTO | null): Form {
  if (!p) {
    return { name: '', nameKn: '', description: '', descriptionKn: '', categoryId: '', brandId: null, images: [], tags: [], isLocalSpecial: false, isFestival: false, variants: [emptyVariant()] };
  }
  return {
    name: p.name,
    nameKn: p.nameKn ?? '',
    description: p.description ?? '',
    descriptionKn: p.descriptionKn ?? '',
    categoryId: p.categoryId,
    brandId: p.brandId,
    images: p.images,
    tags: p.tags,
    isLocalSpecial: p.isLocalSpecial,
    isFestival: p.isFestival,
    variants: p.variants.map((v) => ({
      id: v.id,
      sku: v.sku,
      barcode: v.barcode,
      label: v.label,
      unit: v.unit as Form['variants'][number]['unit'],
      unitValue: v.unitValue,
      mrpPaise: v.mrpPaise,
      basePricePaise: v.basePricePaise,
    })),
  };
}

/** Create or edit a product the shop owns (productSchema), with variants and photos. */
export function ProductFormDialog({ shopId, open, product, onClose }: { shopId: string; open: boolean; product: OwnProductDTO | null; onClose: () => void }) {
  const { t } = useTranslation('retailer');
  const theme = useTheme();
  const fullScreen = useMediaQuery(theme.breakpoints.down('sm'));
  const toast = useToast();
  const categories = useRetailerCategoriesQuery(undefined, { skip: !open });
  const brands = useRetailerBrandsQuery(undefined, { skip: !open });
  const [create, createState] = useRetailerCreateProductMutation();
  const [update, updateState] = useRetailerUpdateProductMutation();
  const busy = createState.isLoading || updateState.isLoading;
  const [serverError, setServerError] = useState<string | null>(null);
  const [tagsText, setTagsText] = useState('');

  const { control, handleSubmit, reset, setError, setValue, formState } = useForm<Form>({ resolver: zodResolver(productSchema), defaultValues: toForm(null) });
  const variants = useFieldArray({ control, name: 'variants' });

  useEffect(() => {
    if (open) {
      const f = toForm(product);
      reset(f);
      setTagsText((f.tags ?? []).join(', '));
      setServerError(null);
    }
  }, [open, product, reset]);

  const e = formState.errors;
  const ve = (i: number, k: keyof Form['variants'][number]) => !!e.variants?.[i]?.[k];

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    const body = values as unknown as ProductInput;
    try {
      if (product) await update({ shopId, productId: product.id, body }).unwrap();
      else await create({ shopId, body }).unwrap();
      toast(product ? t('productForm.saved') : t('productForm.created'), 'success');
      onClose();
    } catch (err) {
      const fe = fieldErrors(err);
      for (const [k, msgs] of Object.entries(fe)) setError(k as keyof Form, { message: msgs[0] });
      setServerError(errorMessage(err));
    }
  });

  return (
    <Dialog open={open} onClose={busy ? undefined : onClose} fullWidth maxWidth="md" fullScreen={fullScreen}>
      <DialogTitle>{product ? t('productForm.editTitle') : t('productForm.createTitle')}</DialogTitle>
      <DialogContent sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: '8px !important' }}>
        <Box className="grid gap-3 sm:grid-cols-2">
          <Controller name="name" control={control} render={({ field }) => <TextField {...field} required label={t('productForm.name')} error={!!e.name} helperText={e.name?.message} />} />
          <Controller name="nameKn" control={control} render={({ field }) => <TextField {...field} value={field.value ?? ''} label={t('productForm.nameKn')} lang="kn" />} />
        </Box>
        <Box className="grid gap-3 sm:grid-cols-2">
          <Controller
            name="categoryId"
            control={control}
            render={({ field }) => (
              <TextField
                {...field}
                select
                required
                label={t('productForm.category')}
                error={!!e.categoryId || !!categories.error}
                helperText={categories.error ? t('productForm.categoriesError') : e.categoryId ? t('productForm.categoryRequired') : ' '}
                disabled={categories.isLoading}
              >
                {(categories.data ?? []).map((c) => (
                  <MenuItem key={c.id} value={c.id}>
                    {c.name}
                    {c.nameKn ? ` · ${c.nameKn}` : ''}
                  </MenuItem>
                ))}
                {!categories.data?.length && (
                  <MenuItem value="" disabled>
                    {categories.isLoading ? t('common.loading') : t('productForm.noCategories')}
                  </MenuItem>
                )}
              </TextField>
            )}
          />
          <Controller
            name="brandId"
            control={control}
            render={({ field }) => (
              <TextField {...field} select value={field.value ?? ''} onChange={(ev) => field.onChange(ev.target.value || null)} label={t('productForm.brand')} helperText={brands.error ? t('productForm.brandsError') : ' '}>
                <MenuItem value="">{t('productForm.noBrand')}</MenuItem>
                {(brands.data ?? []).map((b) => (
                  <MenuItem key={b.id} value={b.id}>
                    {b.name}
                  </MenuItem>
                ))}
              </TextField>
            )}
          />
        </Box>
        <Controller name="description" control={control} render={({ field }) => <TextField {...field} value={field.value ?? ''} multiline minRows={2} label={t('productForm.description')} />} />
        <Controller name="descriptionKn" control={control} render={({ field }) => <TextField {...field} value={field.value ?? ''} multiline minRows={2} label={t('productForm.descriptionKn')} lang="kn" />} />
        <TextField
          label={t('productForm.tags')}
          helperText={t('productForm.tagsHint')}
          value={tagsText}
          onChange={(ev) => {
            setTagsText(ev.target.value);
            setValue(
              'tags',
              ev.target.value
                .split(',')
                .map((s) => s.trim())
                .filter(Boolean)
                .slice(0, 20),
            );
          }}
        />
        <Box className="flex flex-wrap gap-4">
          <Controller name="isLocalSpecial" control={control} render={({ field }) => <FormControlLabel control={<Checkbox checked={!!field.value} onChange={(ev) => field.onChange(ev.target.checked)} />} label={t('productForm.localSpecial')} />} />
          <Controller name="isFestival" control={control} render={({ field }) => <FormControlLabel control={<Checkbox checked={!!field.value} onChange={(ev) => field.onChange(ev.target.checked)} />} label={t('productForm.festival')} />} />
        </Box>
        <Box>
          <Typography variant="body2" fontWeight={600} sx={{ mb: 1 }}>
            {t('productForm.images')}
          </Typography>
          <Controller name="images" control={control} render={({ field }) => <ImageUploader value={field.value ?? []} onChange={field.onChange} folder="products" max={8} label={t('productForm.addImage')} />} />
        </Box>

        <Typography variant="h5">{t('productForm.variants')}</Typography>
        {typeof e.variants?.message === 'string' && <Alert severity="error">{e.variants.message}</Alert>}
        {variants.fields.map((f, i) => (
          <Card key={f.id} variant="outlined">
            <CardContent sx={{ display: 'flex', flexDirection: 'column', gap: 1.5 }}>
              <Box className="flex items-center justify-between">
                <Typography fontWeight={600}>{t('productForm.variantN', { n: i + 1 })}</Typography>
                <IconButton aria-label={t('productForm.removeVariant')} onClick={() => variants.remove(i)} disabled={variants.fields.length === 1}>
                  <DeleteOutlineIcon />
                </IconButton>
              </Box>
              <Box className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <Controller name={`variants.${i}.label`} control={control} render={({ field }) => <TextField {...field} label={t('productForm.label')} placeholder="500 g" error={ve(i, 'label')} />} />
                <Controller
                  name={`variants.${i}.unit`}
                  control={control}
                  render={({ field }) => (
                    <TextField {...field} select label={t('productForm.unit')} error={ve(i, 'unit')}>
                      {UNITS.map((u) => (
                        <MenuItem key={u} value={u}>
                          {t(`units.${u}`)}
                        </MenuItem>
                      ))}
                    </TextField>
                  )}
                />
                <Controller
                  name={`variants.${i}.unitValue`}
                  control={control}
                  render={({ field }) => (
                    <TextField
                      {...field}
                      type="number"
                      value={Number.isFinite(field.value) ? field.value : ''}
                      onChange={(ev) => field.onChange(ev.target.value === '' ? NaN : Number(ev.target.value))}
                      label={t('productForm.unitValue')}
                      error={ve(i, 'unitValue')}
                      slotProps={{ htmlInput: { min: 0, step: 'any' } }}
                    />
                  )}
                />
                <Controller name={`variants.${i}.sku`} control={control} render={({ field }) => <TextField {...field} label={t('productForm.sku')} error={ve(i, 'sku')} />} />
                <Controller name={`variants.${i}.barcode`} control={control} render={({ field }) => <TextField {...field} value={field.value ?? ''} onChange={(ev) => field.onChange(ev.target.value || null)} label={t('productForm.barcode')} />} />
                <Controller name={`variants.${i}.mrpPaise`} control={control} render={({ field }) => <RupeeField label={t('productForm.mrp')} value={field.value} onChange={field.onChange} error={ve(i, 'mrpPaise')} />} />
                <Controller name={`variants.${i}.basePricePaise`} control={control} render={({ field }) => <RupeeField label={t('productForm.basePrice')} value={field.value} onChange={field.onChange} error={ve(i, 'basePricePaise')} />} />
              </Box>
              {e.variants?.[i] && (
                <Typography variant="caption" color="error">
                  {t('productForm.variantInvalid')}
                </Typography>
              )}
            </CardContent>
          </Card>
        ))}
        <Button startIcon={<AddIcon />} variant="outlined" onClick={() => variants.append(emptyVariant())} sx={{ alignSelf: 'flex-start' }}>
          {t('productForm.addVariant')}
        </Button>
        {serverError && <Alert severity="error">{serverError}</Alert>}
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={busy}>
          {t('common.cancel')}
        </Button>
        <Button variant="contained" onClick={() => void onSubmit()} disabled={busy}>
          {busy ? t('common.saving') : t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
