import type { ReactNode } from "react";

import { FilterChip } from "@/components/filters/FilterChip";
import { SearchField } from "@/components/filters/SearchField";
import { FilterButton } from "@/components/table/FilterButton";
import { SortMenu, type SortableField } from "@/components/table/SortMenu";
import {
  ViewingOptions,
  type GroupableField,
  type ViewableColumn,
} from "@/components/table/ViewingOptions";
import { useMediaQuery, MD_UP } from "@/hooks/use-media-query";
import type { SortSpec } from "@/lib/query-params";
import type { ViewChoice, ViewMode } from "@/lib/view-mode";

/**
 * The view choice of a list.
 */
export interface ViewChoiceOption {
  /** The choice: the room decides, the table, or the cards. */
  choice: ViewChoice;
  /**
   * The choice changes.
   *
   * Absent means the list has no view choice: the reader does not get
   * a say in how the list is drawn.
   */
  onChange?: (choice: ViewChoice) => void;
}

/**
 * The controls of a list.
 *
 * Every part is optional. What a list shows above itself is the
 * list's own decision, and the toolbar draws what it is given.
 *
 * The fields the reader can sort by and group by are not here: they
 * are the list's own columns, and the list knows them.
 */
export interface ListControls {
  /** The search field. */
  search?: {
    id: string;
    value: string;
    onCommit: (value: string) => void;
    placeholder?: string;
  };
  /** The filter button and the panel it opens. */
  filters?: {
    /** The number of the active filters. */
    count: number;
    /** The panel's content. */
    content: ReactNode;
    /** Every filter goes. */
    onClear?: () => void;
  };
  /** The sort. */
  sort?: {
    /** The levels, in order. The first is the primary sort. */
    levels: SortSpec[];
    /** The sort changes. */
    onChange: (sort: SortSpec[]) => void;
    /**
     * The sort button.
     *
     * The button is the control for a list whose headers are not in
     * reach. A list that sorts by its headers does not need it, and
     * a page that is only displaying information does not want it.
     */
    button?: boolean;
  };
  /** The viewing options: how the list is drawn. */
  viewing?: {
    /** The view choice. Absent means the list offers no choice. */
    view?: ViewChoiceOption;
    /** The group by. Absent means the list is not grouped. */
    group?: {
      value: string | null;
      onChange: (id: string | null) => void;
    };
    /** The columns the reader can show or hide. */
    columns?: Array<ViewableColumn>;
  };
  /**
   * The conditions: the chips of the active filters.
   *
   * They are the reader's evidence that the list is filtered. The row
   * they are in scrolls sideways on its own, so a long list of them
   * never pushes the page sideways.
   */
  conditions?: ReactNode;
}

/**
 * The toolbar of a list.
 *
 * The controls of a list live here, and they are one thing with the
 * list under them: the search, the filters, the sort and the viewing
 * options are how the reader reads the list.
 *
 * The desktop has two rows: the controls, and the conditions under
 * them. The phone has one row of controls under the search field, and
 * no conditions: the sheet holds them, and the buttons say how many
 * are on.
 */
export function ListToolbar({
  search,
  filters,
  sort,
  viewing,
  conditions,
}: {
  search?: ListControls["search"];
  filters?: ListControls["filters"];
  sort?: ListControls["sort"] & { fields: SortableField[] };
  viewing?: {
    mode: ViewMode;
    view?: ViewChoiceOption;
    group?: {
      value: string | null;
      onChange: (id: string | null) => void;
      fields: Array<GroupableField>;
    };
    columns?: Array<ViewableColumn>;
  };
  conditions?: ReactNode;
}) {
  const isDesktop = useMediaQuery(MD_UP);

  // The buttons are as tall as the search field beside them: a row of
  // controls of two heights reads as two rows.
  const buttonHeight = isDesktop ? "h-8" : "h-11";

  const buttons = (
    <>
      {filters ? (
        <FilterButton
          count={filters.count}
          content={filters.content}
          onClear={filters.onClear}
          className={buttonHeight}
        />
      ) : null}
      {sort && sort.button !== false ? (
        <SortMenu
          fields={sort.fields}
          levels={sort.levels}
          onChange={sort.onChange}
          className={`${buttonHeight} max-w-[8rem] sm:max-w-[12rem]`}
        />
      ) : null}
      {viewing ? (
        <ViewingOptions
          mode={viewing.mode}
          view={viewing.view}
          group={viewing.group}
          columns={viewing.columns}
          className={buttonHeight}
        />
      ) : null}
    </>
  );

  if (!isDesktop) {
    return (
      <div className="space-y-2" data-toolbar="phone">
        {search ? (
          <SearchField
            id={search.id}
            value={search.value}
            onCommit={search.onCommit}
            placeholder={search.placeholder}
            hideLabel
            className="min-w-0"
            inputClassName="h-11"
          />
        ) : null}
        <div className="flex items-center gap-2">{buttons}</div>
      </div>
    );
  }

  return (
    <div className="space-y-2" data-toolbar="desktop">
      {/* The row hangs from the bottom: the search field carries a
          label above it, and the buttons belong beside the field,
          not beside the label. */}
      <div className="flex items-end gap-2">
        {search ? (
          <SearchField
            id={search.id}
            value={search.value}
            onCommit={search.onCommit}
            placeholder={search.placeholder}
            className="min-w-[12rem] flex-1"
          />
        ) : null}
        {buttons}
      </div>
      {conditions || search && search.value !== "" ? (
        <div className="overflow-x-auto" data-conditions="">
          <div className="flex w-max items-center gap-2">
            {/* The search is a condition: a reader who searches needs
                to see that the search is what narrowed the list. */}
            {search && search.value !== "" ? (
              <FilterChip
                label={`Search: ${search.value}`}
                onRemove={() => search.onCommit("")}
              />
            ) : null}
            {conditions}
          </div>
        </div>
      ) : null}
    </div>
  );
}
