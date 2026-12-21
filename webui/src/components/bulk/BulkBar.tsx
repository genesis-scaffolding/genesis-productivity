import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { Trash2, X } from "lucide-react";

import { ConfirmDialog } from "@/components/ConfirmDialog";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Sheet, SheetContent, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { MD_UP, useMediaQuery } from "@/hooks/use-media-query";
import { useLayout } from "@/providers/layout-provider";
import { cn } from "@/lib/utils";
import {
  BulkFieldControl,
  BulkFieldGroup,
  emptyBulkFieldState,
  type BulkFieldState,
} from "./BulkField";
import {
  bulkDraftsHaveError,
  bulkPayload,
  type BulkActionDescriptor,
  type BulkDeleteAction,
  type BulkFieldDraft,
  type BulkFieldValue,
  type BulkPayload,
  type BulkSetAction,
} from "./bulk-action";

/**
 * One selected row, as the bar names it.
 */
export interface BulkBarItem {
  /** The identity of the row. */
  id: string;
  /** The name of the row. */
  label: string;
}

/**
 * The bulk action bar.
 *
 * The bar appears when the selection is not empty. It is fixed to
 * the bottom of the screen, so it is reachable with a thumb.
 *
 * The bar has **two layouts**:
 *
 * - on the phone it is two rows - the count, the list of the
 *   selected rows and the clear button on the first row, and one
 *   full-width "Actions" button on the second. The button opens the
 *   form, a bottom sheet, where every action is a field. Nothing is
 *   hidden behind a horizontal scroller;
 * - on the desktop it is one row: the count, the list, the inline
 *   fast path - the one-click controls - and an "Actions" button that
 *   opens the same form as a centred dialog.
 *
 * A bulk action applies to **every selected row**, including the
 * ones that are not on the current page: the bar says how many of
 * them are off the page.
 *
 * The bar knows nothing about tasks or projects: the caller hands it
 * the action descriptors and the apply, and the bar draws them
 * (ADR-050).
 */
export interface BulkBarProps {
  /** The selected row ids. The count comes from them. */
  selectedIds: ReadonlySet<string>;
  /** The selected rows, named in the "Show" popover. */
  items: BulkBarItem[];
  /** The ids of the rows on the current page. The bar marks the rows that are not. */
  visibleIds: ReadonlySet<string>;
  /** The number of the selected rows that are not on the current page. The caller counts them. */
  offPageCount: number;
  /** The noun of the rows: "task" or "project". */
  entityName: string;
  /** The actions the bar offers. */
  actions: BulkActionDescriptor[];
  /**
   * The form's Apply, and the fast action's immediate apply.
   *
   * One call, one request for the whole selection. The promise
   * answers true when the change was applied: the surface closes and
   * the selection is cleared. It answers false when the write was
   * refused: the surface stays open, the draft stays, and the
   * selection stays.
   */
  onApply: (payload: BulkPayload, ids: string[]) => boolean | Promise<boolean>;
  /** The selection is cleared. */
  onClear: () => void;
}

/** The id of the form. The Apply button is outside it and submits it. */
const FORM_ID = "bulk-form";

