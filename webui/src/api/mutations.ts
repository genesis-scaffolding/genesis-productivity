import { useMutation, useQueryClient } from "@tanstack/react-query";

import { apiFetch, apiSend } from "./client";
import { queryKeys } from "./keys";
import type { SessionLoginBody, SessionUser, UserConfigDocument, UserConfigPatch } from "./types";

/**
 * Sign in.
 *
 * The password is posted once and the response sets the session
 * cookie. The cookie is HttpOnly: the JavaScript never reads it and
 * never stores it, so there is no token in `localStorage`.
 */
export function useLogin() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (body: SessionLoginBody) =>
      apiFetch<SessionUser>("/auth/session/login", {
        method: "POST",
        body: JSON.stringify(body),
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.session.all });
    },
  });
}

/**
 * Sign out.
 *
 * The route expires the cookie; the caches are dropped so nothing of
 * the previous session stays on screen.
 */
export function useLogout() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: () => apiSend<void>("/auth/session/logout", "POST"),
    onSuccess: () => {
      queryClient.clear();
    },
  });
}

/**
 * Patch the user's configuration.
 *
 * The response is the whole document after the patch, so the cache is
 * replaced with it instead of being invalidated and re-fetched.
 */
export function usePatchUserConfig() {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (patch: UserConfigPatch) =>
      apiSend<UserConfigDocument>("/user-config", "PATCH", patch),
    onSuccess: (document) => {
      queryClient.setQueryData(queryKeys.config.all, document);
    },
  });
}
