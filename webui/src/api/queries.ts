import { useQuery } from "@tanstack/react-query";

import { apiFetchUnversioned } from "./client";

export interface HealthResponse {
  status: string;
}

/**
 * Liveness of the productivity API.
 *
 * The probe is unversioned on purpose (ADR-037 section 3a), so the SPA
 * can call it before it knows which API version the backend speaks, and
 * the vite dev proxy forwards it unchanged.
 */
export function useHealth() {
  return useQuery({
    queryKey: ["health"],
    queryFn: () => apiFetchUnversioned<HealthResponse>("/health"),
    refetchInterval: 30_000,
    staleTime: 10_000,
  });
}
