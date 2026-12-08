import { useState } from 'react';
import { useNavigate, useParams, Link as RouterLink } from 'react-router-dom';
import { Controller, useForm, type Resolver } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import type { z } from 'zod';
import { Box, Button, Chip, Dialog, DialogActions, DialogContent, DialogTitle, IconButton, MenuItem, TextField, Tooltip, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import PersonAddAlt1OutlinedIcon from '@mui/icons-material/PersonAddAlt1Outlined';
import PersonRemoveOutlinedIcon from '@mui/icons-material/PersonRemoveOutlined';
import { useTranslation } from 'react-i18next';
import { warehouseStaffSchema } from '@santhe/shared';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { DashboardCard } from '@/shared/components/DashboardCard';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useToast } from '@/shared/components/Toast';
import {
  useOpsAddStaffMutation,
  useOpsDeleteWarehouseMutation,
  useOpsRemoveStaffMutation,
  useOpsWarehouseQuery,
  type StaffRow,
} from '../api/opsApi';
import { fmtDate, formatINR } from '../utils/format';
import { ActiveChip, InfoRow, SectionCard, useRun } from '../components/ops/ui';
import { WarehouseFormDialog } from '../components/ops/WarehouseFormDialog';

type StaffForm = z.infer<typeof warehouseStaffSchema>;
const POSITIONS = ['MANAGER', 'PICKER', 'PACKER', 'DISPATCHER'] as const;

