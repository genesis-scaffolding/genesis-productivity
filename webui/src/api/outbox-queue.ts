import type { QueryClient } from "@tanstack/react-query";

import { createOutboxEngine, type OutboxEngine } from "./outbox";
import { outboxStore, type EnqueueInput, type OutboxItem } from "@/lib/outbox-store";

/**
 * The shared outbox engine (ADR-060 D3).
 *
 * The engine needs a `QueryClient` for its invalidations, so it
 * is created once, from the module-level client, in `main.tsx`
 * (a root file, which may import `api`). The mutations enqueue
 * through this module, which is `api` importing `api` and `lib`,
 * and the engine's `scheduleDrain` is called from there.
 *
 * Until `main.tsx` creates the engine, `getOutboxEngine` returns
 * `undefined` and enqueues simply wait for the next tick or the
 * next `online` event.
 */

let engine: OutboxEngine | null = null;

export function startOutboxEngine(queryClient: QueryClient): OutboxEngine {
  engine = createOutboxEngine(queryClient);
  return engine;
}

export function getOutboxEngine(): OutboxEngine | null {
  return engine;
}

/** Enqueue one write. Returns the stored item. */
export async function queueWrite(input: EnqueueInput): Promise<OutboxItem> {
  return outboxStore.enqueue(input);
}