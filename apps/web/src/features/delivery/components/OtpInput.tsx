import { useRef, type ClipboardEvent, type KeyboardEvent } from 'react';
import { Box, InputBase } from '@mui/material';
import { otpDigits } from '../utils';

/**
 * Four numeric boxes. Typing advances, Backspace on an empty box goes back,
 * pasting "1234" (or an SMS autofill) fills every box.
 */
export function OtpInput({
  value,
  onChange,
  length = 4,
  disabled,
  error,
  label,
  autoFocus,
}: {
  value: string;
  onChange: (v: string) => void;
  length?: number;
  disabled?: boolean;
  error?: boolean;
  label: string;
  autoFocus?: boolean;
}) {
  const refs = useRef<Array<HTMLInputElement | null>>([]);
  const digits = Array.from({ length }, (_, i) => (value[i] && value[i] !== ' ' ? value[i]! : ''));
  // Empty boxes are kept as spaces so later digits never shift left; trailing spaces are trimmed.
  const emit = (next: string[]) => onChange(next.map((d) => d || ' ').join('').slice(0, length).trimEnd());

  const focus = (i: number) => refs.current[Math.max(0, Math.min(length - 1, i))]?.focus();

  const setAt = (i: number, d: string) => {
    const next = [...digits];
    next[i] = d;
    emit(next);
  };

  const handleChange = (i: number, raw: string) => {
    const ds = otpDigits(raw, length);
    if (ds.length === 0) {
      setAt(i, '');
      return;
    }
    if (ds.length > 1) {
      // Autofill / fast typing delivered several digits into one box.
      const next = [...digits];
      ds.forEach((d, k) => {
        if (i + k < length) next[i + k] = d;
      });
      emit(next);
      focus(Math.min(length - 1, i + ds.length));
      return;
    }
    setAt(i, ds[0]!);
    if (i < length - 1) focus(i + 1);
  };

  const handleKey = (i: number, e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[i] && i > 0) {
      e.preventDefault();
      setAt(i - 1, '');
      focus(i - 1);
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      focus(i - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      focus(i + 1);
    }
  };

  const handlePaste = (e: ClipboardEvent<HTMLInputElement>) => {
    const ds = otpDigits(e.clipboardData.getData('text'), length);
    if (ds.length === 0) return;
    e.preventDefault();
    onChange(ds.join(''));
    focus(ds.length >= length ? length - 1 : ds.length);
  };

  return (
    <Box role="group" aria-label={label} className="flex justify-center gap-3">
      {digits.map((d, i) => (
        <InputBase
          key={i}
          inputRef={(el: HTMLInputElement | null) => {
            refs.current[i] = el;
          }}
          value={d}
          disabled={disabled}
          autoFocus={autoFocus && i === 0}
          onChange={(e) => handleChange(i, e.target.value)}
          onKeyDown={(e) => handleKey(i, e as KeyboardEvent<HTMLInputElement>)}
          onPaste={(e) => handlePaste(e as ClipboardEvent<HTMLInputElement>)}
          onFocus={(e) => (e.target as HTMLInputElement).select()}
          inputProps={{
            inputMode: 'numeric',
            pattern: '[0-9]*',
            maxLength: length,
            autoComplete: i === 0 ? 'one-time-code' : 'off',
            'aria-label': `${label} ${i + 1}`,
            style: { textAlign: 'center' },
          }}
          sx={{
            width: 60,
            height: 68,
            fontSize: 30,
            fontWeight: 700,
            borderRadius: 1,
            border: 2,
            borderColor: error ? 'error.main' : d ? 'primary.main' : 'divider',
            bgcolor: 'background.paper',
            '&.Mui-focused': { borderColor: error ? 'error.main' : 'primary.main', boxShadow: (t) => `0 0 0 3px ${t.palette.primary.main}33` },
          }}
        />
      ))}
    </Box>
  );
}
