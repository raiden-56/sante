import { useCallback, useEffect, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import { browserSupportsWebAuthn, startAuthentication, WebAuthnError } from '@simplewebauthn/browser';
import type { AuthResponseDTO } from '@santhe/shared';
import { loggedOut, setCredentials, setUser, useAppDispatch } from '@/app/store';
import { baseApi } from '@/shared/api/baseApi';
import { postSignInPath } from './utils';
import { useLazyMeQuery, useLogoutMutation, usePasskeyLoginOptionsMutation, usePasskeyLoginVerifyMutation } from './api';

/** Stores the credentials and goes to `?next=` or the home of the user's most privileged role. */
export function useCompleteSignIn() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  return useCallback(
    (auth: AuthResponseDTO) => {
      dispatch(setCredentials(auth));
      navigate(postSignInPath(auth.user.roles, params.get('next')), { replace: true });
    },
    [dispatch, navigate, params],
  );
}

/** POST /auth/logout, then clear every cached response and go to /login. Works offline too. */
export function useSignOut() {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [logout, state] = useLogoutMutation();
  const signOut = useCallback(async () => {
    try {
      await logout().unwrap();
    } catch {
      /* the local session is cleared regardless */
    }
    dispatch(loggedOut());
    dispatch(baseApi.util.resetApiState());
    navigate('/login', { replace: true });
  }, [dispatch, logout, navigate]);
  return { signOut, signingOut: state.isLoading };
}

/** Re-reads /auth/me into the auth slice (after passkey or password changes). */
export function useRefreshUser() {
  const dispatch = useAppDispatch();
  const [fetchMe] = useLazyMeQuery();
  return useCallback(async () => {
    const res = await fetchMe(undefined, false);
    if (res.data) dispatch(setUser(res.data));
  }, [dispatch, fetchMe]);
}

export const webAuthnSupported = () => typeof window !== 'undefined' && browserSupportsWebAuthn();

/** True when the user dismissed the browser's passkey sheet (not an error worth shouting about). */
export function isPasskeyCancel(err: unknown): boolean {
  if (err instanceof WebAuthnError) return err.code === 'ERROR_CEREMONY_ABORTED' || err.name === 'NotAllowedError';
  return err instanceof Error && err.name === 'NotAllowedError';
}

/** Discoverable-credential sign-in: no username needed, the device offers its SANTHE passkeys. */
export function usePasskeySignIn() {
  const [getOptions, optionsState] = usePasskeyLoginOptionsMutation();
  const [verify, verifyState] = usePasskeyLoginVerifyMutation();
  const signIn = useCallback(async (): Promise<AuthResponseDTO> => {
    const optionsJSON = await getOptions().unwrap();
    const response = await startAuthentication({ optionsJSON });
    return verify({ response }).unwrap();
  }, [getOptions, verify]);
  return { signIn, loading: optionsState.isLoading || verifyState.isLoading };
}

/** Counts down once per second; restart with a new number of seconds. */
export function useCountdown(initial = 0) {
  const [seconds, setSeconds] = useState(initial);
  useEffect(() => {
    if (seconds <= 0) return;
    const id = window.setTimeout(() => setSeconds((s) => Math.max(0, s - 1)), 1000);
    return () => window.clearTimeout(id);
  }, [seconds]);
  return { seconds, restart: setSeconds };
}
