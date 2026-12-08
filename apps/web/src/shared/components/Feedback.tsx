import type { ReactNode } from 'react';
import { Alert, Box, Button, Card, CardContent, Skeleton, Stack, Typography } from '@mui/material';
import InboxOutlinedIcon from '@mui/icons-material/InboxOutlined';
import { errorMessage } from '@/shared/api/baseApi';

/** Empty state with an optional call to action. */
export function EmptyState({ title, body, icon, action }: { title: string; body?: string; icon?: ReactNode; action?: ReactNode }) {
  return (
    <Box className="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center" role="status">
      <Box sx={{ color: 'primary.main', opacity: 0.8, fontSize: 48, lineHeight: 1 }} aria-hidden>
        {icon ?? <InboxOutlinedIcon fontSize="inherit" />}
      </Box>
      <Typography variant="h5">{title}</Typography>
      {body && (
        <Typography color="text.secondary" variant="body2" sx={{ maxWidth: 360 }}>
          {body}
        </Typography>
      )}
      {action && <Box sx={{ mt: 1 }}>{action}</Box>}
    </Box>
  );
}

/** Error state for failed queries, with retry. */
export function ErrorState({ error, onRetry, title = 'Could not load this' }: { error: unknown; onRetry?: () => void; title?: string }) {
  return (
    <Alert
      severity="error"
      variant="outlined"
      action={
        onRetry ? (
          <Button color="inherit" size="small" onClick={onRetry}>
            Retry
          </Button>
        ) : undefined
      }
      sx={{ my: 2 }}
    >
      <strong>{title}.</strong> {errorMessage(error)}
    </Alert>
  );
}

/** Loading placeholders shaped like the content they replace. */
export function LoadingSkeleton({ variant = 'list', count = 4 }: { variant?: 'list' | 'cards' | 'detail' | 'table'; count?: number }) {
  if (variant === 'cards') {
    return (
      <Box className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5" aria-busy="true" aria-label="Loading">
        {Array.from({ length: count }).map((_, i) => (
          <Card key={i}>
            <Skeleton variant="rectangular" height={120} />
            <CardContent>
              <Skeleton width="80%" />
              <Skeleton width="40%" />
            </CardContent>
          </Card>
        ))}
      </Box>
    );
  }
  if (variant === 'detail') {
    return (
      <Stack spacing={2} aria-busy="true" aria-label="Loading">
        <Skeleton variant="rectangular" height={240} sx={{ borderRadius: 1 }} />
        <Skeleton width="60%" height={36} />
        <Skeleton width="30%" />
        <Skeleton variant="rectangular" height={100} sx={{ borderRadius: 1 }} />
      </Stack>
    );
  }
  if (variant === 'table') {
    return (
      <Stack spacing={1} aria-busy="true" aria-label="Loading">
        <Skeleton height={40} />
        {Array.from({ length: count }).map((_, i) => (
          <Skeleton key={i} height={52} />
        ))}
      </Stack>
    );
  }
  return (
    <Stack spacing={1.5} aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }).map((_, i) => (
        <Skeleton key={i} variant="rectangular" height={72} sx={{ borderRadius: 1 }} />
      ))}
    </Stack>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: ReactNode; subtitle?: ReactNode; actions?: ReactNode }) {
  return (
    <Box className="mb-4 flex flex-wrap items-end justify-between gap-3">
      <Box>
        <Typography variant="h2" component="h1">
          {title}
        </Typography>
        {subtitle && (
          <Typography color="text.secondary" variant="body2" sx={{ mt: 0.5 }}>
            {subtitle}
          </Typography>
        )}
      </Box>
      {actions && <Box className="flex flex-wrap gap-2">{actions}</Box>}
    </Box>
  );
}
