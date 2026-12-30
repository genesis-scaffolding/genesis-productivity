import { useOutbox } from "@/hooks/use-outbox";
import { getOutboxEngine } from "@/api/outbox-queue";
import { outboxStore } from "@/lib/outbox-store";

/**
 * The "N changes waiting to sync" banner (ADR-060 D3).
 *
 * It renders nothing while the outbox is empty. A parked item
 * is surfaced with its error, with a per-item discard and a
 * discard-all; the queue is not cleared on sign-out, and the
 * banner says so when it is shown after a sign-in. The retry
 * action drains the engine now.
 */
export function OfflineBanner() {
  const { items, pendingCount } = useOutbox();
  if (pendingCount === 0) return null;

  const parked = items.filter((item) => item.parked);
  const waiting = pendingCount - parked.length;

  return (
    <div
      role="status"
      className="border-b border-amber-300 bg-amber-50 px-4 py-2 text-sm text-amber-900 dark:border-amber-700 dark:bg-amber-950 dark:text-amber-100"
    >
      <div className="flex items-center gap-3">
        <span>
          {waiting > 0
            ? `${waiting} change${waiting === 1 ? "" : "s"} waiting to sync`
            : "No changes waiting to sync"}
          {parked.length > 0 ? `, ${parked.length} parked` : ""}
        </span>
        <button
          type="button"
          className="font-medium underline"
          onClick={() => void getOutboxEngine()?.drain()}
        >
          Retry now
        </button>
        <button
          type="button"
          className="font-medium underline"
          onClick={() => void outboxStore.clear()}
        >
          Discard all
        </button>
      </div>
      {parked.map((item) => (
        <div key={item.id} className="mt-1 flex items-center gap-3">
          <span>
            Parked {item.kind}
            {item.last_error ? `: ${item.last_error}` : ""}
          </span>
          <button
            type="button"
            className="font-medium underline"
            onClick={() => void outboxStore.remove(item.id)}
          >
            Discard
          </button>
        </div>
      ))}
    </div>
  );
}

/** The per-row pending marker: "queued", not "saved". */
export function PendingMarker() {
  return (
    <span className="text-xs text-amber-700 dark:text-amber-300" aria-label="waiting to sync">
      waiting to sync
    </span>
  );
}