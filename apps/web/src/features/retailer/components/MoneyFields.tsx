import { useEffect, useState } from 'react';
import { InputAdornment, TextField, type TextFieldProps } from '@mui/material';
import { paiseToRupeesInput, rupeesToPaiseInput } from '../utils';

type Base = Omit<TextFieldProps, 'value' | 'onChange' | 'type'>;

/**
 * Rupee input bound to a paise value. People type rupees ("42.50"); the form keeps integer paise.
 * Invalid text yields NaN so the zod schema reports the error.
 */
export function RupeeField({ value, onChange, ...rest }: Base & { value: number | undefined | null; onChange: (paise: number) => void }) {
  const [text, setText] = useState(() => paiseToRupeesInput(value ?? null));
  useEffect(() => {
    // Sync when the form is reset from outside, without clobbering what is being typed.
    if (rupeesToPaiseInput(text) !== value) setText(paiseToRupeesInput(value ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <TextField
      {...rest}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        onChange(rupeesToPaiseInput(e.target.value));
      }}
      slotProps={{
        input: { startAdornment: <InputAdornment position="start">₹</InputAdornment> },
        htmlInput: { inputMode: 'decimal' },
      }}
    />
  );
}

/** Percent input bound to a basis-points value (5% = 500 bps). */
export function PercentField({ value, onChange, ...rest }: Base & { value: number | undefined | null; onChange: (bps: number) => void }) {
  const [text, setText] = useState(() => (value == null ? '' : String(value / 100)));
  useEffect(() => {
    const parsed = Math.round(Number(text) * 100);
    if (parsed !== value) setText(value == null ? '' : String(value / 100));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <TextField
      {...rest}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const v = e.target.value.trim();
        onChange(v === '' ? 0 : /^\d+(\.\d{0,2})?$/.test(v) ? Math.round(Number(v) * 100) : NaN);
      }}
      slotProps={{
        input: { endAdornment: <InputAdornment position="end">%</InputAdornment> },
        htmlInput: { inputMode: 'decimal' },
      }}
    />
  );
}

/** Whole-number input that hands the form a number (NaN when invalid). */
export function IntField({ value, onChange, ...rest }: Base & { value: number | undefined | null; onChange: (n: number) => void }) {
  const [text, setText] = useState(() => (value == null || Number.isNaN(value) ? '' : String(value)));
  useEffect(() => {
    const parsed = /^-?\d+$/.test(text.trim()) ? Number(text.trim()) : NaN;
    if (parsed !== value && !(Number.isNaN(parsed) && (value == null || Number.isNaN(value)))) {
      setText(value == null || Number.isNaN(value) ? '' : String(value));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);
  return (
    <TextField
      {...rest}
      value={text}
      onChange={(e) => {
        setText(e.target.value);
        const v = e.target.value.trim();
        onChange(/^-?\d+$/.test(v) ? Number(v) : NaN);
      }}
      slotProps={{ htmlInput: { inputMode: 'numeric' } }}
    />
  );
}
