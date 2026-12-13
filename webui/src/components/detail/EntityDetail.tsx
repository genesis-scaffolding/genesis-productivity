import type { ReactNode } from "react";

import { BackLink } from "@/components/BackLink";
import { PageHeader } from "@/components/PageHeader";
import { DetailProperties, type DetailProperty } from "./DetailProperties";
import { DetailSection } from "./DetailSection";

export interface EntityDetailProps {
  /** The title of the entity. */
  title: ReactNode;
  /** The controls beside the title. */
  actions?: ReactNode;
  /** The identity line: the status and the chips. */
  identity?: ReactNode;
  /** The entity's own words: the description. */
  summary?: ReactNode;
  /** The facts of the entity. */
  properties?: DetailProperty[];
  /** The named sections of the entity's body. */
  sections?: DetailSection[];
  /** Where the way back goes. The path of the list it came from. */
  backTo: string;
  /** The trail above the title. */
  breadcrumbs?: ReactNode;
}

/**
 * The shared detail frame.
 *
 * One column, top to bottom: the way back, the trail, the title and
 * its actions, the identity line, the entity's own words, the panel
 * of facts, and the named sections.
 *
 * It knows nothing about tasks, contacts or projects. It fetches
 * nothing and it navigates nowhere: the way back is a path the caller
 * gives it. The entity's own meaning is in the descriptors it takes
 * (the properties and the sections) and in the panel that builds
 * them, the way `TaskTable` specialises `DataTable`.
 *
 * A fact that only one entity has belongs in that entity's panel, not
 * here. The frame owns the layout, the type scale, the spacing and
 * the responsive rules; the entity owns the content.
 */
export function EntityDetail({
  title,
  actions,
  identity,
  summary,
  properties,
  sections,
  backTo,
  breadcrumbs,
}: EntityDetailProps) {
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <BackLink to={backTo} />
        <PageHeader title={title} breadcrumbs={breadcrumbs} actions={actions} />
        {identity ? <div className="flex flex-wrap items-center gap-2">{identity}</div> : null}
        {summary ? (
          <div className="max-w-2xl text-body whitespace-pre-wrap text-ink-muted">{summary}</div>
        ) : null}
      </div>

      {properties ? <DetailProperties properties={properties} /> : null}

      {sections?.map((section) => (
        <DetailSection key={section.id} section={section} />
      ))}
    </div>
  );
}
