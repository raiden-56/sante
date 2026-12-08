import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react';
import { Box, Button, ClickAwayListener, InputAdornment, LinearProgress, List, ListItemButton, ListItemText, ListSubheader, Paper, TextField } from '@mui/material';
import SearchIcon from '@mui/icons-material/Search';
import HistoryIcon from '@mui/icons-material/History';
import CloseIcon from '@mui/icons-material/Close';
import { useTranslation } from 'react-i18next';
import { ProductImage } from './ProductImage';

export interface SearchSuggestion {
  id: string;
  label: string;
  secondary?: string;
  href: string;
  /** When set, a small product placeholder/image is shown. */
  image?: { name: string; src?: string | null; categorySlug?: string | null };
}

export interface SearchSuggestionGroup {
  key: string;
  title: string;
  items: SearchSuggestion[];
}

export interface SearchBarProps {
  /** Initial text (e.g. the current ?q). Changing it resets the field. */
  defaultValue?: string;
  placeholder?: string;
  /** Enter / search icon. Receives the trimmed query. */
  onSubmit: (q: string) => void;
  /** Called with the trimmed query after the user pauses typing (debounced). */
  onQueryChange?: (q: string) => void;
  /** Debounce delay for `onQueryChange`. Default 250 ms. */
  debounceMs?: number;
  /** Instant suggestions for the current query, grouped (products, categories, brands, shops). */
  groups?: SearchSuggestionGroup[];
  loading?: boolean;
  /** Recent searches shown while the field is empty. */
  recent?: string[];
  onClearRecent?: () => void;
  /** Navigate to a suggestion's href. */
  onNavigate: (href: string) => void;
  autoFocus?: boolean;
  /** Compact height for the app bar. */
  dense?: boolean;
}

/**
 * Instant search field with debounced suggestions, recent searches and keyboard navigation
 * (↑/↓ to move, Enter to open, Esc to close). Works with Kannada and English input.
 */
