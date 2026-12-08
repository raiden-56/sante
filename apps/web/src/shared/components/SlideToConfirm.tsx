import { useCallback, useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Box, CircularProgress, Typography, useTheme } from '@mui/material';
import CheckRoundedIcon from '@mui/icons-material/CheckRounded';
import ChevronRightRoundedIcon from '@mui/icons-material/ChevronRightRounded';
import { animate, motion, useMotionValue, useMotionValueEvent, useReducedMotion, useTransform } from 'framer-motion';

export interface SlideToConfirmProps {
  label: string;
  successLabel?: string;
  disabled?: boolean;
  onConfirm: () => Promise<void> | void;
  /** Shown while onConfirm is running. */
  loadingLabel?: string;
  /** Fraction of the track the handle must travel (default 0.9). */
  threshold?: number;
}

const HANDLE = 56;
const PAD = 4;
const KEY_STEP = 10;

type Phase = 'idle' | 'dragging' | 'loading' | 'success';

function buzz(pattern: number | number[]) {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') navigator.vibrate(pattern);
  } catch {
    /* unsupported */
  }
}

/**
 * Deliberate "slide to confirm" for irreversible money actions (payment / cash confirmation).
 * The handle must be dragged at least 90% of the track; anything less springs back.
 * Keyboard: focus the handle, hold ArrowRight (or press End) to complete, Home/Escape to reset.
 * While onConfirm runs a spinner shows; success turns the track green; a thrown error resets it.
 */
