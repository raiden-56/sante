import { useEffect, useState, type ReactNode } from 'react';
import { Link as RouterLink, useParams } from 'react-router-dom';
import { Alert, Box, Button, Card, CardContent, Checkbox, FormControlLabel, FormGroup, Link, Typography } from '@mui/material';
import ArrowBackIcon from '@mui/icons-material/ArrowBack';
import { useTranslation } from 'react-i18next';
import { PERMISSIONS, ROLES } from '@santhe/shared';
import { ConfirmationDialog } from '@/shared/components/ConfirmationDialog';
import { DashboardCard } from '@/shared/components/DashboardCard';
import { ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useCan } from '@/shared/components/Guards';
import { useToast } from '@/shared/components/Toast';
import { useAppSelector } from '@/app/store';
import { errorMessage } from '@/shared/api/baseApi';
import { useCoreSetUserRolesMutation, useCoreSetUserStatusMutation, useCoreUserQuery, type UserDetail } from '../api/coreApi';
import { SimpleTable } from '../components/core/Charts';
import { fmtDate, fmtDateTime, formatINR } from '../utils/format';

function Field({ label, value }: { label: string; value: ReactNode }) {
  return (
    <Box className="flex justify-between gap-3 py-0.5">
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body2" component="div" sx={{ textAlign: 'right', fontWeight: 500 }}>
        {value}
      </Typography>
    </Box>
  );
}

function RolesEditor({ user }: { user: UserDetail }) {
  const { t } = useTranslation('admin');
  const toast = useToast();
  const me = useAppSelector((s) => s.auth.user?.id);
  const [roles, setRoles] = useState<string[]>(user.roles);
  useEffect(() => setRoles(user.roles), [user.roles]);
  const [save, { isLoading }] = useCoreSetUserRolesMutation();
  const dirty = roles.slice().sort().join() !== user.roles.slice().sort().join();
  const toggle = (r: string) => setRoles((cur) => (cur.includes(r) ? cur.filter((x) => x !== r) : [...cur, r]));

  return (
    <Card>
      <CardContent>
        <Typography variant="h5" component="h2" sx={{ mb: 1 }}>
          {t('users.rolesTitle')}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          {t('users.rolesHint')}
        </Typography>
        <FormGroup>
          {ROLES.map((r) => (
            <FormControlLabel
              key={r}
              control={<Checkbox checked={roles.includes(r)} onChange={() => toggle(r)} disabled={user.isSystem || (r === 'SUPER_ADMIN' && user.id === me)} />}
              label={t(`core.role.${r}`)}
            />
          ))}
        </FormGroup>
        {roles.length === 0 && <Alert severity="warning">{t('users.atLeastOneRole')}</Alert>}
        <Box className="mt-2 flex gap-2">
          <Button
            variant="contained"
            disabled={!dirty || roles.length === 0 || isLoading}
            onClick={() =>
              save({ id: user.id, roles })
                .unwrap()
                .then(() => toast(t('users.rolesSaved'), 'success'))
                .catch((e: unknown) => toast(errorMessage(e), 'error'))
            }
          >
            {isLoading ? t('common.saving') : t('common.save')}
          </Button>
          {dirty && (
            <Button onClick={() => setRoles(user.roles)} disabled={isLoading}>
              {t('common.cancel')}
            </Button>
          )}
        </Box>
      </CardContent>
    </Card>
  );
}

