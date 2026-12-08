import { useEffect, useRef, useState } from 'react';
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle } from '@mui/material';
import { useTranslation } from 'react-i18next';

/** Minimal typing for the Shape Detection API (not yet in lib.dom). */
interface DetectedBarcode {
  rawValue: string;
}
interface BarcodeDetectorLike {
  detect(source: CanvasImageSource): Promise<DetectedBarcode[]>;
}
type BarcodeDetectorCtor = new (opts?: { formats?: string[] }) => BarcodeDetectorLike;

/** Feature-detect camera barcode scanning. Browsers without it fall back to typing / hardware scanners. */
export function hasBarcodeDetector(): boolean {
  return typeof window !== 'undefined' && 'BarcodeDetector' in window && !!navigator.mediaDevices?.getUserMedia;
}

const FORMATS = ['ean_13', 'ean_8', 'upc_a', 'upc_e', 'code_128', 'code_39', 'qr_code'];

/**
 * Full-screen camera scanner. Opens the rear camera, runs BarcodeDetector a few times a second and
 * reports the first code. Camera tracks are always stopped when the dialog closes.
 */
export function CameraScanner({ open, onDetected, onClose }: { open: boolean; onDetected: (code: string) => void; onClose: () => void }) {
  const { t } = useTranslation('warehouse');
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    let stream: MediaStream | null = null;
    let timer: number | undefined;
    let stopped = false;
    let last = '';
    setError(null);

    const start = async () => {
      try {
        const Ctor = (window as unknown as { BarcodeDetector: BarcodeDetectorCtor }).BarcodeDetector;
        const detector = new Ctor({ formats: FORMATS });
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false });
        if (stopped) return;
        const v = video.current;
        if (!v) return;
        v.srcObject = stream;
        await v.play();
        const tick = async () => {
          if (stopped) return;
          try {
            if (v.readyState >= 2) {
              const codes = await detector.detect(v);
              const code = codes[0]?.rawValue?.trim();
              if (code && code !== last) {
                last = code;
                onDetected(code);
                // Allow the same code again after a short pause (picking 2 of the same item).
                window.setTimeout(() => (last = ''), 1200);
              }
            }
          } catch {
            /* a frame failed to decode – keep scanning */
          }
          timer = window.setTimeout(() => void tick(), 250);
        };
        void tick();
      } catch {
        setError(t('scan.cameraDenied'));
      }
    };
    void start();

    return () => {
      stopped = true;
      if (timer) window.clearTimeout(timer);
      stream?.getTracks().forEach((tr) => tr.stop());
      if (video.current) video.current.srcObject = null;
    };
  }, [open, onDetected, t]);

  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="sm">
      <DialogTitle>{t('scan.cameraTitle')}</DialogTitle>
      <DialogContent>
        {error ? (
          <Alert severity="warning">{error}</Alert>
        ) : (
          <Box sx={{ position: 'relative', borderRadius: 1, overflow: 'hidden', bgcolor: 'common.black', aspectRatio: '4 / 3' }}>
            <Box component="video" ref={video} muted playsInline sx={{ width: '100%', height: '100%', objectFit: 'cover' }} />
            <Box sx={{ position: 'absolute', left: '10%', right: '10%', top: '45%', height: 3, bgcolor: 'secondary.main', opacity: 0.8 }} aria-hidden />
          </Box>
        )}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} size="large">
          {t('scan.stop')}
        </Button>
      </DialogActions>
    </Dialog>
  );
}
