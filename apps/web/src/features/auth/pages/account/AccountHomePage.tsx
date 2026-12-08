import type { ReactNode } from 'react';
import { Link as RouterLink } from 'react-router-dom';
import {
  Avatar,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  ListSubheader,
  Typography,
} from '@mui/material';
import PersonOutlineIcon from '@mui/icons-material/PersonOutline';
import PlaceOutlinedIcon from '@mui/icons-material/PlaceOutlined';
import FavoriteBorderIcon from '@mui/icons-material/FavoriteBorder';
import ReceiptLongOutlinedIcon from '@mui/icons-material/ReceiptLongOutlined';
import PaymentsOutlinedIcon from '@mui/icons-material/PaymentsOutlined';
import NotificationsNoneOutlinedIcon from '@mui/icons-material/NotificationsNoneOutlined';
import ShieldOutlinedIcon from '@mui/icons-material/ShieldOutlined';
import TranslateOutlinedIcon from '@mui/icons-material/TranslateOutlined';
import SupportAgentOutlinedIcon from '@mui/icons-material/SupportAgentOutlined';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import TwoWheelerOutlinedIcon from '@mui/icons-material/TwoWheelerOutlined';
import LogoutIcon from '@mui/icons-material/Logout';
import ChevronRightIcon from '@mui/icons-material/ChevronRight';
import DashboardOutlinedIcon from '@mui/icons-material/DashboardOutlined';
import { useTranslation } from 'react-i18next';
import { useAppSelector } from '@/app/store';
import { tokens } from '@/app/theme';
import { useSignOut } from '../../hooks';
import { homeFor, initials, primaryRole } from '../../utils';

interface MenuEntry {
  to: string;
  icon: ReactNode;
  label: string;
  hint: string;
}

function MenuSection({ title, items }: { title: string; items: MenuEntry[] }) {
  return (
    <Card sx={{ mb: 2 }}>
      <List
        disablePadding
        subheader={
          <ListSubheader component="h2" sx={{ bgcolor: 'transparent', lineHeight: '40px', fontWeight: 600 }}>
            {title}
          </ListSubheader>
        }
      >
        {items.map((item) => (
          <ListItemButton key={item.to} component={RouterLink} to={item.to} sx={{ py: 1.25 }}>
            <ListItemIcon sx={{ minWidth: 44, color: 'primary.main' }}>{item.icon}</ListItemIcon>
            <ListItemText primary={item.label} secondary={item.hint} slotProps={{ primary: { fontWeight: 600 } }} />
            <ChevronRightIcon color="action" aria-hidden />
          </ListItemButton>
        ))}
      </List>
    </Card>
  );
}

export function AccountHomePage() {
  const { t } = useTranslation('auth');
  const user = useAppSelector((s) => s.auth.user);
  const { signOut, signingOut } = useSignOut();
  if (!user) return null;

  const role = primaryRole(user.roles);
  const isSeller = user.roles.includes('RETAILER');
  const isRider = user.roles.includes('DELIVERY_PARTNER') || user.riderStatus !== null;

  const shopping: MenuEntry[] = [
    { to: '/orders', icon: <ReceiptLongOutlinedIcon />, label: t('account.menu.orders'), hint: t('account.menu.ordersHint') },
    { to: '/account/addresses', icon: <PlaceOutlinedIcon />, label: t('account.menu.addresses'), hint: t('account.menu.addressesHint') },
    { to: '/account/saved', icon: <FavoriteBorderIcon />, label: t('account.menu.saved'), hint: t('account.menu.savedHint') },
    { to: '/account/payments', icon: <PaymentsOutlinedIcon />, label: t('account.menu.payments'), hint: t('account.menu.paymentsHint') },
  ];
  const settings: MenuEntry[] = [
    { to: '/account/profile', icon: <PersonOutlineIcon />, label: t('account.menu.profile'), hint: t('account.menu.profileHint') },
    { to: '/account/security', icon: <ShieldOutlinedIcon />, label: t('account.menu.security'), hint: t('account.menu.securityHint') },
    {
      to: '/account/notifications',
      icon: <NotificationsNoneOutlinedIcon />,
      label: t('account.menu.notifications'),
      hint: t('account.menu.notificationsHint'),
    },
    { to: '/account/language', icon: <TranslateOutlinedIcon />, label: t('account.menu.language'), hint: t('account.menu.languageHint') },
  ];
  const more: MenuEntry[] = [
    { to: '/support', icon: <SupportAgentOutlinedIcon />, label: t('account.menu.support'), hint: t('account.menu.supportHint') },
    ...(isSeller
      ? []
      : [{ to: '/retailer/register', icon: <StorefrontOutlinedIcon />, label: t('account.menu.becomeSeller'), hint: t('account.menu.becomeSellerHint') }]),
    ...(isRider
      ? []
      : [{ to: '/delivery/register', icon: <TwoWheelerOutlinedIcon />, label: t('account.menu.becomeRider'), hint: t('account.menu.becomeRiderHint') }]),
  ];

  return (
    <Box className="mx-auto w-full max-w-[720px] px-4 pb-24 pt-4 sm:pb-10">
      <Typography variant="h2" component="h1" sx={{ mb: 2 }}>
        {t('account.title')}
      </Typography>

      <Card sx={{ mb: 2, bgcolor: (th) => (th.palette.mode === 'dark' ? 'background.paper' : tokens.green[50]) }}>
        <CardContent className="flex items-center gap-4" sx={{ p: { xs: 2, sm: 3 } }}>
          <Avatar sx={{ width: 56, height: 56, bgcolor: 'primary.main', fontWeight: 700, fontSize: '1.2rem' }} aria-hidden>
            {initials(user.fullName)}
          </Avatar>
          <Box className="min-w-0 flex-1">
            <Typography variant="h3" component="p" noWrap>
              {t('account.greeting', { name: user.fullName.split(' ')[0] })}
            </Typography>
            <Typography variant="body2" color="text.secondary" noWrap>
              {[user.phone, user.email].filter(Boolean).join(' · ') || t('account.noContact')}
            </Typography>
            <Box className="mt-1.5 flex flex-wrap gap-1">
              {user.roles.map((r) => (
                <Chip key={r} size="small" label={t(`account.roles.${r}`)} variant="outlined" color="primary" />
              ))}
            </Box>
          </Box>
        </CardContent>
        {role !== 'CUSTOMER' && (
          <Box sx={{ px: { xs: 2, sm: 3 }, pb: 2 }}>
            <Button component={RouterLink} to={homeFor(user.roles)} variant="contained" startIcon={<DashboardOutlinedIcon />} fullWidth>
              {t('account.openWorkspace', { role: t(`account.roles.${role}`) })}
            </Button>
          </Box>
        )}
      </Card>

      <MenuSection title={t('account.sections.shopping')} items={shopping} />
      <MenuSection title={t('account.sections.settings')} items={settings} />
      <MenuSection title={t('account.sections.more')} items={more} />

      <Button
        variant="outlined"
        color="error"
        fullWidth
        size="large"
        startIcon={<LogoutIcon />}
        onClick={() => void signOut()}
        disabled={signingOut}
      >
        {t('account.menu.signOut')}
      </Button>
    </Box>
  );
}
