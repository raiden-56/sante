import { baseApi, unwrap } from '@/shared/api/baseApi';

export interface ApprovalCounts {
  shops: number;
  riders: number;
  merchantQrs: number;
  total: number;
  openRefunds: number;
  openTickets: number;
}

/** Badge counts for the admin navigation (GET /admin/approvals/counts). */
export const shellApi = baseApi.injectEndpoints({
  endpoints: (b) => ({
    approvalCounts: b.query<ApprovalCounts, void>({
      query: () => '/admin/approvals/counts',
      transformResponse: unwrap<ApprovalCounts>,
      providesTags: [{ type: 'Admin', id: 'COUNTS' }],
    }),
  }),
});

export const { useApprovalCountsQuery } = shellApi;
