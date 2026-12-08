import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { KpiDTO } from '@santhe/shared';
import { adminLocales } from '../../locales';
import { coreLocales } from '../../i18n/core';
import { CHART_PALETTE, niceMax, seriesSummary, shortLabel } from '../../utils/chartTheme';
import { SETTING_FORMS } from '../../pages/SettingsPage';
import { actionLabel, groupPermissions, sameSet } from './permissionGroups';
import { diffEntries } from './JsonDiff';
import { istMidnight, lastWeekPeriod, nextRefundStatuses } from './helpers';
import { presetRange } from './DateRangeBar';
import { orderActions } from './OrderDetailDrawer';
import { KpiGrid } from './KpiGrid';

/** Every leaf key path of a nested strings object. */
function leafKeys(obj: unknown, prefix = ''): string[] {
  if (!obj || typeof obj !== 'object') return [prefix];
  return Object.entries(obj as Record<string, unknown>).flatMap(([k, v]) => leafKeys(v, prefix ? `${prefix}.${k}` : k));
}

function has(tree: unknown, path: string): boolean {
  let cur: unknown = tree;
  for (const part of path.split('.')) {
    if (!cur || typeof cur !== 'object' || !(part in (cur as Record<string, unknown>))) return false;
    cur = (cur as Record<string, unknown>)[part];
  }
  return typeof cur === 'string';
}

