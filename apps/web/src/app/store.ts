import { configureStore, createSlice, type PayloadAction } from '@reduxjs/toolkit';
import { useDispatch, useSelector, type TypedUseSelectorHook } from 'react-redux';
import type { AuthUserDTO } from '@santhe/shared';
import { baseApi } from '@/shared/api/baseApi';
import { storage } from '@/shared/utils/storage';

/** Access token lives only in memory; the refresh token is an httpOnly cookie the JS cannot read. */
interface AuthState {
  accessToken: string | null;
  user: AuthUserDTO | null;
  /** true once the initial silent refresh has finished (success or not). */
  ready: boolean;
}

const authSlice = createSlice({
  name: 'auth',
  initialState: { accessToken: null, user: null, ready: false } as AuthState,
  reducers: {
    setCredentials(state, a: PayloadAction<{ accessToken: string; user: AuthUserDTO }>) {
      state.accessToken = a.payload.accessToken;
      state.user = a.payload.user;
      state.ready = true;
    },
    setUser(state, a: PayloadAction<AuthUserDTO>) {
      state.user = a.payload;
    },
    loggedOut(state) {
      state.accessToken = null;
      state.user = null;
      state.ready = true;
    },
  },
});

export interface DeliveryPoint {
  addressId: string | null;
  label: string;
  lat: number;
  lng: number;
}

interface UiState {
  themeMode: 'light' | 'dark';
  locale: 'en' | 'kn';
  cartOpen: boolean;
  /** Where the customer wants delivery; drives catalogue offers and cart pricing. */
  deliveryPoint: DeliveryPoint | null;
}

const uiSlice = createSlice({
  name: 'ui',
  initialState: {
    themeMode: storage.get<'light' | 'dark'>('themeMode') ?? 'light',
    locale: storage.get<'en' | 'kn'>('locale') ?? 'en',
    cartOpen: false,
    deliveryPoint: storage.get<DeliveryPoint>('deliveryPoint'),
  } as UiState,
  reducers: {
    setThemeMode(state, a: PayloadAction<'light' | 'dark'>) {
      state.themeMode = a.payload;
      storage.set('themeMode', a.payload);
    },
    setLocale(state, a: PayloadAction<'en' | 'kn'>) {
      state.locale = a.payload;
      storage.set('locale', a.payload);
    },
    setCartOpen(state, a: PayloadAction<boolean>) {
      state.cartOpen = a.payload;
    },
    setDeliveryPoint(state, a: PayloadAction<DeliveryPoint | null>) {
      state.deliveryPoint = a.payload;
      storage.set('deliveryPoint', a.payload);
    },
  },
});

export const { setCredentials, setUser, loggedOut } = authSlice.actions;
export const { setThemeMode, setLocale, setCartOpen, setDeliveryPoint } = uiSlice.actions;

export const store = configureStore({
  reducer: {
    auth: authSlice.reducer,
    ui: uiSlice.reducer,
    [baseApi.reducerPath]: baseApi.reducer,
  },
  middleware: (gdm) => gdm().concat(baseApi.middleware),
});

export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;
export const useAppDispatch: () => AppDispatch = useDispatch;
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;
