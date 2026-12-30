import { createAsyncStoragePersister } from "@tanstack/query-async-storage-persister";

import { asyncStorageFor, idbStore, QUERY_CACHE_STORE } from "./idb";

/**
 * The Query persistence's persister (ADR-060 D2).
 *
 * It lives in `lib`, not in `query-client.ts`, so the sign-out
 * path in `api/mutations.ts` can clear the persisted storage
 * without importing a root file: the import direction is one-way
 * and `api` may import only `api` and `lib`.
 *
 * The persister holds the whole dehydrated client under one key
 * in the `query-cache` store. Which queries are dehydrated is
 * decided by `query-client.ts`; this is only the storage.
 */
export const queryPersister = createAsyncStoragePersister({
  storage: asyncStorageFor(idbStore, QUERY_CACHE_STORE),
  key: "genesis-query-cache",
});

/** Drop the persisted query cache. The sign-out path calls it. */
export async function clearPersistedCache(): Promise<void> {
  await queryPersister.removeClient();
}