import { useCallback, useEffect, useRef, useState } from 'react';
import { Box, Button, InputAdornment, TextField } from '@mui/material';
import QrCodeScannerIcon from '@mui/icons-material/QrCodeScanner';
import PhotoCameraOutlinedIcon from '@mui/icons-material/PhotoCameraOutlined';
import { useTranslation } from 'react-i18next';
import { CameraScanner, hasBarcodeDetector } from './CameraScanner';

/**
 * Scanner input. Hardware barcode scanners act as keyboards ("type the code + Enter"), so the input submits
 * on Enter and, with `keepFocus`, takes focus back whenever nothing else (another field, a dialog) holds it.
 * A camera button appears only where BarcodeDetector is supported.
 */
export function ScanInput({
  onScan,
  keepFocus,
  disabled,
  label,
  big,
  autoFocus = true,
}: {
  onScan: (code: string) => void;
  keepFocus?: boolean;
  disabled?: boolean;
  label?: string;
  big?: boolean;
  autoFocus?: boolean;
}) {
  const { t } = useTranslation('warehouse');
  const ref = useRef<HTMLInputElement>(null);
  const [value, setValue] = useState('');
  const [camera, setCamera] = useState(false);
  const cameraSupported = hasBarcodeDetector();

  const refocus = useCallback(() => {
    if (!keepFocus || disabled || camera) return;
    window.setTimeout(() => {
      const active = document.activeElement as HTMLElement | null;
      const busy = active && active !== document.body && active.tagName !== 'BUTTON' && active !== ref.current;
      // Never steal focus from another input or an open dialog.
      if (!busy && !document.querySelector('.MuiDialog-root')) ref.current?.focus();
    }, 60);
  }, [keepFocus, disabled, camera]);

  useEffect(() => {
    if (!keepFocus) return;
    const onClick = () => refocus();
    document.addEventListener('click', onClick);
    return () => document.removeEventListener('click', onClick);
  }, [keepFocus, refocus]);

  const submit = () => {
    const code = value.trim();
    if (!code) return;
    setValue('');
    onScan(code);
    refocus();
  };

  const onDetected = useCallback(
    (code: string) => {
      onScan(code);
    },
    [onScan],
  );

  return (
    <Box className="flex items-stretch gap-2">
      <TextField
        inputRef={ref}
        value={value}
        disabled={disabled}
        autoFocus={autoFocus}
        onChange={(e) => setValue(e.target.value)}
        onBlur={refocus}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            submit();
          }
        }}
        label={label}
        placeholder={t('scan.placeholder')}
        autoComplete="off"
        slotProps={{
          htmlInput: { inputMode: 'search', enterKeyHint: 'go', 'aria-label': label ?? t('scan.placeholder'), style: big ? { fontSize: 20, paddingTop: 16, paddingBottom: 16 } : undefined },
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <QrCodeScannerIcon />
              </InputAdornment>
            ),
          },
        }}
      />
      {cameraSupported && (
        <Button variant="outlined" onClick={() => setCamera(true)} disabled={disabled} aria-label={t('scan.camera')} sx={{ minWidth: big ? 64 : 48 }}>
          <PhotoCameraOutlinedIcon />
        </Button>
      )}
      {cameraSupported && (
        <CameraScanner
          open={camera}
          onDetected={onDetected}
          onClose={() => {
            setCamera(false);
            refocus();
          }}
        />
      )}
    </Box>
  );
}
