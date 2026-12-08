import { useState } from 'react';
import { Badge, Box, Button, IconButton, List, ListItemButton, ListItemText, Popover, Typography } from '@mui/material';
import NotificationsNoneOutlinedIcon from '@mui/icons-material/NotificationsNoneOutlined';
import { useNavigate } from 'react-router-dom';
import { useAppSelector } from '@/app/store';
import { useMarkReadMutation, useNotificationsQuery, useUnreadCountQuery } from '@/shared/api/notificationsApi';
import { EmptyState } from './Feedback';

export function NotificationBell() {
  const signedIn = useAppSelector((s) => !!s.auth.user);
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  const { data: count = 0 } = useUnreadCountQuery(undefined, { skip: !signedIn, pollingInterval: 60_000 });
  const { data } = useNotificationsQuery({ page: 1 }, { skip: !anchor });
  const [markRead] = useMarkReadMutation();
  const navigate = useNavigate();
  if (!signedIn) return null;

  return (
    <>
      <IconButton aria-label={`Notifications, ${count} unread`} onClick={(e) => setAnchor(e.currentTarget)}>
        <Badge badgeContent={count} color="secondary" max={99}>
          <NotificationsNoneOutlinedIcon />
        </Badge>
      </IconButton>
      <Popover
        open={!!anchor}
        anchorEl={anchor}
        onClose={() => setAnchor(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{ paper: { sx: { width: 340, maxWidth: 'calc(100vw - 32px)', maxHeight: 460 } } }}
      >
        <Box className="flex items-center justify-between px-4 py-2">
          <Typography fontWeight={700}>Notifications</Typography>
          {count > 0 && (
            <Button size="small" onClick={() => void markRead({})}>
              Mark all read
            </Button>
          )}
        </Box>
        {data?.data.length ? (
          <List dense disablePadding>
            {data.data.map((n) => (
              <ListItemButton
                key={n.id}
                onClick={() => {
                  if (!n.readAt) void markRead({ ids: [n.id] });
                  const url = typeof n.data?.url === 'string' ? n.data.url : null;
                  setAnchor(null);
                  if (url) navigate(url);
                }}
                sx={{ alignItems: 'flex-start', bgcolor: n.readAt ? undefined : 'action.hover' }}
              >
                <ListItemText
                  primary={n.title}
                  secondary={
                    <>
                      {n.body}
                      <br />
                      <Typography component="span" variant="caption" color="text.secondary">
                        {new Date(n.createdAt).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}
                      </Typography>
                    </>
                  }
                  slotProps={{ primary: { fontWeight: n.readAt ? 500 : 700, fontSize: 14 } }}
                />
              </ListItemButton>
            ))}
          </List>
        ) : (
          <EmptyState title="You are all caught up" />
        )}
      </Popover>
    </>
  );
}
