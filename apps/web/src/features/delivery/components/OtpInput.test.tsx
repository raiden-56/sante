import { useState } from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OtpInput } from './OtpInput';

function Harness() {
  const [v, setV] = useState('');
  return (
    <>
      <OtpInput value={v} onChange={setV} label="OTP" />
      <output data-testid="value">{v}</output>
    </>
  );
}

const box = (i: number) => screen.getByLabelText(`OTP ${i}`) as HTMLInputElement;

describe('OtpInput', () => {
  it('uses a numeric keypad and auto-advances', () => {
    render(<Harness />);
    expect(box(1)).toHaveAttribute('inputmode', 'numeric');
    fireEvent.change(box(1), { target: { value: '4' } });
    expect(document.activeElement).toBe(box(2));
    fireEvent.change(box(2), { target: { value: '2' } });
    expect(screen.getByTestId('value').textContent).toBe('42');
  });

  it('ignores letters and goes back on Backspace', () => {
    render(<Harness />);
    fireEvent.change(box(1), { target: { value: 'a' } });
    expect(screen.getByTestId('value').textContent).toBe('');
    fireEvent.change(box(1), { target: { value: '7' } });
    fireEvent.keyDown(box(2), { key: 'Backspace' });
    expect(document.activeElement).toBe(box(1));
    expect(screen.getByTestId('value').textContent).toBe('');
  });

  it('fills every box on paste', () => {
    render(<Harness />);
    fireEvent.paste(box(1), { clipboardData: { getData: () => ' 9 8 7 6 ' } });
    expect(screen.getByTestId('value').textContent).toBe('9876');
    expect([1, 2, 3, 4].map((i) => box(i).value).join('')).toBe('9876');
  });
});
