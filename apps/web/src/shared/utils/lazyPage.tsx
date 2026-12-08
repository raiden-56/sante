import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { LoadingSkeleton } from '@/shared/components/Feedback';

/**
 * Code-split a page that is a named export:
 *   const OrdersPage = lazyNamed(() => import('./pages/OrdersPage'), 'OrdersPage');
 */
export function lazyNamed<M extends Record<string, unknown>, K extends keyof M>(factory: () => Promise<M>, name: K) {
  return lazy(async () => ({ default: (await factory())[name] as ComponentType }));
}

/** Renders a lazy page with a skeleton while its chunk loads. */
export function page(Component: ComponentType, fallback: ReactNode = <LoadingSkeleton variant="detail" />) {
  return (
    <Suspense fallback={fallback}>
      <Component />
    </Suspense>
  );
}