export function BulkBar({
  selectedIds,
  items,
  visibleIds,
  offPageCount,
  entityName,
  actions,
  onApply,
  onClear,
}: BulkBarProps) {
  const isDesktop = useMediaQuery(MD_UP);
  const { setBulkSelectionActive, sidebarCollapsed } = useLayout();
  const [surfaceOpen, setSurfaceOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  // The drafts of the form, by field id. The bar owns them and
  // resets them when the surface closes.
  const [formStates, setFormStates] = useState<Record<string, BulkFieldState>>({});
  // The states of the fast controls, by field id. They are their own
  // states: a fast action applies alone and never carries the form's
  // draft.
  const [fastStates, setFastStates] = useState<Record<string, BulkFieldState>>({});

  const count = selectedIds.size;
  const setActions = actions.filter((action): action is BulkSetAction => action.type !== "delete");
  const deleteAction = actions.find((action): action is BulkDeleteAction => action.type === "delete");

  /** The drafts of the form, by field id. */
  const drafts: Record<string, BulkFieldDraft> = {};
  for (const action of setActions) {
    for (const field of action.fields) {
      drafts[field.id] = formStates[field.id]?.draft ?? { kind: "untouched" };
    }
  }
  const payload = bulkPayload(drafts);
  const canApply = Object.keys(payload).length > 0 && !bulkDraftsHaveError(drafts) && !busy;

  /**
   * The bar takes the bottom of the phone.
   *
   * The navigation bar is a fixed element at the bottom of the phone
   * and so is this one. While the bar is up, the navigation goes
   * away: in a selection the job is the selection, and two bars in
   * the same place is one bar on top of the other.
   */
  useEffect(() => {
    if (count === 0) return;
    setBulkSelectionActive(true);
    return () => setBulkSelectionActive(false);
  }, [count, setBulkSelectionActive]);

  /**
   * The surface closes.
   *
   * The drafts go with it: the next session starts from a clean form.
   * The selection stays: the reader closed the form, they did not
   * throw the selection away.
   */
  function closeSurface() {
    setSurfaceOpen(false);
    setFormStates({});
  }

  /**
   * The form's Apply.
   *
   * One call, one request for the whole selection. A refusal leaves
   * the surface open and the draft in it, so the reader can change
   * the change and try again.
   */
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!canApply) return;
    setBusy(true);
    try {
      const applied = await onApply(payload, [...selectedIds]);
      if (!applied) return;
      closeSurface();
      onClear();
    } finally {
      setBusy(false);
    }
  }

  /**
   * A fast action applies.
   *
   * It applies alone: its payload carries its own field and never
   * the form's draft. The control goes back to its placeholder
   * afterwards, so the same value can be picked again.
   */
  async function applyFast(fieldId: string, value: BulkFieldValue) {
    setBusy(true);
    try {
      const applied = await onApply({ [fieldId]: value }, [...selectedIds]);
      setFastStates((states) => ({ ...states, [fieldId]: emptyBulkFieldState() }));
      if (applied) onClear();
    } finally {
      setBusy(false);
    }
  }

  /**
   * The delete.
   *
   * It is its own request and its own confirmation. When it worked,
   * the surface closes and the selection goes with the rows.
   */
  async function confirmDelete() {
    if (!deleteAction) return;
    setBusy(true);
    try {
      const deleted = await deleteAction.onDelete([...selectedIds]);
      if (!deleted) return;
      setConfirmOpen(false);
      closeSurface();
      onClear();
    } finally {
      setBusy(false);
    }
  }

  if (count === 0) return null;

  const showList = (
    <Popover>
      <PopoverTrigger asChild>
        <Button type="button" variant="ghost" size="sm" className="shrink-0">
          Show
        </Button>
      </PopoverTrigger>
      <PopoverContent className="w-72" align="start">
        <ScrollArea className="max-h-64">
          <ul className="space-y-1 pr-2 text-body">
            {items.map((item) => (
              <li key={item.id} className="truncate text-ink">
                {item.label}
                {visibleIds.has(item.id) ? null : (
                  <span className="text-ink-muted"> (not on this page)</span>
                )}
              </li>
            ))}
          </ul>
          {items.length < count ? (
            <p className="pt-2 text-label text-ink-muted">
              {count - items.length} of the selected {entityName}s could not be read.
            </p>
          ) : null}
        </ScrollArea>
      </PopoverContent>
    </Popover>
  );

  /** The fast controls of the desktop: one per fast action. */
  const fastControls = setActions
    .filter((action) => action.fast === true && action.fields.length === 1)
    .map((action) => {
      const field = action.fields[0];
      if (!field) return null;
      return (
        <div
          key={action.id}
          // The date trigger's label is longer than the select's, so
          // its box is: the trigger says the whole label.
          className={cn("shrink-0", field.kind === "date" ? "w-48" : "w-40")}
        >
          <BulkFieldControl
            field={field}
            state={fastStates[field.id] ?? emptyBulkFieldState()}
            disabled={busy}
            fast
            placeholder={action.label}
            ariaLabel={`Set the ${field.label.toLowerCase()} of the selected ${entityName}s`}
            onChange={(state) => {
              setFastStates((states) => ({ ...states, [field.id]: state }));
              if (state.draft.kind !== "set") return;
              void applyFast(field.id, state.draft.value);
            }}
          />
        </div>
      );
    });

  /**
   * The body of the surface: the fields of the form.
   *
   * The form is a flat list of fields. There is no group title: the
   * field's own label says what the field is, and its own hint says
   * what the field is about. A group title would say the same thing
   * twice, once more than the reader needs.
   */
  const formBody = (
    <div className="min-h-0 max-h-[60vh] flex-1 overflow-y-auto px-4 py-3">
      <div className="space-y-5">
        {setActions.map((action) => (
          <div key={action.id} className="space-y-4" data-bulk-action={action.id}>
            {action.fields.map((field) => (
              <BulkFieldGroup
                key={field.id}
                field={field}
                state={formStates[field.id] ?? emptyBulkFieldState()}
                disabled={busy}
                idPrefix="bulk-form"
                onChange={(state) => setFormStates((states) => ({ ...states, [field.id]: state }))}
              />
            ))}
          </div>
        ))}
      </div>

      {deleteAction ? (
        <div className="mt-4 space-y-2 border-t border-line pt-4">
          <Button
            type="button"
            variant="destructive"
            className="h-12 w-full md:h-8 md:w-auto"
            onClick={() => setConfirmOpen(true)}
          >
            {bulkActionIcon(deleteAction)}
            {deleteAction.label}
          </Button>
          {deleteAction.hint ? <p className="text-label text-ink-muted">{deleteAction.hint}</p> : null}
        </div>
      ) : null}
    </div>
  );

  /** The foot of the surface: the buttons that send and cancel. */
  const formFooter = (
    <div className="flex flex-col gap-2 border-t border-line p-4 md:flex-row md:justify-end">
      <Button
        type="button"
        variant="outline"
        className="h-12 w-full md:h-8 md:w-auto"
        onClick={closeSurface}
      >
        Cancel
      </Button>
      <Button type="submit" className="h-12 w-full md:h-8 md:w-auto" disabled={!canApply}>
        {busy ? "Working..." : `Apply to ${count} ${entityName}${count === 1 ? "" : "s"}`}
      </Button>
    </div>
  );

  /**
   * The form of the surface.
   *
   * It is one form and one Apply: the fields of every action are in
   * it, and the payload of the Apply carries the ones the reader
   * touched.
   */
  const form = (
    <form
      id={FORM_ID}
      data-bulk-form=""
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={submit}
    >
      {formBody}
      {formFooter}
    </form>
  );

  return (
    <>
      {isDesktop ? (
        /* The desktop: one row, with the inline fast path. */
        /* The desktop bar sits over the content column, not over the
           rail: the rail is the navigation and the bar is the work,
           and a bar across both puts its first label in the middle
           of the navigation. */
        <div
          data-bulk-layout="desktop"
          className={cn(
            "fixed inset-x-0 bottom-0 z-40 border-t border-line bg-panel/95 py-2 backdrop-blur",
            sidebarCollapsed ? "lg:left-16" : "lg:left-60",
          )}
        >
          {/* The bar's row lines up with the content column, so the
              count sits where the content starts. */}
          <div data-bulk-row="main" className="mx-auto flex w-full max-w-5xl items-center gap-2 px-4 sm:max-w-6xl sm:px-6 lg:px-8 2xl:max-w-7xl">
            <span className="shrink-0 text-body font-medium text-ink">{count} selected</span>
            {offPageCount > 0 ? (
              <span className="shrink-0 text-body text-ink-muted">{offPageCount} not on this page</span>
            ) : null}

            {showList}

            {fastControls}

            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              onClick={() => setSurfaceOpen(true)}
            >
              Actions
            </Button>

            <Button type="button" variant="ghost" size="sm" className="shrink-0" onClick={onClear}>
              <X aria-hidden="true" className="size-4" />
              Clear
            </Button>
          </div>
        </div>
      ) : (
        /* The phone: two rows, and the actions live in the sheet. */
        <div
          data-bulk-layout="phone"
          className="fixed inset-x-0 bottom-0 z-40 border-t border-line bg-panel/95 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] backdrop-blur"
        >
          <div className="mx-auto flex max-w-6xl flex-col gap-2">
            <div data-bulk-row="count" className="flex items-center gap-2">
              <span className="min-w-0 flex-1 truncate text-body font-medium text-ink">
                {count} selected
              </span>
              {offPageCount > 0 ? (
                <span className="min-w-0 truncate text-body text-ink-muted">
                  {offPageCount} not on this page
                </span>
              ) : null}

              {showList}

              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="shrink-0"
                onClick={onClear}
              >
                <X aria-hidden="true" className="size-4" />
                Clear
              </Button>
            </div>

            <Button
              type="button"
              variant="outline"
              data-bulk-row="actions"
              className="h-12 w-full"
              onClick={() => setSurfaceOpen(true)}
            >
              Actions
            </Button>
          </div>
        </div>
      )}

      {isDesktop ? (
        <Dialog open={surfaceOpen} onOpenChange={setSurfaceOpen}>
          <DialogContent className="gap-0 p-0 sm:max-w-md">
            <DialogHeader className="gap-1 border-b border-line p-4">
              <DialogTitle>Bulk actions</DialogTitle>
            </DialogHeader>
            {form}
          </DialogContent>
        </Dialog>
      ) : (
        <Sheet open={surfaceOpen} onOpenChange={setSurfaceOpen}>
          <SheetContent
            side="bottom"
            className="max-h-[85vh] gap-0 rounded-t-2xl pb-[calc(1rem+env(safe-area-inset-bottom))]"
          >
            <SheetHeader className="gap-1 border-b border-line p-4">
              <SheetTitle>Bulk actions</SheetTitle>
            </SheetHeader>
            {form}
          </SheetContent>
        </Sheet>
      )}

      {deleteAction ? (
        <ConfirmDialog
          open={confirmOpen}
          title={`Delete ${count} ${entityName}${count === 1 ? "" : "s"}?`}
          description={`The ${entityName}s are deleted. This cannot be undone.`}
          confirmLabel="Delete"
          busy={busy}
          onConfirm={() => void confirmDelete()}
          onOpenChange={setConfirmOpen}
        />
      ) : null}
    </>
  );
}

/**
 * The icon of an action.
 *
 * The descriptors carry their own icon; the delete action falls back
 * to the house one, so the destructive button always looks like one.
 */
function bulkActionIcon(action: BulkActionDescriptor): ReactNode {
  return action.icon ?? (action.type === "delete" ? <Trash2 aria-hidden="true" className="size-4" /> : null);
}
