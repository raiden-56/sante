import type {
  ApprovalStatus,
  AssignmentDTO,
  Paged,
  PaymentDTO,
  TicketCategory,
  TicketDTO,
  VehicleType,
} from '@santhe/shared';
import { baseApi, unwrap } from '@/shared/api/baseApi';

/** GET /delivery/me – the rider's own application/profile (null when the user never applied). */
export interface RiderProfile {
  userId: string;
  status: ApprovalStatus;
  vehicleType: VehicleType;
  vehicleNumber: string;
  licenceNumber: string;
  documents: Array<{ type: string; url: string; verified?: boolean }> | null;
  isOnline: boolean;
  currentLat: number | null;
  currentLng: number | null;
  lastSeenAt: string | null;
  homeZoneId: string | null;
  homeZone?: { name: string } | null;
  rating: number;
  cashInHandPaise: number;
  rejectionReason: string | null;
  createdAt: string;
}

export interface RiderEarnings {
  todayPaise: number;
  todayDeliveries: number;
  weekPaise: number;
  weekDeliveries: number;
  totalPaise: number;
  totalDeliveries: number;
  cashInHandPaise: number;
  isOnline: boolean;
  recent: Array<{ orderId: string; totalPaise: number; createdAt: string; isPaidOut: boolean }>;
}

export interface RiderRegistrationBody {
  vehicleType: VehicleType;
  vehicleNumber: string;
  licenceNumber: string;
  homeZoneId?: string | null;
  documents: Array<{ type: 'DRIVING_LICENCE' | 'AADHAAR_MASKED' | 'RC' | 'PHOTO'; url: string }>;
}

/**
 * Public GET /locations (owned by the locations module). Shape assumed defensively:
 * locations, each optionally carrying its service zones.
 */
export interface PublicLocation {
  id: string;
  name: string;
  nameKn?: string | null;
  zones?: Array<{ id: string; name: string; isActive?: boolean }> | null;
}

export interface TicketBody {
  orderId?: string | null;
  category: TicketCategory;
  subject: string;
  description: string;
  attachments: string[];
}

export const deliveryApi = baseApi.injectEndpoints({
  endpoints: (b) => ({
    riderMe: b.query<RiderProfile | null, void>({
      query: () => '/delivery/me',
      transformResponse: (r: { data: RiderProfile | null }) => r.data ?? null,
      providesTags: ['Rider'],
    }),
    registerRider: b.mutation<RiderProfile, RiderRegistrationBody>({
      query: (body) => ({ url: '/delivery/register', method: 'POST', body }),
      transformResponse: unwrap,
      invalidatesTags: ['Rider'],
    }),
    setAvailability: b.mutation<{ isOnline: boolean }, boolean>({
      query: (isOnline) => ({ url: '/delivery/availability', method: 'PATCH', body: { isOnline } }),
      transformResponse: unwrap,
      async onQueryStarted(_arg, { dispatch, queryFulfilled }) {
        try {
          const { data } = await queryFulfilled;
          dispatch(
            deliveryApi.util.updateQueryData('riderMe', undefined, (draft) => {
              if (draft) draft.isOnline = data.isOnline;
            }),
          );
        } catch {
          /* error is shown by the caller */
        }
      },
      invalidatesTags: ['Assignment'],
    }),
    postLocation: b.mutation<{ ok: boolean }, { lat: number; lng: number }>({
      query: (body) => ({ url: '/delivery/location', method: 'POST', body }),
      transformResponse: unwrap,
    }),
    assignments: b.query<AssignmentDTO[], 'active' | 'history'>({
      query: (scope) => `/delivery/assignments?scope=${scope}`,
      transformResponse: (r: { data: AssignmentDTO[] }) => r.data,
      providesTags: (r) => ['Assignment', ...(r ?? []).map((a) => ({ type: 'Order' as const, id: a.order.id }))],
    }),
    assignment: b.query<AssignmentDTO, string>({
      query: (id) => `/delivery/assignments/${id}`,
      transformResponse: unwrap,
      providesTags: (r, _e, id) => [{ type: 'Assignment', id }, ...(r ? [{ type: 'Order' as const, id: r.order.id }] : [])],
    }),
    respondToOffer: b.mutation<AssignmentDTO | null, { id: string; accept: boolean; reason?: string }>({
      query: ({ id, ...body }) => ({ url: `/delivery/assignments/${id}/respond`, method: 'POST', body }),
      transformResponse: (r: { data: AssignmentDTO | null }) => r.data,
      invalidatesTags: ['Assignment'],
    }),
    confirmPickup: b.mutation<AssignmentDTO, string>({
      query: (id) => ({ url: `/delivery/assignments/${id}/pickup`, method: 'POST' }),
      transformResponse: unwrap,
      invalidatesTags: ['Assignment'],
    }),
    startTrip: b.mutation<AssignmentDTO, string>({
      query: (id) => ({ url: `/delivery/assignments/${id}/start`, method: 'POST' }),
      transformResponse: unwrap,
      invalidatesTags: ['Assignment'],
    }),
    completeDelivery: b.mutation<AssignmentDTO, { id: string; otp: string }>({
      query: ({ id, otp }) => ({ url: `/delivery/assignments/${id}/complete`, method: 'POST', body: { otp } }),
      transformResponse: unwrap,
      invalidatesTags: ['Assignment', 'Rider'],
    }),
    earnings: b.query<RiderEarnings, void>({
      query: () => '/delivery/earnings',
      transformResponse: unwrap,
      providesTags: ['Rider', 'Assignment'],
    }),
    orderPayment: b.query<PaymentDTO | null, string>({
      query: (orderId) => `/orders/${orderId}/payment`,
      transformResponse: (r: { data: PaymentDTO | null }) => r.data,
      providesTags: (_r, _e, orderId) => [{ type: 'Payment', id: orderId }],
    }),
    verifyPayment: b.mutation<
      PaymentDTO,
      { orderId: string; amountReceivedPaise: number; transactionRef?: string | null; idempotencyKey: string }
    >({
      query: ({ orderId, ...rest }) => ({
        url: `/orders/${orderId}/payment/verify`,
        method: 'POST',
        body: { ...rest, merchantSideConfirmed: true },
      }),
      transformResponse: unwrap,
      invalidatesTags: (_r, _e, a) => [{ type: 'Payment', id: a.orderId }, { type: 'Order', id: a.orderId }, 'Assignment'],
    }),
    publicLocations: b.query<PublicLocation[], void>({
      query: () => '/locations',
      transformResponse: (r: { data?: unknown }) => (Array.isArray(r?.data) ? (r.data as PublicLocation[]) : []),
      providesTags: ['Location'],
    }),
    createTicket: b.mutation<TicketDTO, TicketBody>({
      query: (body) => ({ url: '/support/tickets', method: 'POST', body }),
      transformResponse: unwrap,
      invalidatesTags: ['Ticket'],
    }),
    myTickets: b.query<Paged<TicketDTO>, void>({
      query: () => '/support/tickets?page=1&pageSize=10',
      providesTags: ['Ticket'],
    }),
  }),
});

export const {
  useRiderMeQuery,
  useRegisterRiderMutation,
  useSetAvailabilityMutation,
  usePostLocationMutation,
  useAssignmentsQuery,
  useAssignmentQuery,
  useRespondToOfferMutation,
  useConfirmPickupMutation,
  useStartTripMutation,
  useCompleteDeliveryMutation,
  useEarningsQuery,
  useOrderPaymentQuery,
  useVerifyPaymentMutation,
  usePublicLocationsQuery,
  useCreateTicketMutation,
  useMyTicketsQuery,
} = deliveryApi;
