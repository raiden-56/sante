import type { ReactNode } from 'react';
import { Box, Card, CardContent, Skeleton, Typography } from '@mui/material';

/** KPI tile: label, value, optional hint/delta and icon. */
export function DashboardCard({
  label,
  value,
  hint,
  icon,
  tone = 'default',
  loading,
  onClick,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  icon?: ReactNode;
  tone?: 'default' | 'warning' | 'error' | 'success';
  loading?: boolean;
  onClick?: () => void;
}) {
  const toneColor = { default: 'primary.main', warning: 'warning.main', error: 'error.main', success: 'success.main' }[tone];
  return (
    <Card
      onClick={onClick}
      sx={{ cursor: onClick ? 'pointer' : 'default', height: '100%', '&:hover': onClick ? { borderColor: 'primary.light' } : undefined }}
      role={onClick ? 'button' : undefined}
      tabIndex={onClick ? 0 : undefined}
    >
      <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
        <Box className="flex items-start justify-between gap-2">
          <Typography variant="body2" color="text.secondary" fontWeight={500}>
            {label}
          </Typography>
          {icon && (
            <Box sx={{ color: toneColor, display: 'flex' }} aria-hidden>
              {icon}
            </Box>
          )}
        </Box>
        <Typography variant="h3" component="p" sx={{ mt: 1, fontFamily: 'Inter, sans-serif', fontWeight: 700, color: tone === 'default' ? 'text.primary' : toneColor }}>
          {loading ? <Skeleton width={80} /> : value}
        </Typography>
        {hint && (
          <Typography variant="caption" color="text.secondary" component="div" sx={{ mt: 0.5 }}>
            {hint}
          </Typography>
        )}
      </CardContent>
    </Card>
  );
}
