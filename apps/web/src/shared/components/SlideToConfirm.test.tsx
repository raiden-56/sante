import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ThemeProvider } from '@mui/material';
import { buildTheme } from '@/app/theme';
import { SlideToConfirm, type SlideToConfirmProps } from './SlideToConfirm';

function setup(props: Partial<SlideToConfirmProps> = {}) {
  const onConfirm = props.onConfirm ?? vi.fn().mockResolvedValue(undefined);
  render(
    <ThemeProvider theme={buildTheme('light')}>
      <SlideToConfirm label="Slide to confirm payment" successLabel="Payment confirmed" {...props} onConfirm={onConfirm} />
    </ThemeProvider>,
  );
  return { onConfirm, slider: () => screen.queryByRole('slider', { name: 'Slide to confirm payment' }) };
}

describe('SlideToConfirm', () => {
  it('exposes slider semantics', () => {
    const { slider } = setup();
    const s = slider()!;
    expect(s).toHaveAttribute('aria-valuemin', '0');
    expect(s).toHaveAttribute('aria-valuemax', '100');
    expect(s).toHaveAttribute('aria-valuenow', '0');
    expect(s).toHaveAttribute('tabindex', '0');
  });

  it('pressing End confirms and shows the success label', async () => {
    const { onConfirm, slider } = setup();
    await act(async () => {
      fireEvent.keyDown(slider()!, { key: 'End' });
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.getByText('Payment confirmed')).toBeInTheDocument());
    expect(slider()).toBeNull();
  });

  it('holding ArrowRight to the end confirms', async () => {
    const { onConfirm, slider } = setup();
    await act(async () => {
      for (let i = 0; i < 9; i++) fireEvent.keyDown(slider()!, { key: 'ArrowRight' });
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('a partial ArrowRight press does not confirm and springs back on release', () => {
    const { onConfirm, slider } = setup();
    fireEvent.keyDown(slider()!, { key: 'ArrowRight' });
    fireEvent.keyDown(slider()!, { key: 'ArrowRight' });
    fireEvent.keyDown(slider()!, { key: 'ArrowRight' });
    expect(slider()).toHaveAttribute('aria-valuenow', '30');
    fireEvent.keyUp(slider()!, { key: 'ArrowRight' });
    expect(slider()).toHaveAttribute('aria-valuenow', '0');
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('Escape resets progress', () => {
    const { onConfirm, slider } = setup();
    fireEvent.keyDown(slider()!, { key: 'ArrowRight' });
    fireEvent.keyDown(slider()!, { key: 'ArrowRight' });
    expect(slider()).toHaveAttribute('aria-valuenow', '20');
    fireEvent.keyDown(slider()!, { key: 'Escape' });
    expect(slider()).toHaveAttribute('aria-valuenow', '0');
    expect(onConfirm).not.toHaveBeenCalled();
  });

  it('does nothing while disabled', async () => {
    const { onConfirm, slider } = setup({ disabled: true });
    expect(slider()).toHaveAttribute('aria-disabled', 'true');
    await act(async () => {
      fireEvent.keyDown(slider()!, { key: 'End' });
      fireEvent.keyDown(slider()!, { key: 'ArrowRight' });
    });
    expect(onConfirm).not.toHaveBeenCalled();
    expect(slider()).toHaveAttribute('aria-valuenow', '0');
  });

  it('resets to the start when onConfirm fails', async () => {
    const onConfirm = vi.fn().mockRejectedValue(new Error('network'));
    const { slider } = setup({ onConfirm });
    await act(async () => {
      fireEvent.keyDown(slider()!, { key: 'End' });
    });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(slider()).toHaveAttribute('aria-valuenow', '0'));
    expect(slider()).not.toHaveAttribute('aria-disabled');
    expect(screen.queryByText('Payment confirmed')).toBeNull();
  });

  it('shows a loading state while onConfirm runs', async () => {
    let resolve: () => void = () => undefined;
    const onConfirm = vi.fn(() => new Promise<void>((r) => (resolve = r)));
    const { slider } = setup({ onConfirm, loadingLabel: 'Confirming…' });
    act(() => {
      fireEvent.keyDown(slider()!, { key: 'End' });
    });
    expect(slider()).toHaveAttribute('aria-disabled', 'true');
    expect(screen.getByText('Confirming…')).toBeInTheDocument();
    // A second attempt while loading is ignored.
    fireEvent.keyDown(slider()!, { key: 'End' });
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await act(async () => resolve());
    await waitFor(() => expect(screen.getByText('Payment confirmed')).toBeInTheDocument());
  });
});
