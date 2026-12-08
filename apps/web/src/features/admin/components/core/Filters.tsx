import { useEffect, useState } from 'react';
import { InputAdornment, MenuItem, TextField } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import { useTranslation } from 'react-i18next';
import { useListParams } from '../../hooks/useListParams';

/** Search box bound to the `q` URL param (debounced 350 ms). */
export function SearchBox({ placeholder, param = 'q', width = 240 }: { placeholder?: string; param?: string; width?: number }) {
  const { t } = useTranslation('admin');
  const lp = useListParams();
  const current = lp.get(param) ?? '';
  const [value, setValue] = useState(current);
  useEffect(() => setValue(current), [current]);
  useEffect(() => {
    if (value === current) return;
    const id = setTimeout(() => lp.set({ [param]: value.trim() || undefined }), 350);
    return () => clearTimeout(id);
  }, [value, current, lp, param]);
  return (
    <TextField
      size="small"
      value={value}
      onChange={(e) => setValue(e.target.value)}
      placeholder={placeholder ?? t('common.search')}
      fullWidth={false}
      sx={{ width: { xs: '100%', sm: width } }}
      slotProps={{
        htmlInput: { 'aria-label': placeholder ?? t('common.search') },
        input: {
          startAdornment: (
            <InputAdornment position="start">
              <SearchIcon fontSize="small" />
            </InputAdornment>
          ),
        },
      }}
    />
  );
}

/** Single-choice filter bound to a URL param. Empty value = all. */
export function FilterSelect({ label, param, options, width = 170 }: { label: string; param: string; options: Array<{ value: string; label: string }>; width?: number }) {
  const { t } = useTranslation('admin');
  const lp = useListParams();
  return (
    <TextField
      select
      size="small"
      label={label}
      value={lp.get(param) ?? ''}
      onChange={(e) => lp.set({ [param]: e.target.value || undefined })}
      fullWidth={false}
      sx={{ width: { xs: '100%', sm: width } }}
    >
      <MenuItem value="">{t('common.all')}</MenuItem>
      {options.map((o) => (
        <MenuItem key={o.value} value={o.value}>
          {o.label}
        </MenuItem>
      ))}
    </TextField>
  );
}

/** Multi-choice filter stored as a comma-separated URL param (e.g. status=CANCELLED,REJECTED). */
export function MultiFilterSelect({ label, param, options, width = 200 }: { label: string; param: string; options: Array<{ value: string; label: string }>; width?: number }) {
  const lp = useListParams();
  const value = (lp.get(param) ?? '').split(',').filter(Boolean);
  return (
    <TextField
      select
      size="small"
      label={label}
      value={value}
      onChange={(e) => {
        const v = e.target.value as unknown as string[] | string;
        const list = Array.isArray(v) ? v : String(v).split(',');
        lp.set({ [param]: list.filter(Boolean).join(',') || undefined });
      }}
      fullWidth={false}
      sx={{ width: { xs: '100%', sm: width } }}
      slotProps={{
        select: {
          multiple: true,
          renderValue: (sel) => (sel as string[]).map((s) => options.find((o) => o.value === s)?.label ?? s).join(', '),
        },
      }}
    >
      {options.map((o) => (
        <MenuItem key={o.value} value={o.value}>
          {o.label}
        </MenuItem>
      ))}
    </TextField>
  );
}
