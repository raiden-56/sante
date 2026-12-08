/** Groups permission codes (`resource:action[:scope]`) by resource, sorted, for the roles editor. */
export function groupPermissions(codes: string[]): Array<{ resource: string; codes: string[] }> {
  const map = new Map<string, string[]>();
  for (const c of codes) {
    const resource = c.split(':')[0] ?? c;
    const list = map.get(resource) ?? [];
    list.push(c);
    map.set(resource, list);
  }
  return [...map.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([resource, list]) => ({ resource, codes: list.sort() }));
}

/** Sets compare equal regardless of order. */
export const sameSet = (a: string[], b: string[]) => a.length === b.length && a.every((x) => b.includes(x));

/** Human label for a permission code: "shop-inventory:manage:own" → "manage (own)". */
export function actionLabel(code: string): string {
  const [, action = '', scope] = code.split(':');
  return scope ? `${action} (${scope})` : action;
}
