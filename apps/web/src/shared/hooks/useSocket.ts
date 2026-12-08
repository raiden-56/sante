import { useEffect } from 'react';
import { io, type Socket } from 'socket.io-client';
import { baseApi } from '@/shared/api/baseApi';
import { store, useAppSelector } from '@/app/store';
import { SOCKET_EVENTS } from '@santhe/shared';
import { DEMO } from '@/demo/config';

let socket: Socket | null = null;
let socketToken: string | null = null;

/** One authenticated Socket.IO connection per access token. */
export function getSocket(): Socket | null {
  if (DEMO) return null; // the guest demo has no server to push live events
  const token = store.getState().auth.accessToken;
  if (!token) {
    socket?.disconnect();
    socket = null;
    socketToken = null;
    return null;
  }
  if (socket && socketToken === token) return socket;
  socket?.disconnect();
  socketToken = token;
  socket = io({ path: '/socket.io', auth: { token }, transports: ['websocket', 'polling'] });
  // Any server event refreshes the relevant cached queries so screens update live.
  socket.on(SOCKET_EVENTS.ORDER_UPDATED, (p: { id: string }) => {
    store.dispatch(baseApi.util.invalidateTags([{ type: 'Order', id: p.id }, { type: 'Order', id: 'LIST' }, 'Assignment']));
  });
  socket.on(SOCKET_EVENTS.ORDER_NEW, () => store.dispatch(baseApi.util.invalidateTags([{ type: 'Order', id: 'LIST' }])));
  socket.on(SOCKET_EVENTS.PAYMENT_UPDATED, (p: { orderId: string }) => {
    store.dispatch(baseApi.util.invalidateTags([{ type: 'Order', id: p.orderId }, { type: 'Payment', id: p.orderId }, { type: 'Order', id: 'LIST' }]));
  });
  socket.on(SOCKET_EVENTS.ASSIGNMENT_OFFERED, () => store.dispatch(baseApi.util.invalidateTags(['Assignment'])));
  socket.on(SOCKET_EVENTS.NOTIFICATION, () => store.dispatch(baseApi.util.invalidateTags(['Notification'])));
  return socket;
}

/** Keeps the socket connected while signed in. Mount once in App. */
export function useSocketConnection() {
  const token = useAppSelector((s) => s.auth.accessToken);
  useEffect(() => {
    getSocket();
  }, [token]);
}

/** Subscribe to an order room (server checks the user may see that order). */
export function useOrderRoom(orderId: string | undefined, onRiderLocation?: (p: { lat: number; lng: number; at: string }) => void) {
  const token = useAppSelector((s) => s.auth.accessToken);
  useEffect(() => {
    const s = getSocket();
    if (!s || !orderId) return;
    s.emit('order:watch', orderId);
    const handler = (p: { orderId: string; lat: number; lng: number; at: string }) => {
      if (p.orderId === orderId) onRiderLocation?.(p);
    };
    s.on(SOCKET_EVENTS.RIDER_LOCATION, handler);
    return () => {
      s.emit('order:unwatch', orderId);
      s.off(SOCKET_EVENTS.RIDER_LOCATION, handler);
    };
  }, [orderId, token, onRiderLocation]);
}
