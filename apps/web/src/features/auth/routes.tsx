import type { RouteObject } from 'react-router-dom';
import { lazyNamed, page } from '@/shared/utils/lazyPage';

const LoginPage = lazyNamed(() => import('./pages/LoginPage'), 'LoginPage');
const RegisterPage = lazyNamed(() => import('./pages/RegisterPage'), 'RegisterPage');
const ForgotPasswordPage = lazyNamed(() => import('./pages/PasswordResetPages'), 'ForgotPasswordPage');
const ResetPasswordPage = lazyNamed(() => import('./pages/PasswordResetPages'), 'ResetPasswordPage');

/** Public auth screens. Each renders its own AuthLayout. */
export const authRoutes: RouteObject[] = [
  { path: '/login', element: page(LoginPage) },
  { path: '/register', element: page(RegisterPage) },
  { path: '/forgot-password', element: page(ForgotPasswordPage) },
  { path: '/reset-password', element: page(ResetPasswordPage) },
];