export function SearchBar({
  defaultValue = '',
  placeholder,
  onSubmit,
  onQueryChange,
  debounceMs = 250,
  groups = [],
  loading,
  recent = [],
  onClearRecent,
  onNavigate,
  autoFocus,
  dense,
}: SearchBarProps) {
  const { t } = useTranslation('customer');
  const [value, setValue] = useState(defaultValue);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => setValue(defaultValue), [defaultValue]);

  useEffect(() => {
    if (!onQueryChange) return;
    const q = value.trim();
    const timer = setTimeout(() => onQueryChange(q), debounceMs);
    return () => clearTimeout(timer);
  }, [value, onQueryChange, debounceMs]);

  const trimmed = value.trim();
  const showRecent = !trimmed && recent.length > 0;
  const flat = useMemo<SearchSuggestion[]>(() => {
    if (showRecent) return recent.map((r) => ({ id: `recent:${r}`, label: r, href: `/search?q=${encodeURIComponent(r)}` }));
    const items = groups.flatMap((g) => g.items);
    if (trimmed) items.push({ id: 'search-all', label: t('search.searchFor', { q: trimmed }), href: `/search?q=${encodeURIComponent(trimmed)}` });
    return items;
  }, [groups, recent, showRecent, trimmed, t]);

  const close = () => {
    setOpen(false);
    setActive(-1);
  };

  const go = (s: SearchSuggestion) => {
    close();
    if (s.id === 'search-all' || s.id.startsWith('recent:')) onSubmit(s.id === 'search-all' ? trimmed : s.label);
    else onNavigate(s.href);
    inputRef.current?.blur();
  };

  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(flat.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(-1, i - 1));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      const chosen = active >= 0 ? flat[active] : undefined;
      if (chosen) go(chosen);
      else if (trimmed) {
        close();
        onSubmit(trimmed);
        inputRef.current?.blur();
      }
    } else if (e.key === 'Escape') {
      close();
    }
  };

  const optionId = (i: number) => `${listId}-opt-${i}`;
  let index = -1;
  const renderItem = (s: SearchSuggestion) => {
    index += 1;
    const i = index;
    return (
      <ListItemButton
        key={s.id}
        id={optionId(i)}
        role="option"
        aria-selected={active === i}
        selected={active === i}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => go(s)}
        sx={{ gap: 1.25, py: 0.75 }}
      >
        {s.image ? (
          <ProductImage name={s.image.name} src={s.image.src} categorySlug={s.image.categorySlug} size={32} />
        ) : s.id.startsWith('recent:') ? (
          <HistoryIcon fontSize="small" color="action" />
        ) : (
          <SearchIcon fontSize="small" color="action" />
        )}
        <ListItemText primary={s.label} secondary={s.secondary} slotProps={{ primary: { fontSize: 14, noWrap: true }, secondary: { fontSize: 12, noWrap: true } }} />
      </ListItemButton>
    );
  };

  const hasContent = showRecent || (trimmed.length > 0 && (groups.some((g) => g.items.length) || !loading));

  return (
    <ClickAwayListener onClickAway={close}>
      <Box sx={{ position: 'relative', width: '100%' }}>
        <TextField
          inputRef={inputRef}
          value={value}
          autoFocus={autoFocus}
          placeholder={placeholder ?? t('search.placeholder')}
          onChange={(e) => {
            setValue(e.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onKeyDown={onKeyDown}
          size={dense ? 'small' : 'medium'}
          slotProps={{
            htmlInput: {
              role: 'combobox',
              'aria-expanded': open && hasContent,
              'aria-controls': listId,
              'aria-autocomplete': 'list',
              'aria-activedescendant': active >= 0 ? optionId(active) : undefined,
              'aria-label': t('search.title'),
              enterKeyHint: 'search',
              type: 'search',
            },
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon color="action" />
                </InputAdornment>
              ),
              endAdornment: value ? (
                <InputAdornment position="end">
                  <Button
                    size="small"
                    onClick={() => {
                      setValue('');
                      inputRef.current?.focus();
                    }}
                    sx={{ minWidth: 0, p: 0.5 }}
                    aria-label={t('search.clearRecent')}
                  >
                    <CloseIcon fontSize="small" />
                  </Button>
                </InputAdornment>
              ) : undefined,
              sx: { borderRadius: '4px', bgcolor: 'background.paper' },
            },
          }}
        />
        {open && hasContent && (
          <Paper
            elevation={6}
            sx={{ position: 'absolute', top: 'calc(100% + 6px)', left: 0, right: 0, zIndex: (th) => th.zIndex.modal, maxHeight: '70vh', overflowY: 'auto', borderRadius: 1 }}
          >
            {loading && <LinearProgress sx={{ height: 2 }} />}
            <List id={listId} role="listbox" dense disablePadding>
              {showRecent ? (
                <>
                  <ListSubheader className="flex items-center justify-between" sx={{ lineHeight: '36px' }}>
                    {t('search.recent')}
                    {onClearRecent && (
                      <Button size="small" onMouseDown={(e) => e.preventDefault()} onClick={onClearRecent}>
                        {t('search.clearRecent')}
                      </Button>
                    )}
                  </ListSubheader>
                  {flat.map(renderItem)}
                </>
              ) : (
                <>
                  {groups
                    .filter((g) => g.items.length > 0)
                    .map((g) => (
                      <Box key={g.key} component="li" sx={{ listStyle: 'none' }}>
                        <ListSubheader sx={{ lineHeight: '32px' }}>{g.title}</ListSubheader>
                        <Box component="ul" sx={{ p: 0, m: 0 }}>
                          {g.items.map(renderItem)}
                        </Box>
                      </Box>
                    ))}
                  {!loading && !groups.some((g) => g.items.length) && (
                    <ListSubheader sx={{ lineHeight: '36px', color: 'text.secondary' }}>{t('search.noResults', { q: trimmed })}</ListSubheader>
                  )}
                  {trimmed && renderItem(flat[flat.length - 1]!)}
                </>
              )}
            </List>
          </Paper>
        )}
      </Box>
    </ClickAwayListener>
  );
}