export default function UserDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { t } = useTranslation('admin');
  const toast = useToast();
  const canRoles = useCan(PERMISSIONS.ROLE_MANAGE);
  const me = useAppSelector((s) => s.auth.user?.id);
  const { data: u, isLoading, error, refetch } = useCoreUserQuery(id!, { skip: !id });
  const [setStatus, statusState] = useCoreSetUserStatusMutation();
  const [confirm, setConfirm] = useState(false);

  if (error) return <ErrorState error={error} onRetry={() => void refetch()} />;
  if (isLoading || !u) return <LoadingSkeleton variant="detail" />;

  const suspending = u.status !== 'SUSPENDED';
  const canChangeStatus = !u.isSystem && u.id !== me;

  return (
    <Box>
      <Button component={RouterLink} to="/admin/users" startIcon={<ArrowBackIcon />} size="small" sx={{ mb: 1 }}>
        {t('nav.users')}
      </Button>
      <PageHeader
        title={u.fullName}
        subtitle={[u.phone, u.email].filter(Boolean).join(' · ')}
        actions={
          canChangeStatus ? (
            <Button variant="outlined" color={suspending ? 'error' : 'primary'} onClick={() => setConfirm(true)}>
              {suspending ? t('common.suspend') : t('common.reactivate')}
            </Button>
          ) : undefined
        }
      />
      {u.isSystem && <Alert severity="info" sx={{ mb: 2 }}>{t('users.systemHint')}</Alert>}
      <Box className="mb-4 grid grid-cols-3 gap-3">
        <DashboardCard label={t('users.orders')} value={u.stats.orders} />
        <DashboardCard label={t('users.sessions')} value={u.stats.activeSessions} />
        <DashboardCard label={t('users.tickets')} value={u.stats.tickets} />
      </Box>
      <Box className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <Card>
          <CardContent>
            <Typography variant="h5" component="h2" sx={{ mb: 1 }}>
              {t('users.account')}
            </Typography>
            <Field label={t('core.status')} value={<StatusChip status={u.status} />} />
            <Field label={t('users.language')} value={u.locale === 'kn' ? 'ಕನ್ನಡ' : 'English'} />
            <Field label={t('users.phoneVerified')} value={u.phoneVerified ? t('common.yes') : t('common.no')} />
            <Field label={t('users.emailVerified')} value={u.emailVerified ? t('common.yes') : t('common.no')} />
            <Field label={t('users.joined')} value={fmtDate(u.createdAt)} />
            <Field label={t('users.lastLogin')} value={fmtDateTime(u.lastLoginAt)} />
            <Typography variant="h6" component="h3" sx={{ mt: 2 }}>
              {t('users.rolesTitle')}
            </Typography>
            {u.roleDetails.map((r) => (
              <Field key={r.code} label={t(`core.role.${r.code}`, { defaultValue: r.name })} value={fmtDate(r.grantedAt)} />
            ))}
          </CardContent>
        </Card>
        {canRoles ? (
          <RolesEditor user={u} />
        ) : (
          <Card>
            <CardContent>
              <Typography variant="body2" color="text.secondary">
                {t('users.noRoleAccess')}
              </Typography>
            </CardContent>
          </Card>
        )}
        {(u.shops.length > 0 || u.warehouses.length > 0 || u.rider) && (
          <Card>
            <CardContent>
              <Typography variant="h5" component="h2" sx={{ mb: 1 }}>
                {t('users.workplaces')}
              </Typography>
              {u.shops.map((s) => (
                <Field
                  key={s.id}
                  label={t('users.shop')}
                  value={
                    <Link component={RouterLink} to={`/admin/shops/${s.id}`}>
                      {s.name} · <StatusChip status={s.status} />
                    </Link>
                  }
                />
              ))}
              {u.warehouses.map((w) => (
                <Field
                  key={w.warehouseId}
                  label={t('users.warehouse')}
                  value={`${w.code} · ${w.position.toLowerCase()}${w.isActive ? '' : ` (${t('common.inactive')})`}`}
                />
              ))}
              {u.rider && (
                <Field
                  label={t('users.rider')}
                  value={
                    <Link component={RouterLink} to={`/admin/riders/${u.id}`}>
                      {u.rider.vehicleNumber} · <StatusChip status={u.rider.status} /> · {formatINR(u.rider.cashInHandPaise)}
                    </Link>
                  }
                />
              )}
            </CardContent>
          </Card>
        )}
        <Card>
          <CardContent>
            <Typography variant="h5" component="h2" sx={{ mb: 1 }}>
              {t('users.recentOrders')}
            </Typography>
            {u.recentOrders.length === 0 ? (
              <Typography variant="body2" color="text.secondary">
                {t('users.noOrders')}
              </Typography>
            ) : (
              <SimpleTable
                head={[t('orders.number'), t('core.status'), t('orders.total')]}
                rows={u.recentOrders.map((o) => [
                  <Link key={o.id} component={RouterLink} to={`/admin/orders?order=${o.id}`}>
                    {o.orderNumber}
                  </Link>,
                  <StatusChip key="s" status={o.status} />,
                  formatINR(o.totalPaise),
                ])}
              />
            )}
          </CardContent>
        </Card>
      </Box>
      <ConfirmationDialog
        open={confirm}
        title={suspending ? t('users.suspendTitle', { name: u.fullName }) : t('users.reactivateTitle', { name: u.fullName })}
        body={suspending ? t('users.suspendBody') : t('users.reactivateBody')}
        destructive={suspending}
        confirmLabel={suspending ? t('common.suspend') : t('common.reactivate')}
        requireReason={{ label: t('common.reason'), minLength: 5 }}
        loading={statusState.isLoading}
        onClose={() => setConfirm(false)}
        onConfirm={(reason) =>
          setStatus({ id: u.id, status: suspending ? 'SUSPENDED' : 'ACTIVE', reason: reason! })
            .unwrap()
            .then(() => {
              toast(suspending ? t('users.suspended') : t('users.reactivated'), 'success');
              setConfirm(false);
            })
            .catch((e: unknown) => toast(errorMessage(e), 'error'))
        }
      />
    </Box>
  );
}
