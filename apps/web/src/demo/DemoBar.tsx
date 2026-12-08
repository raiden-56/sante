import { useState } from 'react';
import { Box, Divider, ListItemText, Menu, MenuItem } from '@mui/material';
import ExpandLessIcon from '@mui/icons-material/ExpandLess';
import { market } from '@/app/market';
import { DEMO, DEMO_ROLES, currentDemoRole, goTo, setDemoRole } from './config';
import { resetDemoState } from './engine';

const LABEL: Record<string, string> = {
  customer: 'Customer',
  retailer: 'Shop owner',
  warehouse: 'Dark store',
  delivery: 'Delivery partner',
  admin: 'Super admin',
};

/** Floating "Guest demo" switcher shown on every page of the GitHub Pages build. */
export function DemoBar() {
  const [anchor, setAnchor] = useState<HTMLElement | null>(null);
  if (!DEMO) return null;
  const role = currentDemoRole();

  return (
    <>
      <Box
        component="button"
        onClick={(e) => setAnchor(e.currentTarget as HTMLElement)}
        aria-haspopup="menu"
        aria-label="Guest demo: switch role"
        sx={{
          position: 'fixed',
          zIndex: 1400,
          left: 12,
          bottom: { xs: 'calc(76px + env(safe-area-inset-bottom))', md: 16 },
          display: 'inline-flex',
          alignItems: 'center',
          gap: 0.75,
          px: 1.25,
          py: 0.75,
          border: 0,
          borderRadius: 1,
          cursor: 'pointer',
          bgcolor: market.turmeric.main,
          color: market.turmeric.ink,
          fontWeight: 800,
          fontSize: 13,
          boxShadow: '0 6px 18px rgba(0,0,0,0.22)',
        }}
      >
        Guest demo · {role ? LABEL[role] : 'Pick a role'}
        <ExpandLessIcon fontSize="small" />
      </Box>
      <Menu anchorEl={anchor} open={!!anchor} onClose={() => setAnchor(null)} anchorOrigin={{ vertical: 'top', horizontal: 'left' }} transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}>
        {DEMO_ROLES.map((r) => (
          <MenuItem
            key={r.key}
            selected={r.key === role}
            onClick={() => {
              setDemoRole(r.key);
              goTo(r.home);
            }}
          >
            <ListItemText primary={LABEL[r.key]} secondary={r.person} />
          </MenuItem>
        ))}
        <Divider />
        <MenuItem onClick={() => goTo('/guest')}>About this demo</MenuItem>
        <MenuItem
          onClick={() => {
            resetDemoState();
            goTo(role ? DEMO_ROLES.find((r) => r.key === role)!.home : '/guest');
          }}
        >
          Reset my demo orders
        </MenuItem>
      </Menu>
    </>
  );
}
