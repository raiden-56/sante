import type {
  AuthResponseDTO,
  AuthUserDTO,
  Paged,
  PasskeyDTO,
  PaymentStatus,
  PaymentType,
  SessionDTO,
} from '@santhe/shared';
import type {
  AuthenticationResponseJSON,
  PublicKeyCredentialCreationOptionsJSON,
  PublicKeyCredentialRequestOptionsJSON,
  RegistrationResponseJSON,
} from '@simplewebauthn/browser';
import { baseApi, unwrap } from '@/shared/api/baseApi';

/** Contract: apps/api/src/modules/auth/auth.routes.ts and users/me.routes.ts (docs/api/auth.md). */

export interface OtpRequestResult {
  sentTo: string;
  expiresInSeconds: number;
  resendAfterSeconds: number;
  /** Present only in development while SMS is pending configuration. */
  devCode?: string;
}

export interface NotificationPrefs {
  orderUpdates: boolean;
  promotions: boolean;
  push: boolean;
  sms: boolean;
  email: boolean;
}

export interface MyPaymentDTO {
  id: string;
  orderId: string;
  orderNumber: string;
  sourceName: string;
  type: PaymentType;
  status: PaymentStatus;
  amountPaise: number;
  createdAt: string;
}

export interface PushSubscriptionBody {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}