export function SlideToConfirm({
  label,
  successLabel,
  disabled,
  onConfirm,
  loadingLabel = 'Please wait…',
  threshold = 0.9,
}: SlideToConfirmProps) {
  const theme = useTheme();
  const reduceMotion = useReducedMotion();
  const trackRef = useRef<HTMLDivElement>(null);
  const [maxX, setMaxX] = useState(0);
  const [phase, setPhase] = useState<Phase>('idle');
  const [pct, setPctState] = useState(0);
  const pctRef = useRef(0);
  const setPct = (v: number) => {
    pctRef.current = v;
    setPctState(v);
  };
  const phaseRef = useRef<Phase>('idle');
  const x = useMotionValue(0);

  const setPhaseBoth = (p: Phase) => {
    phaseRef.current = p;
    setPhase(p);
  };

  // Measure the track (and re-measure on resize / rotation).
  useLayoutEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const measure = () => setMaxX(Math.max(0, el.getBoundingClientRect().width - HANDLE - PAD * 2));
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useMotionValueEvent(x, 'change', (v) => {
    if (maxX > 0 && phaseRef.current === 'dragging') setPct(Math.round(Math.min(1, Math.max(0, v / maxX)) * 100));
  });

  const fillWidth = useTransform(x, (v) => v + HANDLE + PAD * 2);
  const labelOpacity = useTransform(x, (v) => (maxX > 0 ? Math.max(0, 1 - v / (maxX * 0.7)) : 1));

  const moveTo = useCallback(
    (to: number) => {
      if (reduceMotion) {
        x.set(to);
        return;
      }
      void animate(x, to, { type: 'spring', stiffness: 500, damping: 40 });
    },
    [reduceMotion, x],
  );

  const reset = useCallback(() => {
    setPhaseBoth('idle');
    setPct(0);
    moveTo(0);
  }, [moveTo]);

  // Keep the handle in place if the track resizes mid-way (keyboard progress is stored as a percentage).
  useEffect(() => {
    if (phaseRef.current === 'success' || phaseRef.current === 'loading') x.set(maxX);
  }, [maxX, x]);

  const confirm = useCallback(async () => {
    if (disabled || phaseRef.current === 'loading' || phaseRef.current === 'success') return;
    setPhaseBoth('loading');
    setPct(100);
    moveTo(maxX);
    buzz(20);
    try {
      await onConfirm();
      setPhaseBoth('success');
      buzz([30, 40, 60]);
    } catch {
      buzz([80]);
      reset();
    }
  }, [disabled, maxX, moveTo, onConfirm, reset]);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (disabled || phase === 'loading' || phase === 'success') return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
      e.preventDefault();
      const next = Math.min(100, pctRef.current + KEY_STEP);
      setPhaseBoth('dragging');
      setPct(next);
      x.set((next / 100) * maxX);
      if (next >= threshold * 100) void confirm();
      else if (next === KEY_STEP) buzz(10);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
      e.preventDefault();
      const next = Math.max(0, pctRef.current - KEY_STEP);
      setPct(next);
      x.set((next / 100) * maxX);
    } else if (e.key === 'End') {
      e.preventDefault();
      void confirm();
    } else if (e.key === 'Home' || e.key === 'Escape') {
      e.preventDefault();
      reset();
    }
  };

  // Releasing the arrow key before the threshold springs back, exactly like letting go of the handle.
  const onKeyUp = (e: KeyboardEvent<HTMLDivElement>) => {
    if ((e.key === 'ArrowRight' || e.key === 'ArrowUp') && phaseRef.current === 'dragging') reset();
  };

  const success = phase === 'success';
  const loading = phase === 'loading';
  const green = theme.palette.success.main;
  const trackBg = success ? green : theme.palette.mode === 'dark' ? 'rgba(255,255,255,0.08)' : '#EEF5EF';
  const text = success ? successLabel ?? label : loading ? loadingLabel : label;

  return (
    <Box
      ref={trackRef}
      sx={{
        position: 'relative',
        height: HANDLE + PAD * 2,
        borderRadius: 1,
        bgcolor: trackBg,
        border: 1,
        borderColor: success ? green : 'divider',
        overflow: 'hidden',
        userSelect: 'none',
        touchAction: 'pan-y',
        opacity: disabled ? 0.55 : 1,
        transition: 'background-color .25s, border-color .25s, opacity .2s',
      }}
    >
      {/* Fill that follows the handle */}
      {!success && (
        <motion.div
          aria-hidden
          style={{
            position: 'absolute',
            inset: 0,
            width: fillWidth,
            borderRadius: 4,
            background: theme.palette.primary.main,
            opacity: 0.18,
          }}
        />
      )}
      <Box
        aria-live="polite"
        className="pointer-events-none absolute inset-0 flex items-center justify-center gap-1.5"
        sx={{ pl: success ? 0 : `${HANDLE}px`, pr: 2 }}
      >
        {success && <CheckRoundedIcon sx={{ color: '#fff' }} />}
        <motion.span style={{ opacity: success || loading ? 1 : labelOpacity }}>
          <Typography component="span" fontWeight={700} sx={{ color: success ? '#fff' : 'text.primary', fontSize: 15 }}>
            {text}
          </Typography>
        </motion.span>
      </Box>
      {!success && (
        <motion.div
          role="slider"
          tabIndex={0}
          aria-label={label}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          aria-valuetext={loading ? loadingLabel : `${pct}%`}
          aria-disabled={disabled || loading ? true : undefined}
          aria-orientation="horizontal"
          data-phase={phase}
          drag={disabled || loading ? false : 'x'}
          dragConstraints={{ left: 0, right: maxX }}
          dragElastic={0}
          dragMomentum={false}
          whileDrag={reduceMotion ? undefined : { scale: 1.08 }}
          whileTap={disabled || reduceMotion ? undefined : { scale: 1.04 }}
          onDragStart={() => {
            setPhaseBoth('dragging');
            buzz(10);
          }}
          onDragEnd={() => {
            if (maxX > 0 && x.get() >= maxX * threshold) void confirm();
            else reset();
          }}
          onKeyDown={onKeyDown}
          onKeyUp={onKeyUp}
          style={{
            x,
            position: 'absolute',
            top: PAD,
            left: PAD,
            width: HANDLE,
            height: HANDLE,
            borderRadius: 4,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            background: theme.palette.primary.main,
            color: theme.palette.primary.contrastText,
            cursor: disabled ? 'not-allowed' : loading ? 'progress' : 'grab',
            boxShadow: '0 2px 6px rgba(0,0,0,0.18)',
            outlineOffset: 3,
          }}
        >
          {loading ? <CircularProgress size={24} sx={{ color: 'inherit' }} /> : <ChevronRightRoundedIcon sx={{ fontSize: 32 }} />}
        </motion.div>
      )}
    </Box>
  );
}
