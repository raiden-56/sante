import { Box, Chip, Paper, Stack, Typography } from '@mui/material';
import LockOutlinedIcon from '@mui/icons-material/LockOutlined';
import { useTranslation } from 'react-i18next';
import type { TicketDTO } from '@santhe/shared';
import { fmtDateTime } from '../../utils/format';
import { MediaGrid } from './ui';

const STAFF_ROLES = ['SUPPORT_AGENT', 'SUPER_ADMIN'];

/**
 * Conversation view. The ticket description is the first message. Staff replies sit on the left,
 * the requester's on the right; internal notes (agents only) are tinted and labelled.
 * `viewer` decides which side is "mine".
 */
export function TicketThread({ ticket, viewer }: { ticket: TicketDTO; viewer: 'staff' | 'customer' }) {
  const { t } = useTranslation('admin');
  const items = [
    { id: 'description', authorName: ticket.userName, authorRole: 'CUSTOMER', body: ticket.description, attachments: ticket.attachments, isInternal: false, createdAt: ticket.createdAt },
    ...ticket.messages,
  ];
  return (
    <Stack spacing={1.5} component="ol" sx={{ listStyle: 'none', p: 0, m: 0 }} aria-label={t('ticket.conversation')}>
      {items.map((m) => {
        const fromStaff = STAFF_ROLES.includes(m.authorRole);
        const mine = viewer === 'staff' ? fromStaff : !fromStaff;
        return (
          <Box component="li" key={m.id} className={`flex ${mine ? 'justify-end' : 'justify-start'}`}>
            <Paper
              variant="outlined"
              sx={{
                p: 1.5,
                maxWidth: { xs: '92%', sm: '75%' },
                bgcolor: (th) =>
                  m.isInternal ? (th.palette.mode === 'dark' ? 'rgba(245,196,81,0.12)' : '#FFF1C7') : mine ? th.palette.action.hover : th.palette.background.paper,
                borderColor: m.isInternal ? 'warning.main' : 'divider',
                borderStyle: m.isInternal ? 'dashed' : 'solid',
              }}
            >
              <Box className="mb-0.5 flex flex-wrap items-center gap-1">
                <Typography variant="caption" fontWeight={700}>
                  {m.authorName}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  · {t(`ticket.roles.${m.authorRole}`, { defaultValue: m.authorRole })} · {fmtDateTime(m.createdAt)}
                </Typography>
                {m.isInternal && <Chip size="small" icon={<LockOutlinedIcon />} label={t('ticket.internalNote')} color="warning" variant="outlined" sx={{ height: 20 }} />}
              </Box>
              <Typography variant="body2" sx={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>
                {m.body}
              </Typography>
              {m.attachments.length > 0 && (
                <Box sx={{ mt: 1 }}>
                  <MediaGrid items={m.attachments.map((url) => ({ url }))} size={72} />
                </Box>
              )}
            </Paper>
          </Box>
        );
      })}
    </Stack>
  );
}
