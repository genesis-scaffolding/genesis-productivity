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
  /** The facts of the entity. */
  properties?: DetailProperty[];
  /**
   * The entity's own body.
   *
   * Its words, rendered as markdown by the entity's own panel. The
   * journal's edit mode puts its editor here instead.
   */
  description?: ReactNode;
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
 * its actions, the facts, the entity's own words, and the named
 * sections.
 *
 * It knows nothing about tasks, contacts, projects or journal
 * entries. It fetches nothing and it navigates nowhere: the way back
 * is a path the caller gives it. The entity's own meaning is in the
 * descriptors it takes (the properties and the sections) and in the
 * panel that builds them, the way `TaskTable` specialises `DataTable`.
 *
 * A fact that only one entity has belongs in that entity's panel, not
 * here. The frame owns the layout, the type scale, the spacing and
 * the responsive rules; the entity owns the content.
 *
 * There is no identity line: the facts are the facts, and a row of
 * chips above the properties would say them twice.
 */
export function EntityDetail({
  title,
  actions,
  properties,
  description,
  sections,
  backTo,
  breadcrumbs,
}: EntityDetailProps) {
  return (
    <div className="space-y-8">
      <div className="space-y-3">
        <BackLink to={backTo} />
        <PageHeader title={title} breadcrumbs={breadcrumbs} actions={actions} />
      </div>

      {properties ? <DetailProperties properties={properties} /> : null}

      {description ? <div className="max-w-2xl">{description}</div> : null}

      {sections?.map((section) => (
        <DetailSection key={section.id} section={section} />
      ))}
    </div>
  );
}
