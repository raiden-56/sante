import { useState, type ReactElement } from 'react';
import { Box, Button, Container, Typography } from '@mui/material';
import ShoppingBasketOutlinedIcon from '@mui/icons-material/ShoppingBasketOutlined';
import StorefrontOutlinedIcon from '@mui/icons-material/StorefrontOutlined';
import WarehouseOutlinedIcon from '@mui/icons-material/WarehouseOutlined';
import TwoWheelerOutlinedIcon from '@mui/icons-material/TwoWheelerOutlined';
import AdminPanelSettingsOutlinedIcon from '@mui/icons-material/AdminPanelSettingsOutlined';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import { market, type MarketColor } from '@/app/market';
import { BASE, DEMO_ROLES, goTo, setDemoRole, type DemoRole } from './config';
import { resetDemoState } from './engine';

const ROLE_UI: Record<DemoRole, { title: string; titleKn: string; body: string; color: MarketColor; icon: ReactElement }> = {
  customer: {
    title: 'Customer',
    titleKn: 'ಗ್ರಾಹಕ',
    body: 'Browse Gadag shops and the SANTHE store, fill a cart, check out and pay with a UPI QR, then track the order live.',
    color: 'leaf',
    icon: <ShoppingBasketOutlinedIcon fontSize="inherit" />,
  },
  retailer: {
    title: 'Shop owner',
    titleKn: 'ಅಂಗಡಿ ಮಾಲೀಕ',
    body: 'Shree Basaveshwar Kirana: accept orders with a prep time, pack them, confirm UPI payments, manage stock and see earnings.',
    color: 'mango',
    icon: <StorefrontOutlinedIcon fontSize="inherit" />,
  },
  warehouse: {
    title: 'Dark-store manager',
    titleKn: 'ಗೋದಾಮು ವ್ಯವಸ್ಥಾಪಕ',
    body: 'WH-GDG-01: pick queue with bin locations, dispatch board, batches and expiry, purchase orders and stock reports.',
    color: 'teal',
    icon: <WarehouseOutlinedIcon fontSize="inherit" />,
  },
  delivery: {
    title: 'Delivery partner',
    titleKn: 'ಡೆಲಿವರಿ ಪಾಲುದಾರ',
    body: 'Go online, accept an offer, pick up, verify the payment with slide-to-confirm and hand over with the customer’s OTP.',
    color: 'chilli',
    icon: <TwoWheelerOutlinedIcon fontSize="inherit" />,
  },
  admin: {
    title: 'Super admin',
    titleKn: 'ಸೂಪರ್ ಅಡ್ಮಿನ್',
    body: 'District dashboard and analytics, approvals, payments reconciliation, zones and PIN codes, coupons, settings and audit log.',
    color: 'forest',
    icon: <AdminPanelSettingsOutlinedIcon fontSize="inherit" />,
  },
};

