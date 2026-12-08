import { render, screen } from '@testing-library/react';
import { ThemeProvider } from '@mui/material';
import { zoneSchema, type TicketDTO } from '@santhe/shared';
import { buildTheme } from '@/app/theme';
import { opsLocales } from '../../i18n/ops';
import { bpsToPct, categoryNeedsOrder, parsePincodes, pctToBps, rupeesToPaiseOrNull } from './opsUtils';
import { zoneFormToBody } from './ZoneForms';
import { TicketThread } from './TicketThread';

describe('ops money and rate conversions', () => {
  it('converts rupee input to integer paise', () => {
    expect(rupeesToPaiseOrNull('25')).toBe(2500);
    expect(rupeesToPaiseOrNull('₹ 1,250.50')).toBe(125050);
    expect(rupeesToPaiseOrNull('0.1')).toBe(10);
    expect(rupeesToPaiseOrNull('')).toBeNull();
    expect(rupeesToPaiseOrNull('abc')).toBeNull();
    expect(rupeesToPaiseOrNull('-5')).toBeNull();
  });

  it('converts percentages to basis points and back', () => {
    expect(pctToBps('12.5')).toBe(1250);
    expect(pctToBps('10%')).toBe(1000);
    expect(pctToBps('')).toBeNull();
    expect(bpsToPct(1250)).toBe('12.5');
    expect(bpsToPct(null)).toBe('');
  });

  it('builds a zone body in paise that passes the shared zone schema', () => {
    const body = zoneFormToBody({
      locationId: '7d4f1d0e-3a52-4d1c-9a3b-6c1e2f3a4b5c',
      name: 'Betageri',
      centerLat: '15.43',
      centerLng: '75.63',
      radiusKm: '4',
      isActive: true,
      baseDeliveryFee: '25',
      perKmFee: '5',
      freeDeliveryAbove: '199',
      minOrder: '99',
      handlingFee: '5.50',
      baseEtaMinutes: '15',
    });
    expect(body).toMatchObject({ baseDeliveryFeePaise: 2500, perKmFeePaise: 500, freeDeliveryAbovePaise: 19900, minOrderPaise: 9900, handlingFeePaise: 550 });
    expect(zoneSchema.safeParse(body).success).toBe(true);
  });

  it('marks an empty fee invalid instead of silently sending zero', () => {
    const body = zoneFormToBody({
      locationId: '7d4f1d0e-3a52-4d1c-9a3b-6c1e2f3a4b5c',
      name: 'Ron',
      centerLat: '15.69',
      centerLng: '75.73',
      radiusKm: '3',
      isActive: true,
      baseDeliveryFee: '',
      perKmFee: '5',
      freeDeliveryAbove: '199',
      minOrder: '99',
      handlingFee: '5',
      baseEtaMinutes: '15',
    });
    expect(zoneSchema.safeParse(body).success).toBe(false);
  });
});

describe('support rules', () => {
  it('requires an order for product and delivery issues only', () => {
    expect(categoryNeedsOrder('DAMAGED_PRODUCT')).toBe(true);
    expect(categoryNeedsOrder('DELIVERY_DELAY')).toBe(true);
    expect(categoryNeedsOrder('REFUND_ISSUE')).toBe(true);
    expect(categoryNeedsOrder('ACCOUNT_ISSUE')).toBe(false);
    expect(categoryNeedsOrder('PAYMENT_ISSUE')).toBe(false);
    expect(categoryNeedsOrder('OTHER')).toBe(false);
    expect(categoryNeedsOrder('')).toBe(false);
  });

  it('parses pasted PIN codes and reports invalid ones', () => {
    expect(parsePincodes('582101, 582102 582101;400001 abc')).toEqual({ valid: ['582101', '582102'], invalid: ['400001', 'abc'] });
  });
});

describe('ops locales', () => {
  const keys = (o: unknown, prefix = ''): string[] =>
    o && typeof o === 'object' ? Object.entries(o as Record<string, unknown>).flatMap(([k, v]) => keys(v, prefix ? `${prefix}.${k}` : k)) : [prefix];
  it('has the same keys in English and Kannada', () => {
    expect(keys(opsLocales.kn).sort()).toEqual(keys(opsLocales.en).sort());
  });
});

describe('TicketThread', () => {
  const ticket: TicketDTO = {
    id: 't1',
    ticketNumber: 'TK12345',
    category: 'DAMAGED_PRODUCT',
    subject: 'Milk packet leaking',
    description: 'The milk packet was torn when it arrived.',
    status: 'IN_PROGRESS',
    orderNumber: 'SN2612080001',
    userName: 'Asha Kulkarni',
    attachments: [],
    createdAt: '2026-12-08T05:00:00.000Z',
    updatedAt: '2026-12-08T06:00:00.000Z',
    messages: [
      { id: 'm1', authorName: 'Kiran Hiremath', authorRole: 'SUPPORT_AGENT', body: 'Sorry! A refund is on its way.', attachments: [], isInternal: false, createdAt: '2026-12-08T05:30:00.000Z' },
      { id: 'm2', authorName: 'Kiran Hiremath', authorRole: 'SUPPORT_AGENT', body: 'Shop confirmed the batch was damaged.', attachments: [], isInternal: true, createdAt: '2026-12-08T05:40:00.000Z' },
    ],
  };

  it('shows the description first and labels internal notes', () => {
    render(
      <ThemeProvider theme={buildTheme('light')}>
        <TicketThread ticket={ticket} viewer="staff" />
      </ThemeProvider>,
    );
    const items = screen.getAllByRole('listitem');
    expect(items).toHaveLength(3);
    expect(items[0]).toHaveTextContent('The milk packet was torn');
    expect(items[2]).toHaveTextContent('Internal note');
    expect(items[1]).not.toHaveTextContent('Internal note');
  });
});
