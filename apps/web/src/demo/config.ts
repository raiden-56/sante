/**
 * Guest demo mode (VITE_DEMO=true) – used for the static GitHub Pages build, where no API exists.
 * Reads come from responses recorded from a real SANTHE instance (public/demo/data/*.json);
 * the order journey (cart → checkout → store → rider → delivered) is simulated in the browser.
 */
export const DEMO = import.meta.env.VITE_DEMO === 'true';
export const BASE = import.meta.env.BASE_URL; // '/' locally, '/sante/' on GitHub Pages

export type DemoRole = 'customer' | 'retailer' | 'warehouse' | 'delivery' | 'admin';

export interface DemoRoleInfo {
  key: DemoRole;
  home: string;
  person: string;
}

export const DEMO_ROLES: DemoRoleInfo[] = [
  { key: 'customer', home: '/', person: 'Asha Kulkarni' },
  { key: 'retailer', home: '/retailer', person: 'Basavaraj Shettar' },
  { key: 'warehouse', home: '/warehouse', person: 'Suresh Patil' },
  { key: 'delivery', home: '/delivery', person: 'Manjunath Talawar' },
  { key: 'admin', home: '/admin', person: 'Meera Patil' },
];

/** Gadag-Betageri 582101 – the delivery point the demo data was recorded at. */
export const DEMO_POINT = { addressId: null, label: 'Gadag-Betageri 582101', lat: 15.431, lng: 75.635 };

const ROLE_KEY = 'santhe:demoRole';

export function currentDemoRole(): DemoRole | null {
  try {
    return (localStorage.getItem(ROLE_KEY) as DemoRole | null) ?? null;
  } catch {
    return null;
  }
}

export function setDemoRole(role: DemoRole | null) {
  try {
    if (role) localStorage.setItem(ROLE_KEY, role);
    else localStorage.removeItem(ROLE_KEY);
  } catch {
    /* ignore */
  }
}

/** Full navigation inside the app, respecting the GitHub Pages base path. */
export function goTo(path: string) {
  window.location.assign(`${BASE.replace(/\/$/, '')}${path}`);
}
