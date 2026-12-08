import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { OrderTimeline, buildSteps } from './OrderTimeline';

const at = (min: number) => new Date(Date.UTC(2026, 11, 8, 5, min)).toISOString();

describe('OrderTimeline', () => {
  it('marks earlier steps done, the current step current and later steps pending', () => {
    const steps = buildSteps('PACKED', [
      { status: 'PLACED', at: at(0) },
      { status: 'ACCEPTED', at: at(2) },
      { status: 'PREPARING', at: at(3) },
      { status: 'PACKED', at: at(9) },
    ]);
    expect(steps.map((s) => s.state)).toEqual(['done', 'done', 'done', 'current', 'pending', 'pending', 'pending', 'pending']);
  });

  it('ends a cancelled order with a failed step and hides steps it never reached', () => {
    const steps = buildSteps('CANCELLED', [
      { status: 'PLACED', at: at(0) },
      { status: 'ACCEPTED', at: at(1) },
      { status: 'CANCELLED', at: at(4), note: 'Ordered by mistake' },
    ]);
    expect(steps.map((s) => `${s.status}:${s.state}`)).toEqual(['PLACED:done', 'ACCEPTED:done', 'CANCELLED:failed']);
  });

  it('shows every step as done once delivered', () => {
    const steps = buildSteps('DELIVERED', [{ status: 'PLACED', at: at(0) }, { status: 'DELIVERED', at: at(30) }]);
    expect(steps.every((s) => s.state === 'done')).toBe(true);
  });

  it('renders translated labels, the current step and notes', () => {
    render(
      <OrderTimeline
        status="OUT_FOR_DELIVERY"
        timeline={[
          { status: 'PLACED', at: at(0) },
          { status: 'ACCEPTED', at: at(1) },
          { status: 'OUT_FOR_DELIVERY', at: at(20), note: 'Rider is 2 km away' },
        ]}
      />,
    );
    expect(screen.getByText('Placed')).toBeInTheDocument();
    expect(screen.getByTestId('step-OUT_FOR_DELIVERY')).toHaveAttribute('aria-current', 'step');
    expect(screen.getByTestId('step-DELIVERED')).toHaveAttribute('data-state', 'pending');
    expect(screen.getByText(/Rider is 2 km away/)).toBeInTheDocument();
  });

  it('renders a rejected order with an error step', () => {
    render(<OrderTimeline status="REJECTED" timeline={[{ status: 'PLACED', at: at(0) }, { status: 'REJECTED', at: at(3) }]} />);
    expect(screen.getByTestId('step-REJECTED')).toHaveAttribute('data-state', 'failed');
    expect(screen.queryByTestId('step-DELIVERED')).not.toBeInTheDocument();
  });

  it('has a compact progress-bar variant', () => {
    render(<OrderTimeline status="PREPARING" timeline={[]} compact />);
    expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '2');
  });
});
