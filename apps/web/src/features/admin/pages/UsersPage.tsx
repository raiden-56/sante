import { Box, Chip, Typography } from '@mui/material';
import { useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { ROLES } from '@santhe/shared';
import { DataTable, type Column } from '@/shared/components/DataTable';
import { PageHeader } from '@/shared/components/Feedback';
import { StatusChip } from '@/shared/components/StatusChip';
import { useCoreUsersQuery, type UserRow } from '../api/coreApi';
import { useListParams } from '../hooks/useListParams';
import { FilterSelect, SearchBox } from '../components/core/Filters';
import { fmtDate, fmtDateTime } from '../utils/format';

export default function UsersPage() {
  const { t } = useTranslation('admin');
  const navigate = useNavigate();
  const lp = useListParams();
  const { data, isLoading, isFetching, error, refetch } = useCoreUsersQuery(lp.query(['q', 'role', 'status']));

  const columns: Column<UserRow>[] = [
    {
      key: 'name',
      header: t('users.name'),
      render: (u) => (
        <Box>
          <Typography variant="body2" fontWeight={600}>
            {u.fullName}
            {u.isSystem && <Chip size="small" label={t('users.system')} sx={{ ml: 1, height: 18 }} />}
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {[u.phone, u.email].filter(Boolean).join(' · ') || '–'}
          </Typography>
        </Box>
      ),
    },
    {
      key: 'roles',
      header: t('users.roles'),
      render: (u) => (
        <Box className="flex flex-wrap justify-end gap-0.5 sm:justify-start">
          {u.roles.map((r) => (
            <Chip key={r} size="small" variant="outlined" label={t(`core.role.${r}`, { defaultValue: r })} />
          ))}
        </Box>
      ),
    },
    { key: 'status', header: t('core.status'), render: (u) => <StatusChip status={u.status} /> },
    { key: 'lastLogin', header: t('users.lastLogin'), hideOnMobile: true, render: (u) => fmtDateTime(u.lastLoginAt) },
    { key: 'created', header: t('users.joined'), hideOnMobile: true, render: (u) => fmtDate(u.createdAt) },
  ];

  return (
    <Box>
      <PageHeader title={t('nav.users')} subtitle={t('users.subtitle')} />
      <DataTable
        columns={columns}
        rows={data?.data}
        rowKey={(u) => u.id}
        loading={isLoading || isFetching}
        error={error}
        onRetry={() => void refetch()}
        meta={data?.meta}
        onPageChange={lp.setPage}
        onRowClick={(u) => navigate(`/admin/users/${u.id}`)}
        emptyTitle={t('users.empty')}
        toolbar={
          <Box className="flex flex-wrap items-center gap-2">
            <SearchBox placeholder={t('users.search')} />
            <FilterSelect label={t('users.role')} param="role" options={ROLES.map((r) => ({ value: r, label: t(`core.role.${r}`) }))} />
            <FilterSelect
              label={t('core.status')}
              param="status"
              options={(['ACTIVE', 'SUSPENDED', 'PENDING_VERIFICATION'] as const).map((s) => ({ value: s, label: t(`users.statuses.${s}`) }))}
            />
          </Box>
        }
      />
    </Box>
  );
}
