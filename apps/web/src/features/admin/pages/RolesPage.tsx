import { useEffect, useMemo, useState } from 'react';
import {
  Accordion,
  AccordionDetails,
  AccordionSummary,
  Alert,
  Box,
  Button,
  Checkbox,
  Chip,
  FormControlLabel,
  Tooltip,
  Typography,
} from '@mui/material';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useTranslation } from 'react-i18next';
import { EmptyState, ErrorState, LoadingSkeleton, PageHeader } from '@/shared/components/Feedback';
import { useToast } from '@/shared/components/Toast';
import { errorMessage } from '@/shared/api/baseApi';
import { useCorePermissionsQuery, useCoreRolesQuery, useCoreSetRolePermissionsMutation, type PermissionRow, type RoleRow } from '../api/coreApi';
import { actionLabel, groupPermissions, sameSet } from '../components/core/permissionGroups';

function RoleEditor({ role, permissions }: { role: RoleRow; permissions: PermissionRow[] }) {
  const { t } = useTranslation('admin');
  const toast = useToast();
  const [selected, setSelected] = useState<string[]>(role.permissions);
  useEffect(() => setSelected(role.permissions), [role.permissions]);
  const [save, { isLoading }] = useCoreSetRolePermissionsMutation();
  const groups = useMemo(() => groupPermissions(permissions.map((p) => p.code)), [permissions]);
  const desc = useMemo(() => new Map(permissions.map((p) => [p.code, p.description])), [permissions]);
  const dirty = !sameSet(selected, role.permissions);
  const locked = role.immutable;
  const toggle = (c: string) => setSelected((cur) => (cur.includes(c) ? cur.filter((x) => x !== c) : [...cur, c]));

  return (
    <Box>
      {locked && (
        <Alert severity="info" icon={<LockOutlinedIcon />} sx={{ mb: 2 }}>
          {t('roles.immutable')}
        </Alert>
      )}
      <Box className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {groups.map((g) => (
          <Box key={g.resource} component="fieldset" sx={{ border: 1, borderColor: 'divider', borderRadius: 1, p: 1.5, m: 0 }}>
            <Typography component="legend" variant="body2" fontWeight={700} sx={{ px: 0.5 }}>
              {g.resource}
            </Typography>
            {g.codes.map((c) => (
              <Tooltip key={c} title={desc.get(c) ?? c} placement="top-start">
                <FormControlLabel
                  sx={{ display: 'flex' }}
                  control={<Checkbox size="small" checked={locked || selected.includes(c)} onChange={() => toggle(c)} disabled={locked || isLoading} />}
                  label={<Typography variant="body2">{actionLabel(c)}</Typography>}
                />
              </Tooltip>
            ))}
          </Box>
        ))}
      </Box>
      {!locked && (
        <Box className="mt-3 flex gap-2">
          <Button
            variant="contained"
            disabled={!dirty || isLoading}
            onClick={() =>
              save({ id: role.id, permissions: selected })
                .unwrap()
                .then(() => toast(t('roles.saved', { role: role.name }), 'success'))
                .catch((e: unknown) => toast(errorMessage(e), 'error'))
            }
          >
            {isLoading ? t('common.saving') : t('common.save')}
          </Button>
          {dirty && (
            <Button onClick={() => setSelected(role.permissions)} disabled={isLoading}>
              {t('common.cancel')}
            </Button>
          )}
        </Box>
      )}
    </Box>
  );
}

export default function RolesPage() {
  const { t } = useTranslation('admin');
  const roles = useCoreRolesQuery();
  const perms = useCorePermissionsQuery();
  const [open, setOpen] = useState<string | false>(false);

  return (
    <Box>
      <PageHeader title={t('nav.roles')} subtitle={t('roles.subtitle')} />
      <Alert severity="warning" variant="outlined" sx={{ mb: 2 }}>
        {t('roles.warning')}
      </Alert>
      {roles.error || perms.error ? (
        <ErrorState
          error={roles.error ?? perms.error}
          onRetry={() => {
            void roles.refetch();
            void perms.refetch();
          }}
        />
      ) : roles.isLoading || perms.isLoading ? (
        <LoadingSkeleton variant="list" />
      ) : !roles.data?.length ? (
        <EmptyState title={t('roles.empty')} />
      ) : (
        roles.data.map((r) => (
          <Accordion key={r.id} expanded={open === r.id} onChange={(_, e) => setOpen(e ? r.id : false)} disableGutters>
            <AccordionSummary expandIcon={<ExpandMoreIcon />}>
              <Box className="flex flex-wrap items-center gap-2">
                <Typography fontWeight={600}>{t(`core.role.${r.code}`, { defaultValue: r.name })}</Typography>
                <Chip size="small" variant="outlined" label={t('roles.users', { count: r.userCount })} />
                <Chip size="small" variant="outlined" label={t('roles.permissionCount', { count: r.immutable ? perms.data?.length ?? r.permissions.length : r.permissions.length })} />
                {r.immutable && <LockOutlinedIcon fontSize="small" color="action" aria-label={t('roles.locked')} />}
              </Box>
            </AccordionSummary>
            <AccordionDetails>
              {r.description && (
                <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
                  {r.description}
                </Typography>
              )}
              <RoleEditor role={r} permissions={perms.data ?? []} />
            </AccordionDetails>
          </Accordion>
        ))
      )}
    </Box>
  );
}