describe('admin core i18n', () => {
  it('has the same keys in English and Kannada', () => {
    expect(leafKeys(coreLocales.kn).sort()).toEqual(leafKeys(coreLocales.en).sort());
  });

  it('defines every literal key used by the core pages and components in both languages', () => {
    const sources = {
      ...import.meta.glob(['../../pages/{Dashboard,Analytics,Orders,Payments,Refunds,Settlements,Users,UserDetail,Roles,Settings,AuditLogs,Notifications}Page.tsx', './*.tsx', '!./*.test.tsx'], {
        query: '?raw',
        import: 'default',
        eager: true,
      }),
    } as Record<string, string>;
    expect(Object.keys(sources).length).toBeGreaterThan(10);
    const missing: string[] = [];
    for (const [file, src] of Object.entries(sources)) {
      for (const m of src.matchAll(/\bt\('([a-zA-Z0-9_.]+)'/g)) {
        const key = m[1]!;
        if (key.startsWith('status.')) continue; // common namespace
        if (!has(adminLocales.en, key)) missing.push(`${file}: en ${key}`);
        if (!has(adminLocales.kn, key)) missing.push(`${file}: kn ${key}`);
      }
    }
    expect(missing).toEqual([]);
  });

  it('has a title and body for every setting key (dotted keys are nested for i18next)', () => {
    for (const key of Object.keys(SETTING_FORMS)) {
      expect(has(coreLocales.en.settings.keys, `${key}.title`)).toBe(true);
      expect(has(coreLocales.kn.settings.keys, `${key}.body`)).toBe(true);
    }
  });
});

describe('chart helpers', () => {
  it('uses two distinct hues per mode with green first', () => {
    for (const mode of ['light', 'dark'] as const) {
      const [a, b] = CHART_PALETTE[mode].series;
      expect(a).not.toEqual(b);
      expect(a).toMatch(/^#[0-9A-F]{6}$/i);
    }
    expect(CHART_PALETTE.light.series).not.toEqual(CHART_PALETTE.dark.series);
  });

  it('summarises a series for screen readers', () => {
    const s = seriesSummary('Daily revenue', [
      { label: 'Mon', value: 10 },
      { label: 'Tue', value: 30 },
    ], (v) => `₹${v}`);
    expect(s).toBe('Daily revenue, 2 points, from ₹10 to ₹30; highest Tue (₹30); total ₹40.');
    expect(seriesSummary('X', [], String)).toBe('X: no data');
  });

  it('formats labels and rounds axis maxima to clean numbers', () => {
    expect(shortLabel('2026-12-08')).toBe('08 Dec');
    expect(shortLabel('2026-03')).toBe('Mar 26');
    expect(shortLabel('Groceries')).toBe('Groceries');
    expect(niceMax(0)).toBe(1);
    expect(niceMax(1730)).toBe(2000);
    expect(niceMax(4200)).toBe(5000);
    expect(niceMax(26000)).toBe(50000);
  });
});

describe('admin core helpers', () => {
  it('groups permission codes by resource', () => {
    const g = groupPermissions(['order:read:own', 'admin:dashboard', 'order:create', 'catalog:read']);
    expect(g.map((x) => x.resource)).toEqual(['admin', 'catalog', 'order']);
    expect(g[2]!.codes).toEqual(['order:create', 'order:read:own']);
    expect(actionLabel('shop-inventory:manage:own')).toBe('manage (own)');
    expect(sameSet(['a', 'b'], ['b', 'a'])).toBe(true);
    expect(sameSet(['a'], ['a', 'b'])).toBe(false);
  });

  it('diffs audit before/after objects', () => {
    const d = diffEntries({ status: 'PENDING', note: 'x' }, { status: 'APPROVED', note: 'x', reason: 'ok' });
    expect(d).toEqual([
      { key: 'status', before: 'PENDING', after: 'APPROVED', changed: true },
      { key: 'note', before: 'x', after: 'x', changed: false },
      { key: 'reason', before: undefined, after: 'ok', changed: true },
    ]);
    expect(diffEntries(null, 5)).toEqual([{ key: 'value', before: undefined, after: 5, changed: true }]);
  });

  it('mirrors the refund state machine', () => {
    expect(nextRefundStatuses('REQUESTED')).toEqual(['APPROVED', 'PROCESSED', 'REJECTED']);
    expect(nextRefundStatuses('APPROVED')).toEqual(['PROCESSED', 'REJECTED']);
    expect(nextRefundStatuses('PROCESSED')).toEqual([]);
    expect(nextRefundStatuses('REJECTED')).toEqual([]);
  });

  it('defaults settlements to last Monday→Monday in IST', () => {
    // Wednesday 2026-12-09 10:00 IST
    expect(lastWeekPeriod(new Date('2026-12-09T04:30:00Z'))).toEqual({ start: '2026-11-30', end: '2026-12-07' });
    // Monday 2026-12-07 01:00 IST is still Monday in IST (Sunday in UTC)
    expect(lastWeekPeriod(new Date('2026-12-06T19:30:00Z'))).toEqual({ start: '2026-11-30', end: '2026-12-07' });
    expect(istMidnight('2026-12-07')).toBe('2026-12-06T18:30:00.000Z');
  });

  it('builds preset ranges in IST', () => {
    const now = new Date('2026-12-08T20:00:00Z'); // 9 Dec 01:30 IST
    expect(presetRange(7, now)).toEqual({ from: '2026-12-03', to: '2026-12-09' });
    expect(presetRange('month', now)).toEqual({ from: '2026-12-01', to: '2026-12-09' });
  });

  it('converts settings between rupees and paise', () => {
    const f = SETTING_FORMS['delivery.earnings'];
    const form = f.toForm({ basePaise: 3000, perKmPaise: 650, includedKm: 2 });
    expect(form).toEqual({ baseRupees: 30, perKmRupees: 6.5, includedKm: 2 });
    expect(f.toValue(form)).toEqual({ basePaise: 3000, perKmPaise: 650, includedKm: 2 });
    const cod = SETTING_FORMS['payments.cod'];
    expect(cod.toValue({ enabled: true, maxOrderRupees: 1999.99 })).toEqual({ enabled: true, maxOrderPaise: 199999 });
    expect(SETTING_FORMS['orders.cancellation'].schema.safeParse({ customerCancellableStatuses: ['ACCEPTED'], autoRejectAfterMinutes: 10 }).success).toBe(false);
  });

  it('only offers order actions the viewer may take', () => {
    const order = { status: 'RIDER_ASSIGNED' as const, allowedTransitions: ['CANCELLED' as const, 'PACKED' as const], payment: { status: 'VERIFIED' } as never };
    expect(orderActions(order, { superAdmin: true, reverse: true })).toEqual({ cancel: true, reassign: true, reverse: true, dispute: true });
    // Support agents are read-only.
    expect(orderActions({ ...order, allowedTransitions: [] }, { superAdmin: false, reverse: false })).toEqual({ cancel: false, reassign: false, reverse: false, dispute: false });
    const delivered = { status: 'DELIVERED' as const, allowedTransitions: [], payment: { status: 'PENDING' } as never };
    expect(orderActions(delivered, { superAdmin: true, reverse: true })).toEqual({ cancel: false, reassign: false, reverse: false, dispute: true });
  });
});

describe('KpiGrid', () => {
  it('renders a card for every KPI with formatted values', () => {
    const kpis: KpiDTO = {
      gmvPaise: 1234500,
      revenuePaise: 150000,
      commissionPaise: 90000,
      orders: 135,
      activeCustomers: 42,
      retailers: 4,
      warehouses: 2,
      deliveryPartners: 2,
      pendingApprovals: 3,
      pendingPayments: 1,
      cancelledOrders: 15,
      refundsPaise: 25000,
      deliverySuccessRate: 0.9412,
    };
    render(
      <MemoryRouter>
        <KpiGrid kpis={kpis} />
      </MemoryRouter>,
    );
    for (const label of Object.values(coreLocales.en.dashboard.kpi)) expect(screen.getByText(label)).toBeInTheDocument();
    expect(screen.getByText('94.1%')).toBeInTheDocument();
    expect(screen.getByText('₹12,345')).toBeInTheDocument();
    expect(screen.getByText('135')).toBeInTheDocument();
  });
});
