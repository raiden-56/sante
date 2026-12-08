import { useEffect, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Checkbox,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  FormHelperText,
  MenuItem,
  Stack,
  TextField,
  Typography,
} from '@mui/material';
import AddIcon from '@mui/icons-material/Add';
import { useTranslation } from 'react-i18next';
import { QR_PROVIDERS, merchantQrSchema, type MerchantQrProvider } from '@santhe/shared';
import { errorMessage } from '@/shared/api/baseApi';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { EmptyState, ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { ImageUploader } from '@/shared/components/ImageUploader';
import { useToast } from '@/shared/components/Toast';
import { useWhCreateQrMutation, useWhQrsQuery, useWhUpdateQrMutation } from '../api';
import type { WarehouseQr } from '../types';
import { useWarehouse } from '../WarehouseLayout';

export function QrPage() {
  const { t } = useTranslation('warehouse');
  const toast = useToast();
  const { warehouseId } = useWarehouse();
  const { data, isLoading, error, refetch } = useWhQrsQuery({ warehouseId });
  const [update, { isLoading: updating }] = useWhUpdateQrMutation();
  const [adding, setAdding] = useState(false);
  const [deleting, setDeleting] = useState<WarehouseQr | null>(null);

  const ownership = (q: WarehouseQr) =>
    q.ownershipStatus === 'APPROVED' ? (
      <Chip size="small" color="success" variant="outlined" label={t('qr.approved')} />
    ) : q.ownershipStatus === 'REJECTED' || q.ownershipStatus === 'SUSPENDED' ? (
      <Chip size="small" color="error" variant="outlined" label={t('qr.rejected')} />
    ) : (
      <Chip size="small" color="warning" variant="outlined" label={t('qr.pending')} />
    );

  return (
    <Box>
      <PageHeader
        title={t('qr.title')}
        subtitle={t('qr.subtitle')}
        actions={
          <Button variant="contained" startIcon={<AddIcon />} onClick={() => setAdding(true)}>
            {t('qr.add')}
          </Button>
        }
      />
      {isLoading ? (
        <LoadingSkeleton variant="cards" count={3} />
      ) : error ? (
        <ErrorState error={error} onRetry={() => void refetch()} />
      ) : !data?.length ? (
        <Card>
          <EmptyState title={t('qr.empty')} body={t('qr.emptyBody')} />
        </Card>
      ) : (
        <Box className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {data.map((q) => (
            <Card key={q.id} sx={{ borderColor: q.inUseAtCheckout ? 'primary.main' : undefined, borderWidth: q.inUseAtCheckout ? 2 : 1 }}>
              <Box component="img" src={q.qrImageUrl} alt={q.merchantName} sx={{ width: '100%', height: 200, objectFit: 'contain', bgcolor: 'common.white', p: 1 }} loading="lazy" />
              <CardContent>
                <Typography fontWeight={700}>{q.merchantName}</Typography>
                <Typography variant="body2" color="text.secondary">
                  {t(`qr.providers.${q.provider}`)}
                  {q.upiId ? ` · ${q.upiId}` : ''}
                </Typography>
                <Box className="mt-1 flex flex-wrap gap-1">
                  {ownership(q)}
                  {q.inUseAtCheckout && <Chip size="small" color="primary" label={t('qr.inUse')} />}
                  {!q.isActive && <Chip size="small" variant="outlined" label={t('reports.inactive')} />}
                </Box>
                <Box className="mt-2 flex flex-wrap gap-1">
                  <Button
                    size="small"
                    variant="outlined"
                    disabled={updating}
                    onClick={() =>
                      update({ warehouseId, qrId: q.id, isActive: !q.isActive })
                        .unwrap()
                        .catch((err: unknown) => toast(errorMessage(err), 'error'))
                    }
                  >
                    {q.isActive ? t('qr.deactivate') : t('qr.activate')}
                  </Button>
                  <Button size="small" color="error" onClick={() => setDeleting(q)}>
                    {t('common.delete')}
                  </Button>
                </Box>
              </CardContent>
            </Card>
          ))}
        </Box>
      )}
      <AddQrDialog open={adding} onClose={() => setAdding(false)} />
      <ConfirmationDialog
        open={!!deleting}
        destructive
        loading={updating}
        title={t('qr.deleteTitle')}
        body={t('qr.deleteBody')}
        confirmLabel={t('common.delete')}
        onClose={() => setDeleting(null)}
        onConfirm={() => {
          if (!deleting) return;
          update({ warehouseId, qrId: deleting.id, remove: true })
            .unwrap()
            .then(() => setDeleting(null))
            .catch((err: unknown) => toast(errorMessage(err), 'error'));
        }}
      />
    </Box>
  );
}

function AddQrDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation('warehouse');
  const toast = useToast();
  const { warehouseId } = useWarehouse();
  const [create, { isLoading, error, reset }] = useWhCreateQrMutation();
  const [provider, setProvider] = useState<MerchantQrProvider>('PHONEPE');
  const [merchantName, setMerchantName] = useState('');
  const [upiId, setUpiId] = useState('');
  const [images, setImages] = useState<string[]>([]);
  const [declared, setDeclared] = useState(false);
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});

  useEffect(() => {
    if (!open) return;
    setProvider('PHONEPE');
    setMerchantName('');
    setUpiId('');
    setImages([]);
    setDeclared(false);
    setErrors({});
    reset();
  }, [open, reset]);

  const submit = async () => {
    const parsed = merchantQrSchema.safeParse({ provider, merchantName, upiId: upiId.trim() || null, qrImageUrl: images[0] ?? '', ownershipDeclaration: declared });
    if (!parsed.success) {
      setErrors(parsed.error.flatten().fieldErrors);
      return;
    }
    setErrors({});
    try {
      await create({ warehouseId, ...parsed.data }).unwrap();
      toast(t('qr.created'), 'success');
      onClose();
    } catch {
      /* inline */
    }
  };

  return (
    <Dialog open={open} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t('qr.add')}</DialogTitle>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <TextField select label={t('qr.provider')} value={provider} onChange={(e) => setProvider(e.target.value as MerchantQrProvider)}>
            {QR_PROVIDERS.map((p) => (
              <MenuItem key={p} value={p}>
                {t(`qr.providers.${p}`)}
              </MenuItem>
            ))}
          </TextField>
          <TextField label={t('qr.merchantName')} value={merchantName} onChange={(e) => setMerchantName(e.target.value)} error={!!errors.merchantName} helperText={errors.merchantName?.[0]} />
          <TextField label={t('qr.upiId')} value={upiId} onChange={(e) => setUpiId(e.target.value)} error={!!errors.upiId} helperText={errors.upiId?.[0]} placeholder="santhe.gadag@ybl" />
          <Box>
            <Typography variant="body2" sx={{ mb: 1 }}>
              {t('qr.image')}
            </Typography>
            <ImageUploader value={images} onChange={setImages} folder="qr" max={1} label={t('qr.upload')} error={!!errors.qrImageUrl} helperText={errors.qrImageUrl?.[0]} />
          </Box>
          <Box>
            <FormControlLabel control={<Checkbox checked={declared} onChange={(e) => setDeclared(e.target.checked)} />} label={t('qr.declaration')} sx={{ alignItems: 'flex-start' }} />
            {errors.ownershipDeclaration && <FormHelperText error>{errors.ownershipDeclaration[0]}</FormHelperText>}
          </Box>
          <Alert severity="info">{t('qr.pending')}</Alert>
          {error && <Alert severity="error">{errorMessage(error)}</Alert>}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button variant="contained" disabled={isLoading || !declared} onClick={() => void submit()}>
          {t('common.save')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
