import { useEffect, useMemo, useRef, useState } from "react";
import { Plus, Search } from "lucide-react";
import { useSearchParams } from "react-router-dom";

import { ApiError } from "@/api/client";
import { useDeleteProject } from "@/api/mutations";
import { useProjectList } from "@/api/queries";
import type { ProjectOut, ProjectStatus } from "@/api/types";
import { ConfirmDialog } from "@/components/ConfirmDialog";
import { PageHeader } from "@/components/PageHeader";
import { ProjectCard } from "@/components/ProjectCard";
import { ProjectFormDialog } from "@/components/ProjectFormDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { pageFromSearchParams, pageToOffset } from "@/lib/filters";
import { DEFAULT_LIMIT } from "@/lib/query-params";
import { PROJECT_STATUSES, statusLabel } from "@/lib/status";
import { useToast } from "@/providers/toast-provider";

/**
 * The projects page.
 *
 * The list is server-driven: the status filter, the text filter and
 * the page live in the URL, so a filtered list is shareable. The
 * projects are grouped by status, which is how the Streamlit page
 * showed them.
 */

/** The page size of the list. */
const PAGE_SIZE = DEFAULT_LIMIT;

/** The groups, in the order the Streamlit page showed them. */
const GROUPS: ProjectStatus[] = ["in-progress", "needs-action", "completed", "canceled"];

/**
 * The projects page.
 */
export function Projects() {
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const deleteProject = useDeleteProject();

  const [creating, setCreating] = useState(false);
  const [editing, setEditing] = useState<ProjectOut | null>(null);
  const [deleting, setDeleting] = useState<ProjectOut | null>(null);

  const status = searchParams.get("status") ?? "";
  const q = searchParams.get("q") ?? "";
  const page = pageFromSearchParams(searchParams);

  const query = useProjectList({
    limit: PAGE_SIZE,
    offset: pageToOffset(page, PAGE_SIZE),
    sort: [{ field: "name", direction: "asc" }],
    status: status === "" ? undefined : [status],
    q: q === "" ? undefined : q,
  });

  const projects = useMemo(() => query.data?.items ?? [], [query.data]);
  const total = query.data?.total ?? 0;

  // The search box is uncontrolled: the text belongs to the user
  // while they type, and the URL owns the filter. The effect adopts
  // a value the URL was given from outside (the back button, a
  // shared link).
  const searchRef = useRef<HTMLInputElement>(null);
  const timerRef = useRef<number | null>(null);

  useEffect(() => {
    const input = searchRef.current;
    if (input && input.value !== q) input.value = q;
  }, [q]);

  useEffect(
    () => () => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    },
    [],
  );

  function writeParams(update: (next: URLSearchParams) => void) {
    const next = new URLSearchParams(searchParams);
    update(next);
    next.delete("page");
    setSearchParams(next);
  }

  function setStatus(next: string) {
    writeParams((params) => {
      if (next === "") params.delete("status");
      else params.set("status", next);
    });
  }

  function handleSearch(value: string) {
    if (timerRef.current !== null) window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => {
      writeParams((params) => {
        if (value === "") params.delete("q");
        else params.set("q", value);
      });
    }, 300);
  }

  function goToPage(next: number) {
    const params = new URLSearchParams(searchParams);
    if (next <= 1) params.delete("page");
    else params.set("page", String(next));
    setSearchParams(params);
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        caption="Long-term goals and project-specific task groups."
        actions={
          <Button type="button" onClick={() => setCreating(true)}>
            <Plus aria-hidden="true" className="size-4" />
            New project
          </Button>
        }
      />

      <div className="space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs font-semibold tracking-wide text-ink-muted uppercase">Status</span>
          <Button
            type="button"
            size="sm"
            variant={status === "" ? "default" : "outline"}
            onClick={() => setStatus("")}
          >
            All
          </Button>
          {PROJECT_STATUSES.map((value) => (
            <Button
              key={value}
              type="button"
              size="sm"
              variant={status === value ? "default" : "outline"}
              onClick={() => setStatus(value)}
            >
              {statusLabel(value)}
            </Button>
          ))}
        </div>

        <div className="space-y-1.5">
          <Label htmlFor="projects-search">Search</Label>
          <div className="relative max-w-sm">
            <Search aria-hidden="true" className="absolute top-2.5 left-2.5 size-4 text-ink-muted" />
            <Input
              id="projects-search"
              ref={searchRef}
              className="pl-8"
              defaultValue={q}
              placeholder="Name or description"
              onChange={(event) => handleSearch(event.target.value)}
            />
          </div>
        </div>
      </div>

      {GROUPS.map((group) => {
        const items = projects.filter((project) => project.status === group);
        if (items.length === 0) return null;
        return (
          <section key={group} className="space-y-3">
            <h3 className="text-sm font-semibold tracking-wide text-ink uppercase">
              {statusLabel(group)} ({items.length})
            </h3>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
              {items.map((project) => (
                <ProjectCard
                  key={project.uid}
                  project={project}
                  onEdit={setEditing}
                  onDelete={setDeleting}
                />
              ))}
            </div>
          </section>
        );
      })}

      {projects.length === 0 ? (
        <p className="text-sm text-ink-muted">No projects to show.</p>
      ) : null}

      {total > PAGE_SIZE ? (
        <div className="flex items-center justify-between gap-2 text-sm text-ink-muted">
          <span>
            Page {page} of {Math.max(1, Math.ceil(total / PAGE_SIZE))}
          </span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page <= 1}
              onClick={() => goToPage(page - 1)}
            >
              Previous
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={page >= Math.ceil(total / PAGE_SIZE)}
              onClick={() => goToPage(page + 1)}
            >
              Next
            </Button>
          </div>
        </div>
      ) : null}

      <ProjectFormDialog open={creating} onOpenChange={setCreating} />
      <ProjectFormDialog open={editing !== null} onOpenChange={(open) => !open && setEditing(null)} project={editing} />

      <ConfirmDialog
        open={deleting !== null}
        title={`Delete "${deleting?.name ?? ""}"?`}
        description="The project is deleted. Its tasks are not."
        busy={deleteProject.isPending}
        onConfirm={() => {
          const project = deleting;
          if (!project) return;
          deleteProject.mutate(project.uid, {
            onSuccess: () => {
              toast.push(`Deleted: ${project.name}`, "success");
              setDeleting(null);
            },
            onError: (error) => {
              toast.push(error instanceof ApiError ? error.message : "The delete failed.", "danger");
            },
          });
        }}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      />
    </div>
  );
}
