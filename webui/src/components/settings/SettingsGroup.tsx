import type { ReactNode } from "react";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";

/**
 * The padding of a row inside a group.
 *
 * The first row has no padding under the group's title and the last
 * has none above the card's own padding, so the group reads as one
 * block with rows in it and not as a stack of cards.
 */
export const GROUP_ROW = "py-4 first:pt-0 last:pb-0";

export interface SettingsGroupProps {
  /** The name of the group. */
  title: string;
  /** One line of what the group is for. */
  description?: ReactNode;
  /** The rows of the group. */
  children: ReactNode;
}

/**
 * A group of settings.
 *
 * The unit of the settings page is the group, and a group is a card
 * (ADR-047): a title, an optional one-line description, and the
 * settings of the group inside it. A setting inside a group is a row,
 * not a card of its own, and the rows are separated by a hairline.
 *
 * The card is the same card the rest of the app uses, and the backup
 * tools use it too: the page is one kind of thing, not two.
 */
export function SettingsGroup({ title, description, children }: SettingsGroupProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-body font-semibold text-ink">{title}</CardTitle>
        {description ? <CardDescription>{description}</CardDescription> : null}
      </CardHeader>
      <CardContent>
        <div className="divide-y divide-line">{children}</div>
      </CardContent>
    </Card>
  );
}
