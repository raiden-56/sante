import type { AddressDTO, AddressInput, ServiceabilityDTO } from '@santhe/shared';
import { baseApi, unwrap } from './baseApi';

/** Saved address as returned by /me/addresses: includes whether it is inside a delivery zone today. */
export type SavedAddress = AddressDTO & { serviceable: boolean };

export interface ServedLocation {
  id: string;
  name: string;
  nameKn: string | null;
  district: string;
  centerLat: number;
  centerLng: number;
  pincodes: string[];
}

/** ServiceabilityDTO + the fastest live ETA the API computed for this point (null when nobody can deliver now). */
export type Serviceability = ServiceabilityDTO & { etaMinutes: number | null; sourcesInRange: number };

export interface PincodeLookup {
  location: { id: string; name: string; nameKn: string | null; district: string; state: string };
  centerLat: number;
  centerLng: number;
  serviceable: boolean;
}

/**
 * Address book (/me/addresses, customer module) and public location lookups (/locations).
 * Shared because checkout, account pages and the storefront header all use them.
 */
export const addressApi = baseApi.injectEndpoints({
  endpoints: (b) => ({
    addresses: b.query<SavedAddress[], void>({
      query: () => '/me/addresses',
      transformResponse: unwrap<SavedAddress[]>,
      providesTags: (r) => [{ type: 'Address', id: 'LIST' }, ...(r ?? []).map((a) => ({ type: 'Address' as const, id: a.id }))],
    }),
    createAddress: b.mutation<SavedAddress, AddressInput>({
      query: (body) => ({ url: '/me/addresses', method: 'POST', body }),
      transformResponse: unwrap<SavedAddress>,
      invalidatesTags: [{ type: 'Address', id: 'LIST' }, 'Cart'],
    }),
    updateAddress: b.mutation<SavedAddress, { id: string; body: AddressInput }>({
      query: ({ id, body }) => ({ url: `/me/addresses/${id}`, method: 'PUT', body }),
      transformResponse: unwrap<SavedAddress>,
      invalidatesTags: (_r, _e, a) => [{ type: 'Address', id: 'LIST' }, { type: 'Address', id: a.id }, 'Cart'],
    }),
    deleteAddress: b.mutation<{ id: string; deleted: boolean }, string>({
      query: (id) => ({ url: `/me/addresses/${id}`, method: 'DELETE' }),
      transformResponse: unwrap<{ id: string; deleted: boolean }>,
      invalidatesTags: [{ type: 'Address', id: 'LIST' }],
    }),
    setDefaultAddress: b.mutation<SavedAddress, string>({
      query: (id) => ({ url: `/me/addresses/${id}/default`, method: 'POST' }),
      transformResponse: unwrap<SavedAddress>,
      invalidatesTags: [{ type: 'Address', id: 'LIST' }],
    }),
    servedLocations: b.query<ServedLocation[], void>({
      query: () => '/locations',
      transformResponse: unwrap<ServedLocation[]>,
      providesTags: [{ type: 'Location', id: 'LIST' }],
      keepUnusedDataFor: 3600,
    }),
    serviceability: b.query<Serviceability, { lat: number; lng: number }>({
      query: ({ lat, lng }) => `/locations/serviceability?lat=${lat.toFixed(5)}&lng=${lng.toFixed(5)}`,
      transformResponse: unwrap<Serviceability>,
      providesTags: ['Location'],
      keepUnusedDataFor: 120,
    }),
    pincodeLookup: b.query<PincodeLookup, string>({
      query: (code) => `/locations/pincode/${encodeURIComponent(code)}`,
      transformResponse: unwrap<PincodeLookup>,
    }),
  }),
});

export const {
  useAddressesQuery,
  useCreateAddressMutation,
  useUpdateAddressMutation,
  useDeleteAddressMutation,
  useSetDefaultAddressMutation,
  useServedLocationsQuery,
  useServiceabilityQuery,
  useLazyServiceabilityQuery,
  usePincodeLookupQuery,
  useLazyPincodeLookupQuery,
} = addressApi;