/** Guest entry for the GitHub Pages demo: pick a role instead of signing in. */
export function GuestPage() {
  const [resetDone, setResetDone] = useState(false);
  const enter = (role: DemoRole, home: string) => {
    setDemoRole(role);
    goTo(home);
  };

  return (
    <Box sx={{ minHeight: '100vh', bgcolor: 'background.default' }}>
      <Box sx={{ bgcolor: market.forest.main, color: '#fff', py: { xs: 4, md: 6 }, position: 'relative', overflow: 'hidden' }}>
        <Box aria-hidden sx={{ position: 'absolute', right: -80, top: -80, width: 280, height: 280, borderRadius: '50%', bgcolor: 'rgba(244,185,38,0.22)' }} />
        <Container maxWidth="md" sx={{ position: 'relative' }}>
          <Box className="flex items-center gap-2">
            <Box component="img" src={`${BASE}icons/icon.svg`} alt="" sx={{ width: 40, height: 40 }} />
            <Typography sx={{ fontFamily: '"Fraunces", Georgia, serif', fontWeight: 700, fontSize: 26 }}>SANTHE · ಸಂತೆ</Typography>
          </Box>
          <Typography component="h1" sx={{ fontFamily: '"Fraunces", Georgia, serif', fontWeight: 700, fontSize: { xs: 28, md: 40 }, lineHeight: 1.1, mt: 2 }}>
            Explore the whole platform as a guest
          </Typography>
          <Typography sx={{ mt: 1.5, maxWidth: 620, opacity: 0.92 }}>
            Gadag district’s quick-commerce app for local shops and SANTHE dark stores. Pick a role below – no sign-up needed.
            Browsing shows data recorded from a real SANTHE server; orders you place are simulated in your browser.
          </Typography>
          <Box
            sx={{ mt: 2.5, p: 1.5, borderRadius: 1, bgcolor: 'rgba(255,255,255,0.12)', fontSize: 14, maxWidth: 640 }}
          >
            <strong style={{ color: market.turmeric.main }}>Try the full order journey:</strong> as the Customer, order from Shree
            Basaveshwar Kirana and tap “I have paid” → as the Shop owner, accept and pack it → as the Delivery partner, go online,
            accept, pick up, verify the payment and enter the OTP shown on the customer’s order page.
          </Box>
        </Container>
      </Box>

      <Container maxWidth="md" sx={{ py: 4 }}>
        <Box className="grid gap-3 sm:grid-cols-2">
          {DEMO_ROLES.map((r) => {
            const ui = ROLE_UI[r.key];
            const c = market[ui.color];
            return (
              <Box
                key={r.key}
                component="button"
                onClick={() => enter(r.key, r.home)}
                sx={{
                  textAlign: 'left',
                  border: 0,
                  cursor: 'pointer',
                  p: 2.5,
                  borderRadius: 1,
                  bgcolor: c.main,
                  color: c.ink,
                  position: 'relative',
                  overflow: 'hidden',
                  transition: 'transform .18s ease, box-shadow .18s ease',
                  '&:hover, &:focus-visible': { transform: 'translateY(-3px)', boxShadow: '0 12px 28px rgba(0,0,0,0.18)' },
                  '&::after': { content: '""', position: 'absolute', right: -30, bottom: -40, width: 130, height: 130, borderRadius: '50%', bgcolor: 'rgba(255,255,255,0.16)' },
                }}
              >
                <Box sx={{ fontSize: 34, lineHeight: 1 }} aria-hidden>
                  {ui.icon}
                </Box>
                <Typography sx={{ fontFamily: '"Fraunces", Georgia, serif', fontWeight: 700, fontSize: 22, mt: 1, color: 'inherit' }}>
                  {ui.title} <span style={{ fontSize: 15, opacity: 0.85 }}>· {ui.titleKn}</span>
                </Typography>
                <Typography sx={{ fontSize: 13, opacity: 0.85, color: 'inherit' }}>as {r.person}</Typography>
                <Typography sx={{ fontSize: 14, mt: 1, color: 'inherit', position: 'relative', zIndex: 1 }}>{ui.body}</Typography>
                <Box component="span" sx={{ display: 'inline-block', mt: 1.5, px: 1.5, py: 0.5, borderRadius: 1, bgcolor: '#fff', color: c.main, fontWeight: 800, fontSize: 14 }}>
                  Enter as {ui.title.toLowerCase()} →
                </Box>
              </Box>
            );
          })}
          <Box sx={{ p: 2.5, borderRadius: 1, border: 1, borderColor: 'divider', bgcolor: 'background.paper' }} className="flex flex-col justify-between gap-2">
            <Box>
              <Typography variant="h5">Start over</Typography>
              <Typography variant="body2" color="text.secondary">
                Clears the carts and orders you created in this browser. Recorded shop data is never changed.
              </Typography>
            </Box>
            <Button
              variant="outlined"
              startIcon={<RestartAltIcon />}
              onClick={() => {
                resetDemoState();
                setResetDone(true);
              }}
            >
              {resetDone ? 'Demo data reset' : 'Reset my demo data'}
            </Button>
          </Box>
        </Box>
        <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 3 }}>
          Guest demo limitations: admin and management changes are read-only, sign-in, uploads and real payments are turned off, and
          product photos are representative Pexels stock images. Run the project locally for the full system with PostgreSQL.
        </Typography>
      </Container>
    </Box>
  );
}