export const authApi = baseApi.injectEndpoints({
  endpoints: (b) => ({
    // ── Sign-in ──
    otpRequest: b.mutation<OtpRequestResult, { phone: string }>({
      query: (body) => ({ url: '/auth/otp/request', method: 'POST', body }),
      transformResponse: unwrap,
    }),
    otpVerify: b.mutation<AuthResponseDTO, { phone: string; code: string; fullName?: string }>({
      query: (body) => ({ url: '/auth/otp/verify', method: 'POST', body }),
      transformResponse: unwrap,
    }),
    login: b.mutation<AuthResponseDTO, { email: string; password: string }>({
      query: (body) => ({ url: '/auth/login', method: 'POST', body }),
      transformResponse: unwrap,
    }),
    register: b.mutation<AuthResponseDTO, { fullName: string; email: string; phone?: string; password: string }>({
      query: (body) => ({ url: '/auth/register', method: 'POST', body }),
      transformResponse: unwrap,
    }),
    forgotPassword: b.mutation<{ message: string }, { email: string }>({
      query: (body) => ({ url: '/auth/forgot-password', method: 'POST', body }),
      transformResponse: unwrap,
    }),
    resetPassword: b.mutation<{ message: string }, { token: string; password: string }>({
      query: (body) => ({ url: '/auth/reset-password', method: 'POST', body }),
      transformResponse: unwrap,
    }),
    passkeyLoginOptions: b.mutation<PublicKeyCredentialRequestOptionsJSON, void>({
      query: () => ({ url: '/auth/passkeys/login/options', method: 'POST' }),
      transformResponse: unwrap,
    }),
    passkeyLoginVerify: b.mutation<AuthResponseDTO, { response: AuthenticationResponseJSON }>({
      query: (body) => ({ url: '/auth/passkeys/login/verify', method: 'POST', body }),
      transformResponse: unwrap,
    }),
    logout: b.mutation<{ signedOut: boolean }, void>({
      query: () => ({ url: '/auth/logout', method: 'POST' }),
      transformResponse: unwrap,
    }),

    // ── Account ──
    me: b.query<AuthUserDTO, void>({
      query: () => '/auth/me',
      transformResponse: unwrap,
      providesTags: ['Me'],
    }),
    updateProfile: b.mutation<AuthUserDTO, { fullName?: string; email?: string; locale?: 'en' | 'kn' }>({
      query: (body) => ({ url: '/me', method: 'PATCH', body }),
      transformResponse: unwrap,
      invalidatesTags: ['Me'],
    }),
    changePassword: b.mutation<AuthUserDTO, { currentPassword?: string; newPassword: string }>({
      query: (body) => ({ url: '/auth/change-password', method: 'POST', body }),
      transformResponse: unwrap,
      invalidatesTags: ['Me', 'Session'],
    }),

    // ── Passkeys ──
    passkeys: b.query<PasskeyDTO[], void>({
      query: () => '/me/passkeys',
      transformResponse: unwrap,
      providesTags: ['Passkey'],
    }),
    passkeyRegisterOptions: b.mutation<PublicKeyCredentialCreationOptionsJSON, void>({
      query: () => ({ url: '/auth/passkeys/register/options', method: 'POST' }),
      transformResponse: unwrap,
    }),
    passkeyRegisterVerify: b.mutation<PasskeyDTO, { response: RegistrationResponseJSON; nickname?: string }>({
      query: (body) => ({ url: '/auth/passkeys/register/verify', method: 'POST', body }),
      transformResponse: unwrap,
      invalidatesTags: ['Passkey', 'Me'],
    }),
    renamePasskey: b.mutation<PasskeyDTO, { id: string; nickname: string }>({
      query: ({ id, nickname }) => ({ url: `/me/passkeys/${id}`, method: 'PATCH', body: { nickname } }),
      transformResponse: unwrap,
      invalidatesTags: ['Passkey'],
    }),
    deletePasskey: b.mutation<{ deleted: boolean }, string>({
      query: (id) => ({ url: `/me/passkeys/${id}`, method: 'DELETE' }),
      transformResponse: unwrap,
      invalidatesTags: ['Passkey', 'Me'],
    }),

    // ── Sessions ──
    sessions: b.query<SessionDTO[], void>({
      query: () => '/me/sessions',
      transformResponse: unwrap,
      providesTags: ['Session'],
    }),
    revokeSession: b.mutation<{ revoked: boolean; current: boolean }, string>({
      query: (id) => ({ url: `/me/sessions/${id}`, method: 'DELETE' }),
      transformResponse: unwrap,
      invalidatesTags: ['Session'],
    }),
    revokeOtherSessions: b.mutation<{ revoked: number }, void>({
      query: () => ({ url: '/me/sessions/revoke-others', method: 'POST' }),
      transformResponse: unwrap,
      invalidatesTags: ['Session'],
    }),

    // ── Notifications ──
    notificationPrefs: b.query<NotificationPrefs, void>({
      query: () => '/me/notification-preferences',
      transformResponse: unwrap,
      providesTags: ['Setting'],
    }),
    saveNotificationPrefs: b.mutation<NotificationPrefs, NotificationPrefs>({
      query: (body) => ({ url: '/me/notification-preferences', method: 'PUT', body }),
      transformResponse: unwrap,
      invalidatesTags: ['Setting'],
    }),
    pushPublicKey: b.query<{ enabled: boolean; publicKey: string | null }, void>({
      query: () => '/me/push/public-key',
      transformResponse: unwrap,
    }),
    pushSubscribe: b.mutation<{ subscribed: boolean }, PushSubscriptionBody>({
      query: (body) => ({ url: '/me/push/subscribe', method: 'POST', body }),
      transformResponse: unwrap,
    }),
    pushUnsubscribe: b.mutation<{ removed: number }, { endpoint: string }>({
      query: (body) => ({ url: '/me/push/subscribe', method: 'DELETE', body }),
      transformResponse: unwrap,
    }),

    // ── Payments ──
    myPayments: b.query<Paged<MyPaymentDTO>, { page: number }>({
      query: ({ page }) => `/me/payments?page=${page}&pageSize=20`,
      providesTags: ['Payment'],
    }),
  }),
});

export const {
  useOtpRequestMutation,
  useOtpVerifyMutation,
  useLoginMutation,
  useRegisterMutation,
  useForgotPasswordMutation,
  useResetPasswordMutation,
  usePasskeyLoginOptionsMutation,
  usePasskeyLoginVerifyMutation,
  useLogoutMutation,
  useMeQuery,
  useLazyMeQuery,
  useUpdateProfileMutation,
  useChangePasswordMutation,
  usePasskeysQuery,
  usePasskeyRegisterOptionsMutation,
  usePasskeyRegisterVerifyMutation,
  useRenamePasskeyMutation,
  useDeletePasskeyMutation,
  useSessionsQuery,
  useRevokeSessionMutation,
  useRevokeOtherSessionsMutation,
  useNotificationPrefsQuery,
  useSaveNotificationPrefsMutation,
  usePushPublicKeyQuery,
  usePushSubscribeMutation,
  usePushUnsubscribeMutation,
  useMyPaymentsQuery,
} = authApi;
