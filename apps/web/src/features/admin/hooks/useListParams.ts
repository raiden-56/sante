import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router-dom';

export type ParamValue = string | number | boolean | null | undefined;

/**
 * List state (page, pageSize, search, filters) kept in the URL so filtered views can be shared,
 * bookmarked and survive a refresh. Changing any filter resets to page 1.
 *
 *   const lp = useListParams({ pageSize: 20 });
 *   const { data } = useXQuery(lp.query(['status', 'q']));
 *   <DataTable meta={data?.meta} onPageChange={lp.setPage} … />
 */
export function useListParams(defaults: { pageSize?: number } = {}) {
  const [params, setParams] = useSearchParams();
  const page = Math.max(1, Number(params.get('page') ?? 1) || 1);
  const pageSize = Math.min(100, Math.max(1, Number(params.get('pageSize') ?? defaults.pageSize ?? 20) || 20));

  const get = useCallback((key: string) => params.get(key) ?? undefined, [params]);

  const set = useCallback(
    (patch: Record<string, ParamValue>, opts: { resetPage?: boolean; replace?: boolean } = {}) => {
      setParams(
        (prev) => {
          const next = new URLSearchParams(prev);
          for (const [k, v] of Object.entries(patch)) {
            if (v === undefined || v === null || v === '' || v === false) next.delete(k);
            else next.set(k, String(v));
          }
          if (opts.resetPage !== false && !('page' in patch)) next.delete('page');
          return next;
        },
        { replace: opts.replace ?? true },
      );
    },
    [setParams],
  );

  const setPage = useCallback(
    (p: number, size: number) => set({ page: p > 1 ? p : undefined, pageSize: size !== (defaults.pageSize ?? 20) ? size : undefined }, { resetPage: false, replace: false }),
    [set, defaults.pageSize],
  );

  /** Builds the API query args from the URL: page, pageSize and the listed filter keys. */
  const query = useCallback(
    (keys: string[] = []) => {
      const out: Record<string, string | number> = { page, pageSize };
      for (const k of keys) {
        const v = params.get(k);
        if (v) out[k] = v;
      }
      return out;
    },
    [params, page, pageSize],
  );

  return useMemo(() => ({ params, page, pageSize, get, set, setPage, query }), [params, page, pageSize, get, set, setPage, query]);
}

/** Serialises query args to a query string for RTK Query `query: (args) => ...`. */
export function toQueryString(args: Record<string, ParamValue> | undefined): string {
  if (!args) return '';
  const sp = new URLSearchParams();
  for (const [k, v] of Object.entries(args)) {
    if (v === undefined || v === null || v === '') continue;
    sp.set(k, String(v));
  }
  const s = sp.toString();
  return s ? `?${s}` : '';
}
