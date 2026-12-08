import { useState, type ReactNode } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import {
  AppBar,
  Box,
  Divider,
  Drawer,
  IconButton,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Toolbar,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import MenuIcon from '@mui/icons-material/Menu';
import AccountCircleOutlinedIcon from '@mui/icons-material/AccountCircleOutlined';
import DarkModeOutlinedIcon from '@mui/icons-material/DarkModeOutlined';
import LightModeOutlinedIcon from '@mui/icons-material/LightModeOutlined';
import TranslateIcon from '@mui/icons-material/Translate';
import { useTranslation } from 'react-i18next';
import { useAppDispatch, useAppSelector, loggedOut, setLocale, setThemeMode } from '@/app/store';
import { API_BASE, baseApi, csrfToken } from '@/shared/api/baseApi';
import { NotificationBell } from './NotificationBell';

export interface NavItem {
  to: string;
  label: string;
  icon: ReactNode;
  end?: boolean;
  badge?: ReactNode;
}

const DRAWER = 248;

/** Shared shell for retailer, warehouse, delivery (desktop) and admin areas. */
export function OpsLayout({ title, nav, footer }: { title: string; nav: NavItem[]; footer?: ReactNode }) {
  const theme = useTheme();
  const desktop = useMediaQuery(theme.breakpoints.up('md'));
  const [open, setOpen] = useState(false);
  const [menuEl, setMenuEl] = useState<HTMLElement | null>(null);
  const user = useAppSelector((s) => s.auth.user);
  const mode = useAppSelector((s) => s.ui.themeMode);
  const locale = useAppSelector((s) => s.ui.locale);
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { t } = useTranslation();

  const signOut = async () => {
    await fetch(`${API_BASE}/auth/logout`, { method: 'POST', credentials: 'include', headers: { 'X-CSRF-Token': csrfToken() } }).catch(() => undefined);
    dispatch(loggedOut());
    dispatch(baseApi.util.resetApiState());
    navigate('/login');
  };

  const drawer = (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Toolbar sx={{ gap: 1 }}>
        <Box component="img" src={`${import.meta.env.BASE_URL}icons/icon.svg`} alt="" sx={{ width: 32, height: 32 }} />
        <Box>
          <Typography fontWeight={700} lineHeight={1.1} sx={{ fontFamily: 'Fraunces, serif', color: 'primary.main' }}>
            SANTHE
          </Typography>
          <Typography variant="caption" color="text.secondary">
            {title}
          </Typography>
        </Box>
      </Toolbar>
      <Divider />
      <List sx={{ px: 1, flex: 1 }} component="nav" aria-label={title}>
        {nav.map((n) => (
          <ListItemButton
            key={n.to}
            component={NavLink}
            to={n.to}
            end={n.end}
            onClick={() => setOpen(false)}
            sx={{
              borderRadius: 1,
              mb: 0.25,
              '&.active': { bgcolor: 'primary.main', color: 'primary.contrastText', '& .MuiListItemIcon-root': { color: 'inherit' } },
            }}
          >
            <ListItemIcon sx={{ minWidth: 36 }}>{n.icon}</ListItemIcon>
            <ListItemText primary={n.label} slotProps={{ primary: { fontSize: 14, fontWeight: 500 } }} />
            {n.badge}
          </ListItemButton>
        ))}
      </List>
      {footer && <Box sx={{ p: 2 }}>{footer}</Box>}
    </Box>
  );

  return (
    <Box sx={{ display: 'flex', minHeight: '100vh', bgcolor: 'background.default' }}>
      <AppBar position="fixed" sx={{ ml: { md: `${DRAWER}px` }, width: { md: `calc(100% - ${DRAWER}px)` }, borderBottom: 1, borderColor: 'divider', bgcolor: 'background.paper' }}>
        <Toolbar sx={{ gap: 1 }}>
          {!desktop && (
            <IconButton edge="start" onClick={() => setOpen(true)} aria-label="Open navigation">
              <MenuIcon />
            </IconButton>
          )}
          <Typography variant="h6" sx={{ flex: 1 }} noWrap>
            {title}
          </Typography>
          <Tooltip title={t('language')}>
            <IconButton onClick={() => dispatch(setLocale(locale === 'en' ? 'kn' : 'en'))} aria-label={t('language')}>
              <TranslateIcon fontSize="small" />
            </IconButton>
          </Tooltip>
          <Tooltip title={mode === 'light' ? t('theme.dark') : t('theme.light')}>
            <IconButton onClick={() => dispatch(setThemeMode(mode === 'light' ? 'dark' : 'light'))} aria-label="Toggle theme">
              {mode === 'light' ? <DarkModeOutlinedIcon fontSize="small" /> : <LightModeOutlinedIcon fontSize="small" />}
            </IconButton>
          </Tooltip>
          <NotificationBell />
          <IconButton onClick={(e) => setMenuEl(e.currentTarget)} aria-label="Account menu">
            <AccountCircleOutlinedIcon />
          </IconButton>
          <Menu anchorEl={menuEl} open={!!menuEl} onClose={() => setMenuEl(null)}>
            <MenuItem disabled>
              <Box>
                <Typography fontWeight={600}>{user?.fullName}</Typography>
                <Typography variant="caption">{user?.phone ?? user?.email}</Typography>
              </Box>
            </MenuItem>
            <Divider />
            <MenuItem onClick={() => navigate('/')}>Customer app</MenuItem>
            <MenuItem onClick={() => navigate('/account')}>Account & security</MenuItem>
            <MenuItem onClick={() => void signOut()}>{t('actions.signOut')}</MenuItem>
          </Menu>
        </Toolbar>
      </AppBar>
      <Box component="nav" sx={{ width: { md: DRAWER }, flexShrink: { md: 0 } }}>
        {desktop ? (
          <Drawer variant="permanent" open sx={{ '& .MuiDrawer-paper': { width: DRAWER, boxSizing: 'border-box' } }}>
            {drawer}
          </Drawer>
        ) : (
          <Drawer variant="temporary" open={open} onClose={() => setOpen(false)} ModalProps={{ keepMounted: true }} sx={{ '& .MuiDrawer-paper': { width: DRAWER } }}>
            {drawer}
          </Drawer>
        )}
      </Box>
      <Box component="main" sx={{ flex: 1, minWidth: 0, p: { xs: 2, sm: 3 }, mt: 8 }}>
        <Outlet />
      </Box>
    </Box>
  );
}
