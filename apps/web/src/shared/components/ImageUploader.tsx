import { useRef, useState } from 'react';
import { Box, Button, CircularProgress, FormHelperText, IconButton, Typography } from '@mui/material';
import AddPhotoAlternateOutlinedIcon from '@mui/icons-material/AddPhotoAlternateOutlined';
import CloseIcon from '@mui/icons-material/Close';
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined';
import { uploadFile, type UploadFolder } from '@/shared/api/upload';

/**
 * Upload with previews. Controlled: `value` is the list of uploaded URLs.
 * Accepts images (and PDFs when `allowPdf`), uploads immediately, shows progress and errors.
 */
export function ImageUploader({
  value,
  onChange,
  folder,
  max = 1,
  label = 'Upload image',
  allowPdf,
  error,
  helperText,
}: {
  value: string[];
  onChange: (urls: string[]) => void;
  folder: UploadFolder;
  max?: number;
  label?: string;
  allowPdf?: boolean;
  error?: boolean;
  helperText?: string;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setUploadError(null);
    setBusy(true);
    try {
      const room = max - value.length;
      const uploaded: string[] = [];
      for (const f of Array.from(files).slice(0, room)) {
        if (f.size > 5 * 1024 * 1024) throw new Error(`${f.name} is larger than 5 MB`);
        uploaded.push((await uploadFile(f, folder)).url);
      }
      onChange([...value, ...uploaded]);
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : 'Upload failed');
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
    }
  };

  return (
    <Box>
      <Box className="flex flex-wrap gap-2">
        {value.map((url) => (
          <Box key={url} sx={{ position: 'relative', width: 96, height: 96, borderRadius: 1, overflow: 'hidden', border: 1, borderColor: 'divider', bgcolor: 'background.default' }}>
            {/\.pdf($|\?)/i.test(url) ? (
              <Box className="flex h-full flex-col items-center justify-center gap-1 p-1 text-center">
                <DescriptionOutlinedIcon color="action" />
                <Typography variant="caption">PDF</Typography>
              </Box>
            ) : (
              <Box component="img" src={url} alt="Uploaded preview" sx={{ width: '100%', height: '100%', objectFit: 'cover' }} loading="lazy" />
            )}
            <IconButton
              size="small"
              aria-label="Remove file"
              onClick={() => onChange(value.filter((v) => v !== url))}
              sx={{ position: 'absolute', top: 2, right: 2, bgcolor: 'background.paper', '&:hover': { bgcolor: 'background.paper' } }}
            >
              <CloseIcon fontSize="small" />
            </IconButton>
          </Box>
        ))}
        {value.length < max && (
          <Button
            variant="outlined"
            onClick={() => input.current?.click()}
            disabled={busy}
            sx={{ width: 96, height: 96, flexDirection: 'column', gap: 0.5, borderStyle: 'dashed', fontSize: 12 }}
          >
            {busy ? <CircularProgress size={22} /> : <AddPhotoAlternateOutlinedIcon />}
            {busy ? 'Uploading' : label}
          </Button>
        )}
      </Box>
      <input
        ref={input}
        type="file"
        hidden
        multiple={max > 1}
        accept={allowPdf ? 'image/jpeg,image/png,image/webp,application/pdf' : 'image/jpeg,image/png,image/webp'}
        onChange={(e) => void pick(e.target.files)}
      />
      {(uploadError || helperText) && <FormHelperText error={!!uploadError || error}>{uploadError ?? helperText}</FormHelperText>}
    </Box>
  );
}