function AddStaffDialog({ warehouseId, open, onClose }: { warehouseId: string; open: boolean; onClose: () => void }) {
  const { t } = useTranslation('admin');
  const toast = useToast();
  const [add, { isLoading }] = useOpsAddStaffMutation();
  const run = useRun();
  const { register, control, handleSubmit, reset, formState } = useForm<StaffForm>({
    resolver: zodResolver(warehouseStaffSchema) as unknown as Resolver<StaffForm>,
    defaultValues: { phone: '', fullName: '', position: 'PICKER' },
  });
  const err = formState.errors;
  const submit = handleSubmit(async (v) => {
    const ok = await run(async () => {
      const staff = await add({ id: warehouseId, ...v }).unwrap();
      if (staff.createdUser) toast(t('warehouses.newAccountCreated'), 'info');
    }, t('warehouses.staffAdded'));
    if (ok) {
      reset();
      onClose();
    }
  });
  return (
    <Dialog open={open} onClose={isLoading ? undefined : onClose} fullWidth maxWidth="xs">
      <DialogTitle>{t('warehouses.addStaff')}</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {t('warehouses.addStaffHelp')}
        </Typography>
        <form id="staff-form" onSubmit={submit} noValidate className="grid gap-3">
          <TextField label={t('warehouses.phone')} inputMode="tel" {...register('phone')} error={!!err.phone} helperText={err.phone?.message} />
          <TextField label={t('warehouses.fullName')} {...register('fullName')} error={!!err.fullName} helperText={err.fullName?.message} />
          <Controller
            control={control}
            name="position"
            render={({ field }) => (
              <TextField select label={t('warehouses.position')} {...field}>
                {POSITIONS.map((p) => (
                  <MenuItem key={p} value={p}>
                    {t(`warehouses.positions.${p}`)}
                  </MenuItem>
                ))}
              </TextField>
            )}
          />
        </form>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onClose} disabled={isLoading}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" form="staff-form" variant="contained" disabled={isLoading}>
          {isLoading ? t('common.saving') : t('warehouses.addStaff')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}

export default function WarehouseDetailPage() {
  const { id = '' } = useParams();
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const { data: w, isLoading, error, refetch } = useOpsWarehouseQuery(id);
  const [removeStaff, rs] = useOpsRemoveStaffMutation();
  const [del, d] = useOpsDeleteWarehouseMutation();
  const run = useRun();
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState<StaffRow | null>(null);
  const [deleting, setDeleting] = useState(false);

  if (isLoading) return <LoadingSkeleton variant="detail" />;
  if (error || !w) return <ErrorState error={error} onRetry={refetch} />;

  const staffCols: Column<StaffRow>[] = [
    { key: 'name', header: t('warehouses.fullName'), render: (s) => <RouterLink to={`/admin/users/${s.userId}`}>{s.fullName}</RouterLink> },
    { key: 'phone', header: t('warehouses.phone'), render: (s) => s.phone ?? '–' },
    { key: 'position', header: t('warehouses.position'), render: (s) => t(`warehouses.positions.${s.position}`, { defaultValue: s.position }) },
    { key: 'status', header: t('common.status'), render: (s) => (s.userStatus === 'SUSPENDED' ? <StatusChip status="SUSPENDED" /> : <ActiveChip active={s.isActive} />) },
    { key: 'since', header: t('warehouses.since'), render: (s) => fmtDate(s.createdAt), hideOnMobile: true },
    {
      key: 'actions',
      header: '',
      align: 'right',
      render: (s) =>
        s.isActive ? (
          <Tooltip title={t('warehouses.removeStaff')}>
            <IconButton size="small" color="error" onClick={() => setRemoving(s)} aria-label={t('warehouses.removeStaff')}>
              <PersonRemoveOutlinedIcon fontSize="small" />
            </IconButton>
          </Tooltip>
        ) : null,
    },
  ];

  return (
    <Box>
      <Button component={RouterLink} to="/admin/warehouses" startIcon={<ArrowBackIcon />} sx={{ mb: 1 }}>
        {t('nav.warehouses')}
      </Button>
      <PageHeader
        title={
          <Box className="flex flex-wrap items-center gap-2">
            {w.name} <ActiveChip active={w.isActive} />
          </Box>
        }
        subtitle={`${w.code} · ${w.addressLine}, ${w.pincode}`}
        actions={
          <>
            <Button variant="outlined" onClick={() => setEditing(true)}>
              {t('common.edit')}
            </Button>
            <Button variant="outlined" color="error" onClick={() => setDeleting(true)}>
              {t('common.delete')}
            </Button>
          </>
        }
      />
      <Box className="mb-4 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <DashboardCard label={t('warehouses.staff')} value={w.staff.filter((s) => s.isActive).length} />
        <DashboardCard label={t('warehouses.lowStock')} value={w.stats.lowStockItems} tone={w.stats.lowStockItems ? 'warning' : 'default'} />
        <DashboardCard label={t('warehouses.deliveredOrders')} value={w.stats.deliveredOrders} />
        <DashboardCard label={t('warehouses.gmv')} value={formatINR(w.stats.gmvPaise)} />
      </Box>
      <Box className="grid gap-3 lg:grid-cols-3">
        <SectionCard title={t('warehouses.details')}>
          <InfoRow label={t('warehouses.zone')}>{w.zone?.name ?? t('common.none')}</InfoRow>
          <InfoRow label={t('warehouses.hours')}>
            {w.openingTime}–{w.closingTime}
          </InfoRow>
          <InfoRow label={t('warehouses.radius')}>{w.serviceRadiusKm} km</InfoRow>
          <InfoRow label={t('warehouses.capacity')}>{w.maxOrdersPerHour}</InfoRow>
          <InfoRow label={t('warehouses.pickMinutes')}>{w.avgPickMinutes}</InfoRow>
          <InfoRow label={t('warehouses.coordinates')}>
            {w.lat.toFixed(4)}, {w.lng.toFixed(4)}
          </InfoRow>
          <Typography variant="h6" sx={{ mt: 2, mb: 1 }}>
            {t('warehouses.paymentQrs')}
          </Typography>
          {w.merchantQrs.length === 0 ? (
            <Typography variant="body2" color="text.secondary">
              {t('shops.noQrs')}
            </Typography>
          ) : (
            w.merchantQrs.map((q) => (
              <Box key={q.id} className="flex items-center justify-between gap-2 py-1">
                <Typography variant="body2">{q.merchantName}</Typography>
                <Box className="flex gap-1">
                  <StatusChip status={q.ownershipStatus} />
                  {!q.isActive && <Chip size="small" label={t('common.inactive')} />}
                </Box>
              </Box>
            ))
          )}
        </SectionCard>
        <Box className="lg:col-span-2">
          <SectionCard
            title={t('warehouses.team')}
            actions={
              <Button startIcon={<PersonAddAlt1OutlinedIcon />} onClick={() => setAdding(true)}>
                {t('warehouses.addStaff')}
              </Button>
            }
          >
            <DataTable columns={staffCols} rows={w.staff} rowKey={(s) => s.id} emptyTitle={t('warehouses.noStaff')} dense />
          </SectionCard>
        </Box>
      </Box>

      <WarehouseFormDialog open={editing} onClose={() => setEditing(false)} initial={{ ...w, zoneId: w.zone?.id ?? null }} />
      <AddStaffDialog warehouseId={id} open={adding} onClose={() => setAdding(false)} />
      <ConfirmationDialog
        open={!!removing}
        title={t('warehouses.removeStaffTitle', { name: removing?.fullName ?? '' })}
        body={t('warehouses.removeStaffBody')}
        confirmLabel={t('warehouses.removeStaff')}
        destructive
        requireReason={{ label: t('common.reason'), minLength: 5 }}
        loading={rs.isLoading}
        onConfirm={(reason) =>
          removing && void run(() => removeStaff({ id, staffId: removing.id, reason: reason! }).unwrap(), t('warehouses.staffRemoved')).then((ok) => ok && setRemoving(null))
        }
        onClose={() => setRemoving(null)}
      />
      <ConfirmationDialog
        open={deleting}
        title={t('warehouses.deleteTitle', { name: w.name })}
        body={t('warehouses.deleteBody')}
        confirmLabel={t('common.delete')}
        destructive
        requireReason={{ label: t('common.reason'), minLength: 5 }}
        loading={d.isLoading}
        onConfirm={(reason) =>
          void run(() => del({ id, reason: reason! }).unwrap(), t('warehouses.deleted')).then((ok) => {
            if (ok) navigate('/admin/warehouses');
          })
        }
        onClose={() => setDeleting(false)}
      />
    </Box>
  );
}
