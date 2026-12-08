import { useState, type ReactNode } from 'react';
import {
  Box,
  Card,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import type { PageMeta } from '@santhe/shared';
import { EmptyState, ErrorState, LoadingSkeleton } from './Feedback';

export interface Column<T> {
  key: string;
  header: string;
  render: (row: T) => ReactNode;
  align?: 'left' | 'right' | 'center';
  sortable?: boolean;
  /** Hidden in the mobile card layout. */
  hideOnMobile?: boolean;
  width?: number | string;
}

export interface DataTableProps<T> {
  columns: Column<T>[];
  rows: T[] | undefined;
  rowKey: (row: T) => string;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  meta?: PageMeta;
  onPageChange?: (page: number, pageSize: number) => void;
  sort?: { key: string; dir: 'asc' | 'desc' };
  onSortChange?: (sort: { key: string; dir: 'asc' | 'desc' }) => void;
  onRowClick?: (row: T) => void;
  emptyTitle?: string;
  emptyBody?: string;
  /** Rendered at the top-right of the card (filters, search). */
  toolbar?: ReactNode;
  dense?: boolean;
}

/**
 * Server-paginated table. On phones it renders each row as a stacked card
 * so ops screens stay usable at 360px without horizontal scrolling.
 */
export function DataTable<T>({
  columns,
  rows,
  rowKey,
  loading,
  error,
  onRetry,
  meta,
  onPageChange,
  sort,
  onSortChange,
  onRowClick,
  emptyTitle = 'No records',
  emptyBody,
  toolbar,
  dense,
}: DataTableProps<T>) {
  const theme = useTheme();
  const mobile = useMediaQuery(theme.breakpoints.down('sm'));
  const [localSort, setLocalSort] = useState(sort);
  const activeSort = sort ?? localSort;

  const body = () => {
    if (error) return <ErrorState error={error} onRetry={onRetry} />;
    if (loading && !rows) return <LoadingSkeleton variant="table" count={6} />;
    if (!rows || rows.length === 0) return <EmptyState title={emptyTitle} body={emptyBody} />;

    if (mobile) {
      return (
        <Stack divider={<Box sx={{ borderTop: 1, borderColor: 'divider' }} />}>
          {rows.map((row) => (
            <Box
              key={rowKey(row)}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              sx={{ p: 2, cursor: onRowClick ? 'pointer' : 'default' }}
              role={onRowClick ? 'button' : undefined}
              tabIndex={onRowClick ? 0 : undefined}
              onKeyDown={(e) => onRowClick && e.key === 'Enter' && onRowClick(row)}
            >
              {columns
                .filter((c) => !c.hideOnMobile)
                .map((c) => (
                  <Box key={c.key} className="flex items-start justify-between gap-3 py-0.5">
                    <Typography variant="caption" color="text.secondary" sx={{ minWidth: 96 }}>
                      {c.header}
                    </Typography>
                    <Box sx={{ textAlign: 'right', fontSize: 14 }}>{c.render(row)}</Box>
                  </Box>
                ))}
            </Box>
          ))}
        </Stack>
      );
    }

    return (
      <TableContainer>
        <Table size={dense ? 'small' : 'medium'}>
          <TableHead>
            <TableRow>
              {columns.map((c) => (
                <TableCell key={c.key} align={c.align} sx={{ width: c.width }}>
                  {c.sortable && onSortChange ? (
                    <TableSortLabel
                      active={activeSort?.key === c.key}
                      direction={activeSort?.key === c.key ? activeSort.dir : 'asc'}
                      onClick={() => {
                        const next = { key: c.key, dir: activeSort?.key === c.key && activeSort.dir === 'asc' ? 'desc' : 'asc' } as const;
                        setLocalSort(next);
                        onSortChange(next);
                      }}
                    >
                      {c.header}
                    </TableSortLabel>
                  ) : (
                    c.header
                  )}
                </TableCell>
              ))}
            </TableRow>
          </TableHead>
          <TableBody sx={{ opacity: loading ? 0.6 : 1, transition: 'opacity .2s' }}>
            {rows.map((row) => (
              <TableRow
                key={rowKey(row)}
                hover={!!onRowClick}
                onClick={onRowClick ? () => onRowClick(row) : undefined}
                sx={{ cursor: onRowClick ? 'pointer' : 'default' }}
              >
                {columns.map((c) => (
                  <TableCell key={c.key} align={c.align}>
                    {c.render(row)}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </TableContainer>
    );
  };

  return (
    <Card>
      {toolbar && <Box className="flex flex-wrap items-center justify-end gap-2 p-3">{toolbar}</Box>}
      {body()}
      {meta && onPageChange && meta.total > 0 && (
        <TablePagination
          component="div"
          count={meta.total}
          page={meta.page - 1}
          rowsPerPage={meta.pageSize}
          rowsPerPageOptions={[10, 20, 50, 100]}
          onPageChange={(_, p) => onPageChange(p + 1, meta.pageSize)}
          onRowsPerPageChange={(e) => onPageChange(1, Number(e.target.value))}
        />
      )}
    </Card>
  );
}
