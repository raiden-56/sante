import type { ReactNode } from 'react';
import { Box, Button, Card, CardContent, Stack, Step, StepLabel, Stepper, Typography } from '@mui/material';
import NavigationRoundedIcon from '@mui/icons-material/NavigationRounded';
import MapOutlinedIcon from '@mui/icons-material/MapOutlined';
import PhoneRoundedIcon from '@mui/icons-material/PhoneRounded';
import { motion, useReducedMotion } from 'framer-motion';
import { useTranslation } from 'react-i18next';
import type { LatLng } from '@santhe/shared';
import { TASK_STEPS, googleMapsDirectionsUrl, osmUrl, telHref } from '../utils';

/** Go to pickup → Picked up → On the way → Payment → Handover. `active` = 5 means everything is done. */
export function TaskStepper({ active }: { active: number }) {
  const { t } = useTranslation('delivery');
  return (
    <Stepper activeStep={active} alternativeLabel sx={{ '& .MuiStepLabel-label': { fontSize: 11, mt: 0.5 } }} aria-label={t('task.progress')}>
      {TASK_STEPS.map((s) => (
        <Step key={s}>
          <StepLabel>{t(`steps.${s}`)}</StepLabel>
        </Step>
      ))}
    </Stepper>
  );
}

/** A place card (pickup or drop) with Navigate (Google Maps), OSM fallback and Call. */
export function PlaceCard({
  title,
  name,
  lines,
  point,
  origin,
  phone,
  callLabel,
  children,
}: {
  title: string;
  name: string;
  lines: Array<string | null | undefined>;
  point: LatLng;
  origin?: LatLng | null;
  phone?: string | null;
  callLabel: string;
  children?: ReactNode;
}) {
  const { t } = useTranslation('delivery');
  const tel = telHref(phone);
  return (
    <Card>
      <CardContent>
        <Typography variant="caption" color="text.secondary" fontWeight={600}>
          {title}
        </Typography>
        <Typography variant="h5" sx={{ mt: 0.25 }}>
          {name}
        </Typography>
        {lines.filter(Boolean).map((l, i) => (
          <Typography key={i} variant="body2" color="text.secondary">
            {l}
          </Typography>
        ))}
        {children}
        <Stack direction="row" spacing={1} sx={{ mt: 1.5 }} useFlexGap flexWrap="wrap">
          <Button
            variant="contained"
            startIcon={<NavigationRoundedIcon />}
            href={googleMapsDirectionsUrl(point, origin)}
            target="_blank"
            rel="noopener noreferrer"
            sx={{ flex: 1, minWidth: 120 }}
          >
            {t('common.navigate')}
          </Button>
          {tel && (
            <Button variant="outlined" startIcon={<PhoneRoundedIcon />} href={tel} sx={{ flex: 1, minWidth: 110 }}>
              {callLabel}
            </Button>
          )}
        </Stack>
        <Button
          size="small"
          startIcon={<MapOutlinedIcon fontSize="small" />}
          href={osmUrl(point, origin)}
          target="_blank"
          rel="noopener noreferrer"
          sx={{ mt: 0.5, px: 0.5 }}
        >
          {t('common.openStreetMap')}
        </Button>
      </CardContent>
    </Card>
  );
}

/** Green check that pops in – used after payment confirmation and delivery completion. */
export function SuccessMark({ title, body, children }: { title: string; body?: ReactNode; children?: ReactNode }) {
  const reduce = useReducedMotion();
  return (
    <Box className="flex flex-col items-center px-2 py-6 text-center" role="status" aria-live="polite">
      <motion.div
        initial={reduce ? false : { scale: 0.4, opacity: 0 }}
        animate={{ scale: 1, opacity: 1 }}
        transition={reduce ? { duration: 0 } : { type: 'spring', stiffness: 320, damping: 18 }}
      >
        <Box
          sx={{
            width: 96,
            height: 96,
            borderRadius: '50%',
            bgcolor: 'success.main',
            color: '#fff',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: (t) => `0 0 0 10px ${t.palette.success.main}22`,
          }}
        >
          <motion.svg width="56" height="56" viewBox="0 0 24 24" aria-hidden>
            <motion.path
              d="M5 12.5l4.5 4.5L19 7.5"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.6}
              strokeLinecap="round"
              strokeLinejoin="round"
              initial={reduce ? false : { pathLength: 0 }}
              animate={{ pathLength: 1 }}
              transition={reduce ? { duration: 0 } : { delay: 0.15, duration: 0.45, ease: 'easeOut' }}
            />
          </motion.svg>
        </Box>
      </motion.div>
      <motion.div
        initial={reduce ? false : { y: 8, opacity: 0 }}
        animate={{ y: 0, opacity: 1 }}
        transition={reduce ? { duration: 0 } : { delay: 0.25, duration: 0.3 }}
      >
        <Typography variant="h3" sx={{ mt: 2.5 }}>
          {title}
        </Typography>
        {body && (
          <Typography color="text.secondary" component="div" sx={{ mt: 1 }}>
            {body}
          </Typography>
        )}
      </motion.div>
      {children && <Box sx={{ mt: 3, width: '100%' }}>{children}</Box>}
    </Box>
  );
}

/** A labelled value row used in summaries. */
export function InfoRow({ label, value, strong }: { label: ReactNode; value: ReactNode; strong?: boolean }) {
  return (
    <Box className="flex items-start justify-between gap-3 py-1">
      <Typography variant="body2" color="text.secondary">
        {label}
      </Typography>
      <Typography variant="body2" fontWeight={strong ? 700 : 500} component="div" sx={{ textAlign: 'right' }}>
        {value}
      </Typography>
    </Box>
  );
}

