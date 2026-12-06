import { useQuery } from "@tanstack/react-query";

import { apiFetch, apiFetchUnversioned } from "./client";
import { queryKeys } from "./keys";
import type { HealthResponse, SessionUser, UserConfigDocument } from "./types";

export type { HealthResponse } from "./types";

/**
 * Liveness of the productivity API.
 *
 * The probe is unversioned on purpose (ADR-037 section 3a), so the SPA
 * can call it before it knows which API version the backend speaks, and
 * the vite dev proxy forwards it unchanged.
 */
export function useHealth() {
  return useQuery({
    queryKey: queryKeys.health,
    queryFn: () => apiFetchUnversioned<HealthResponse>("/health"),
    refetchInterval: 30_000,
    staleTime: 10_000,
  });
}

/**
 * The signed-in user.
 *
 * The session is server state: the credential is an HttpOnly cookie
 * the JavaScript never sees, so the only way to ask "who am I?" is the
 * API. A 401 means there is no session.
 */
export function useSession() {
  return useQuery({
    queryKey: queryKeys.session.current,
    queryFn: () => apiFetch<SessionUser>("/auth/me"),
    retry: false,
    staleTime: 30_000,
  });
}

/**
 * The user's configuration document.
 *
 * One document with one descriptor per field: the effective value, the
 * stored value and the layer it came from.
 */
export function useUserConfig() {
  return useQuery({
    queryKey: queryKeys.config.all,
    queryFn: () => apiFetch<UserConfigDocument>("/user-config"),
    retry: false,
    staleTime: 30_000,
  });
}
