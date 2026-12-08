/** localStorage wrapper that never throws (private mode, quota, disabled storage). */
export const storage = {
  get<T>(key: string): T | null {
    try {
      const raw = localStorage.getItem(`santhe:${key}`);
      return raw ? (JSON.parse(raw) as T) : null;
    } catch {
      return null;
    }
  },
  set(key: string, value: unknown) {
    try {
      if (value === null || value === undefined) localStorage.removeItem(`santhe:${key}`);
      else localStorage.setItem(`santhe:${key}`, JSON.stringify(value));
    } catch {
      /* ignore */
    }
  },
};
