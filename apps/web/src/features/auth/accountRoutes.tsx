import type { ComponentType } from 'react';
import type { RouteObject } from 'react-router-dom';
import { RequireAuth } from '@/shared/components/Guards';
import { lazyNamed, page } from '@/shared/utils/lazyPage';

const AccountHomePage = lazyNamed(() => import('./pages/account/AccountHomePage'), 'AccountHomePage');
const ProfilePage = lazyNamed(() => import('./pages/account/ProfilePage'), 'ProfilePage');
const SecurityPage = lazyNamed(() => import('./pages/account/SecurityPage'), 'SecurityPage');
const NotificationSettingsPage = lazyNamed(() => import('./pages/account/NotificationSettingsPage'), 'NotificationSettingsPage');
const PaymentsPage = lazyNamed(() => import('./pages/account/PaymentsPage'), 'PaymentsPage');
const LanguagePage = lazyNamed(() => import('./pages/account/LanguagePage'), 'LanguagePage');

const guard = (C: ComponentType) => <RequireAuth>{page(C)}</RequireAuth>;

/** Account child routes (relative paths), mounted inside the customer layout. */
export const accountChildRoutes: RouteObject[] = [
  { path: 'account', element: guard(AccountHomePage) },
  { path: 'account/profile', element: guard(ProfilePage) },
  { path: 'account/security', element: guard(SecurityPage) },
  { path: 'account/notifications', element: guard(NotificationSettingsPage) },
  { path: 'account/payments', element: guard(PaymentsPage) },
  { path: 'account/language', element: guard(LanguagePage) },
];
