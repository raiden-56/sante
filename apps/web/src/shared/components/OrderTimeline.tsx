import { Box, Typography } from '@mui/material';
import CheckIcon from '@mui/icons-material/Check';
import CloseIcon from '@mui/icons-material/Close';
import { motion, useReducedMotion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import { ORDER_TIMELINE, type OrderStatus } from '@santhe/shared';

export interface OrderTimelineEntry {
  status: OrderStatus;
  /** ISO timestamp */
  at: string;
  note?: string | null;
}

export interface OrderTimelineProps {
  /** Current order status. */
  status: OrderStatus;
  /** Status history from the API (oldest first). */
  timeline: OrderTimelineEntry[];
  /** Show the free-text notes recorded with each step (e.g. rejection reasons). Default true. */
  showNotes?: boolean;
  /** Horizontal compact variant for list cards (labels hidden except the current one). */
  compact?: boolean;
}

type StepState = 'done' | 'current' | 'pending' | 'failed';

const MotionBox = motion.create(Box);

const time = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit', hour12: true });

/** Builds the visible steps: the happy path, cut short by CANCELLED/REJECTED when that happened. */
export function buildSteps(status: OrderStatus, timeline: OrderTimelineEntry[]) {
  const at = new Map<OrderStatus, OrderTimelineEntry>();
  for (const e of timeline) at.set(e.status, e); // latest wins (rider reassignment can repeat steps)
  const failed = status === 'CANCELLED' || status === 'REJECTED';
  if (failed) {
    const reached = ORDER_TIMELINE.filter((s) => at.has(s));
    const lastIdx = reached.length ? ORDER_TIMELINE.indexOf(reached[reached.length - 1]!) : 0;
    const steps: Array<{ status: OrderStatus; state: StepState; entry?: OrderTimelineEntry }> = ORDER_TIMELINE.slice(0, lastIdx + 1).map((s) => ({
      status: s,
      state: 'done',
      entry: at.get(s),
    }));
    steps.push({ status, state: 'failed', entry: at.get(status) });
    return steps;
  }
  const currentIdx = ORDER_TIMELINE.indexOf(status);
  return ORDER_TIMELINE.map((s, i) => ({
    status: s,
    state: (i < currentIdx || status === 'DELIVERED' ? 'done' : i === currentIdx ? 'current' : 'pending') as StepState,
    entry: at.get(s),
  }));
}

/**
 * Animated order progress: placed → accepted → preparing → packed → rider assigned → picked up →
 * out for delivery → delivered, with timestamps from the status history. Cancelled / rejected
 * orders end in a red terminal step.
 */
export function OrderTimeline({ status, timeline, showNotes = true, compact }: OrderTimelineProps) {
  const { t } = useTranslation('common');
  const reduce = useReducedMotion();
  const steps = buildSteps(status, timeline);

  if (compact) {
    const doneCount = steps.filter((s) => s.state === 'done').length;
    return (
      <Box className="flex items-center gap-1" role="progressbar" aria-valuemin={0} aria-valuemax={steps.length} aria-valuenow={doneCount} aria-label={t(`status.${status}`)}>
        {steps.map((s) => (
          <Box
            key={s.status}
            sx={{
              flex: 1,
              height: 4,
              borderRadius: 1,
              bgcolor: s.state === 'failed' ? 'error.main' : s.state === 'done' ? 'primary.main' : s.state === 'current' ? 'secondary.main' : 'divider',
            }}
          />
        ))}
      </Box>
    );
  }

  return (
    <Box component="ol" sx={{ listStyle: 'none', p: 0, m: 0 }} aria-label={t(`status.${status}`)}>
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        const color = s.state === 'failed' ? 'error.main' : s.state === 'pending' ? 'text.disabled' : 'primary.main';
        return (
          <Box
            component="li"
            key={`${s.status}-${i}`}
            aria-current={s.state === 'current' ? 'step' : undefined}
            data-state={s.state}
            data-testid={`step-${s.status}`}
            className="relative flex gap-3"
            sx={{ pb: last ? 0 : 2 }}
          >
            {!last && (
              <Box aria-hidden sx={{ position: 'absolute', left: 11, top: 26, bottom: 2, width: 2, bgcolor: 'divider', borderRadius: 1, overflow: 'hidden' }}>
                {s.state === 'done' && (
                  <MotionBox
                    initial={reduce ? false : { scaleY: 0 }}
                    animate={{ scaleY: 1 }}
                    transition={{ duration: 0.35, delay: i * 0.06 }}
                    style={{ transformOrigin: 'top' }}
                    sx={{ width: '100%', height: '100%', bgcolor: 'primary.main' }}
                  />
                )}
              </Box>
            )}
            <Box sx={{ position: 'relative', width: 24, height: 24, flexShrink: 0 }}>
              {s.state === 'current' && !reduce && (
                <motion.span
                  aria-hidden
                  initial={{ scale: 1, opacity: 0.45 }}
                  animate={{ scale: 1.9, opacity: 0 }}
                  transition={{ duration: 1.6, repeat: Infinity, ease: 'easeOut' }}
                  style={{ position: 'absolute', inset: 0, borderRadius: '50%', background: '#E07A2E' }}
                />
              )}
              <Box
                sx={{
                  position: 'relative',
                  width: 24,
                  height: 24,
                  borderRadius: '50%',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  color: '#fff',
                  bgcolor: s.state === 'pending' ? 'transparent' : s.state === 'current' ? 'secondary.main' : color,
                  border: s.state === 'pending' ? '2px solid' : 'none',
                  borderColor: 'divider',
                }}
              >
                {s.state === 'done' && <CheckIcon sx={{ fontSize: 16 }} />}
                {s.state === 'failed' && <CloseIcon sx={{ fontSize: 16 }} />}
                {s.state === 'current' && <Box sx={{ width: 8, height: 8, borderRadius: '50%', bgcolor: '#fff' }} />}
              </Box>
            </Box>
            <Box sx={{ minWidth: 0, pt: 0.25 }}>
              <Typography
                variant="body2"
                fontWeight={s.state === 'current' || s.state === 'failed' ? 700 : 500}
                color={s.state === 'pending' ? 'text.secondary' : s.state === 'failed' ? 'error.main' : 'text.primary'}
              >
                {t(`status.${s.status}`)}
              </Typography>
              {s.entry && (
                <Typography variant="caption" color="text.secondary">
                  {time(s.entry.at)}
                  {showNotes && s.entry.note ? ` · ${s.entry.note}` : ''}
                </Typography>
              )}
            </Box>
          </Box>
        );
      })}
    </Box>
  );
}
