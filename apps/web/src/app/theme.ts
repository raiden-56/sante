import { createTheme, type PaletteMode } from '@mui/material/styles';

/**
 * SANTHE design tokens. Forest green + warm cream, charcoal text, a restrained orange accent.
 * The same values are exposed to Tailwind as CSS variables in index.css.
 */
export const tokens = {
  green: { 900: '#123A24', 800: '#174A2E', 700: '#1F5D3A', 600: '#2A7149', 500: '#3B8A5C', 100: '#DCEBDF', 50: '#EEF5EF' },
  cream: { 50: '#FFFDF8', 100: '#FBF6EC', 200: '#F3EBDB', 300: '#E7DCC6' },
  charcoal: { 900: '#1A1C1F', 800: '#23262A', 600: '#4A4F55', 400: '#7B8087', 200: '#C9CCD0' },
  orange: { 600: '#C8641E', 500: '#E07A2E', 100: '#FBE6D4' },
  red: { 600: '#B3261E', 100: '#F9DEDC' },
  amber: { 600: '#9A6700', 100: '#FFF1C7' },
  blue: { 600: '#2F5E8C', 100: '#DDE8F3' },
  /** One corner radius for the whole app. In `sx`, use `borderRadius: 1` (= theme.shape.borderRadius). */
  radius: 4,
};

export function buildTheme(mode: PaletteMode) {
  const dark = mode === 'dark';
  return createTheme({
    palette: {
      mode,
      primary: { main: dark ? '#5FB07F' : tokens.green[700], dark: tokens.green[800], light: tokens.green[500], contrastText: '#fff' },
      secondary: { main: tokens.orange[500], dark: tokens.orange[600], contrastText: '#fff' },
      error: { main: dark ? '#F2B8B5' : tokens.red[600] },
      warning: { main: dark ? '#F5C451' : tokens.amber[600] },
      info: { main: dark ? '#9CC2E5' : tokens.blue[600] },
      success: { main: dark ? '#5FB07F' : tokens.green[600] },
      background: { default: dark ? '#131614' : tokens.cream[100], paper: dark ? '#1C201D' : '#FFFFFF' },
      text: { primary: dark ? '#ECEDEA' : tokens.charcoal[800], secondary: dark ? '#A9AEA9' : tokens.charcoal[600] },
      divider: dark ? 'rgba(255,255,255,0.10)' : tokens.cream[300],
    },
    shape: { borderRadius: tokens.radius },
    typography: {
      fontFamily: '"Inter", "Noto Sans Kannada", system-ui, -apple-system, "Segoe UI", sans-serif',
      h1: { fontFamily: '"Fraunces", Georgia, serif', fontWeight: 700, fontSize: '2rem', letterSpacing: '-0.01em' },
      h2: { fontFamily: '"Fraunces", Georgia, serif', fontWeight: 700, fontSize: '1.6rem' },
      h3: { fontFamily: '"Fraunces", Georgia, serif', fontWeight: 600, fontSize: '1.3rem' },
      h4: { fontWeight: 700, fontSize: '1.15rem' },
      h5: { fontWeight: 600, fontSize: '1.02rem' },
      h6: { fontWeight: 600, fontSize: '0.95rem' },
      button: { textTransform: 'none', fontWeight: 600 },
      body2: { fontSize: '0.875rem' },
      caption: { fontSize: '0.75rem' },
    },
    components: {
      MuiButton: {
        defaultProps: { disableElevation: true },
        styleOverrides: { root: { borderRadius: tokens.radius, paddingInline: 16, minHeight: 40 }, sizeLarge: { minHeight: 48, fontSize: '1rem' } },
      },
      MuiCard: {
        defaultProps: { elevation: 0 },
        styleOverrides: { root: { border: `1px solid ${dark ? 'rgba(255,255,255,0.08)' : tokens.cream[300]}`, borderRadius: tokens.radius } },
      },
      MuiPaper: { styleOverrides: { rounded: { borderRadius: tokens.radius } } },
      MuiTextField: { defaultProps: { size: 'medium', fullWidth: true } },
      MuiOutlinedInput: { styleOverrides: { root: { borderRadius: tokens.radius, backgroundColor: dark ? 'transparent' : '#fff' } } },
      MuiChip: { styleOverrides: { root: { fontWeight: 600, borderRadius: tokens.radius } } },
      MuiDialog: { styleOverrides: { paper: { borderRadius: tokens.radius } } },
      MuiDrawer: { styleOverrides: { paper: { borderRadius: 0 } } },
      MuiBadge: { styleOverrides: { badge: { borderRadius: tokens.radius } } },
      MuiToggleButton: { styleOverrides: { root: { borderRadius: tokens.radius } } },
      MuiAlert: { styleOverrides: { root: { borderRadius: tokens.radius } } },
      MuiSkeleton: { styleOverrides: { rounded: { borderRadius: tokens.radius } } },
      MuiLinearProgress: { styleOverrides: { root: { borderRadius: tokens.radius }, bar: { borderRadius: tokens.radius } } },
      MuiTableCell: { styleOverrides: { head: { fontWeight: 600, color: dark ? '#A9AEA9' : tokens.charcoal[600], fontSize: '0.8rem' } } },
      MuiAppBar: { defaultProps: { elevation: 0, color: 'inherit' } },
    },
  });
}
