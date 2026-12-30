import { useEffect, useState } from "react";

import { onOutboxChange, outboxStore, type OutboxItem } from "@/lib/outbox-store";

/**
 * The pending items and the pending count, for the banner and
 * the row marker (ADR-060 D3).
 *
 * Reads the outbox on mount and on every change notification.
 * The store is durable, so a reload after an offline write
 * still shows the pending marker.
 */
export function useOutbox(): { items: OutboxItem[]; pendingCount: number } {
  const [items, setItems] = useState<OutboxItem[]>([]);

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void outboxStore
        .list()
        .then((rows) => {
          if (alive) setItems(rows);
        })
        .catch(() => {
          // No IndexedDB (jsdom, a private-mode refusal): the
          // banner shows nothing, the way it does with an empty
          // queue. The write path reports its own failures.
          if (alive) setItems([]);
        });
    };
    refresh();
    const unsubscribe = onOutboxChange(refresh);
    return () => {
      alive = false;
      unsubscribe();
    };
  }, []);

  return { items, pendingCount: items.length };
}

/** Whether a task uid has a queued write waiting to sync. */
export function usePendingForTask(uid: string): boolean {
  const { items } = useOutbox();
  return items.some((item) => {
    const payload = item.payload as { uid?: unknown } | null;
    return payload?.uid === uid;
  });
}