import type { NotificationDTO, Paged } from '@santhe/shared';
import { baseApi, unwrap } from './baseApi';

/** Contract implemented by apps/api/src/modules/users/me.routes.ts */
export const notificationsApi = baseApi.injectEndpoints({
  endpoints: (b) => ({
    notifications: b.query<Paged<NotificationDTO>, { page?: number }>({
      query: ({ page = 1 }) => `/me/notifications?page=${page}&pageSize=20`,
      providesTags: ['Notification'],
    }),
    unreadCount: b.query<number, void>({
      query: () => '/me/notifications/unread-count',
      transformResponse: (r: { data: { count: number } }) => r.data.count,
      providesTags: ['Notification'],
    }),
    markRead: b.mutation<{ updated: number }, { ids?: string[] }>({
      query: (body) => ({ url: '/me/notifications/read', method: 'POST', body }),
      transformResponse: unwrap,
      invalidatesTags: ['Notification'],
    }),
  }),
});

export const { useNotificationsQuery, useUnreadCountQuery, useMarkReadMutation } = notificationsApi;
