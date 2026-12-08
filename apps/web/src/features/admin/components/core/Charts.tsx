import { useState, type ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Box,
  Card,
  CardContent,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import ShowChartIcon from '@mui/icons-material/ShowChart';
import TableRowsOutlinedIcon from '@mui/icons-material/TableRowsOutlined';
import { useTranslation } from 'react-i18next';
import { EmptyState, LoadingSkeleton } from '@/shared/components/Feedback';
import { niceMax, seriesSummary, shortLabel, useChartTheme, type ChartTheme } from '../../utils/chartTheme';

export interface SeriesDef {
  key: string;
  name: string;
}

/**
 * Card around a chart with a chart/table toggle (the table is the accessible and print alternative).
 * The plot is exposed as role="img" with a one-sentence summary as its name.
 */
export function ChartCard({
  title,
  subtitle,
  summary,
  loading,
  empty,
  chart,
  table,
  height = 260,
  action,
}: {
  title: string;
  subtitle?: string;
  summary: string;
  loading?: boolean;
  empty?: boolean;
  chart: ReactNode;
  table: ReactNode;
  height?: number;
  action?: ReactNode;
}) {
  const { t } = useTranslation('admin');
  const [view, setView] = useState<'chart' | 'table'>('chart');
  return (
    <Card sx={{ height: '100%' }}>
      <CardContent sx={{ p: 2, '&:last-child': { pb: 2 } }}>
        <Box className="mb-2 flex items-start justify-between gap-2">
          <Box sx={{ minWidth: 0 }}>
            <Typography variant="h5" component="h2">
              {title}
            </Typography>
            {subtitle && (
              <Typography variant="caption" color="text.secondary">
                {subtitle}
              </Typography>
            )}
          </Box>
          <Box className="flex items-center gap-1">
            {action}
            <ToggleButtonGroup size="small" exclusive value={view} onChange={(_, v) => v && setView(v)} aria-label={t('charts.view')}>
              <ToggleButton value="chart" aria-label={t('charts.showChart')}>
                <ShowChartIcon fontSize="small" />
              </ToggleButton>
              <ToggleButton value="table" aria-label={t('charts.showTable')}>
                <TableRowsOutlinedIcon fontSize="small" />
              </ToggleButton>
            </ToggleButtonGroup>
          </Box>
        </Box>
        {loading ? (
          <LoadingSkeleton variant="table" count={3} />
        ) : empty ? (
          <EmptyState title={t('charts.noData')} body={t('charts.noDataBody')} />
        ) : view === 'chart' ? (
          <Box role="img" aria-label={summary} sx={{ width: '100%', height }}>
            {chart}
          </Box>
        ) : (
          <Box sx={{ maxHeight: height + 40, overflow: 'auto' }}>{table}</Box>
        )}
      </CardContent>
    </Card>
  );
}

/** Compact table used as the alternative view of a chart. */
export function SimpleTable({ head, rows, align }: { head: string[]; rows: ReactNode[][]; align?: Array<'left' | 'right'> }) {
  return (
    <TableContainer>
      <Table size="small">
        <TableHead>
          <TableRow>
            {head.map((h, i) => (
              <TableCell key={h} align={align?.[i] ?? (i === 0 ? 'left' : 'right')}>
                {h}
              </TableCell>
            ))}
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((r, i) => (
            <TableRow key={i}>
              {r.map((c, j) => (
                <TableCell key={j} align={align?.[j] ?? (j === 0 ? 'left' : 'right')}>
                  {c}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  );
}

function tooltipStyle(ct: ChartTheme) {
  return {
    contentStyle: { background: ct.tooltipBg, border: `1px solid ${ct.tooltipBorder}`, borderRadius: 4, color: ct.text, fontSize: 12 },
    labelStyle: { color: ct.text, fontWeight: 600 },
    itemStyle: { color: ct.text },
    cursor: { stroke: ct.grid, strokeWidth: 1, fill: ct.grid, fillOpacity: 0.3 },
  };
}

function axisProps(ct: ChartTheme) {
  return { stroke: ct.grid, tick: { fill: ct.axisText, fontSize: 11 }, tickLine: false };
}

/** Line chart over a category/time axis. 2px lines, end dots, hairline grid, legend only for ≥ 2 series. */
export function TrendLineChart<T extends object>({
  data,
  xKey,
  series,
  format,
  axisFormat,
}: {
  data: T[];
  xKey: string;
  series: SeriesDef[];
  format: (v: number) => string;
  axisFormat?: (v: number) => string;
}) {
  const ct = useChartTheme();
  const max = Math.max(0, ...data.flatMap((d) => series.map((s) => Number((d as Record<string, unknown>)[s.key] ?? 0))));
  return (
    <ResponsiveContainer width="100%" height="100%">
      <LineChart data={data} margin={{ top: 8, right: 12, left: 0, bottom: 0 }}>
        <CartesianGrid stroke={ct.grid} vertical={false} />
        <XAxis dataKey={xKey} {...axisProps(ct)} tickFormatter={(v: string) => shortLabel(String(v))} minTickGap={16} />
        <YAxis {...axisProps(ct)} axisLine={false} width={56} domain={[0, niceMax(max)]} tickFormatter={(v: number) => (axisFormat ?? format)(v)} />
        <Tooltip {...tooltipStyle(ct)} labelFormatter={(l) => shortLabel(String(l))} formatter={(v) => format(Number(v))} />
        {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: ct.text }}>{v}</span>} />}
        {series.map((s, i) => (
          <Line
            key={s.key}
            type="monotone"
            dataKey={s.key}
            name={s.name}
            stroke={ct.series[i % 2]}
            strokeWidth={2}
            strokeLinecap="round"
            strokeLinejoin="round"
            dot={false}
            activeDot={{ r: 5, stroke: ct.surface, strokeWidth: 2 }}
            isAnimationActive={false}
          />
        ))}
      </LineChart>
    </ResponsiveContainer>
  );
}

/** Column / bar chart. Bars ≤ 24px, 4px rounded data-end, one colour for a single series. */
export function BarsChart<T extends object>({
  data,
  xKey,
  series,
  format,
  axisFormat,
  horizontal,
}: {
  data: T[];
  xKey: string;
  series: SeriesDef[];
  format: (v: number) => string;
  axisFormat?: (v: number) => string;
  horizontal?: boolean;
}) {
  const ct = useChartTheme();
  const max = Math.max(0, ...data.flatMap((d) => series.map((s) => Number((d as Record<string, unknown>)[s.key] ?? 0))));
  const valueAxis = {
    ...axisProps(ct),
    axisLine: false,
    domain: [0, niceMax(max)] as [number, number],
    tickFormatter: (v: number) => (axisFormat ?? format)(v),
  };
  const catAxis = { ...axisProps(ct), dataKey: xKey, tickFormatter: (v: string) => shortLabel(String(v)) };
  return (
    <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout={horizontal ? 'vertical' : 'horizontal'} margin={{ top: 8, right: 16, left: 0, bottom: 0 }} barGap={2} barCategoryGap="25%">
        <CartesianGrid stroke={ct.grid} vertical={!!horizontal} horizontal={!horizontal} />
        {horizontal ? (
          <>
            <XAxis type="number" {...valueAxis} />
            <YAxis type="category" {...catAxis} width={110} interval={0} />
          </>
        ) : (
          <>
            <XAxis {...catAxis} minTickGap={8} />
            <YAxis {...valueAxis} width={56} />
          </>
        )}
        <Tooltip {...tooltipStyle(ct)} labelFormatter={(l) => shortLabel(String(l))} formatter={(v) => format(Number(v))} />
        {series.length > 1 && <Legend wrapperStyle={{ fontSize: 12 }} formatter={(v) => <span style={{ color: ct.text }}>{v}</span>} />}
        {series.map((s, i) => (
          <Bar
            key={s.key}
            dataKey={s.key}
            name={s.name}
            fill={ct.series[i % 2]}
            maxBarSize={24}
            radius={horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]}
            isAnimationActive={false}
          />
        ))}
      </BarChart>
    </ResponsiveContainer>
  );
}

export { seriesSummary };
