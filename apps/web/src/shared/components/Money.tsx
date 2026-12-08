import { Box, Typography, type TypographyProps } from '@mui/material';
import { formatINR } from '@santhe/shared';

/** Renders paise as ₹ with an optional struck-through MRP. */
export function Money({ paise, mrpPaise, ...rest }: { paise: number; mrpPaise?: number } & TypographyProps) {
  const showMrp = mrpPaise != null && mrpPaise > paise;
  return (
    <Box component="span" className="inline-flex items-baseline gap-1.5">
      <Typography component="span" fontWeight={700} {...rest}>
        {formatINR(paise)}
      </Typography>
      {showMrp && (
        <Typography component="span" variant="caption" color="text.secondary" sx={{ textDecoration: 'line-through' }} aria-label={`MRP ${formatINR(mrpPaise!)}`}>
          {formatINR(mrpPaise!)}
        </Typography>
      )}
    </Box>
  );
}
