/**
 * The statistics page's tabs.
 *
 * The page is a set of period tabs (ADR-058), the way the settings
 * page is a set of category tabs (ADR-047): the tab is URL state
 * (`?tab=`), the first tab is the default and drops the parameter, and
 * a tab that is not in the registry falls back to the first one. The
 * tab *is* the period, so there is no period dropdown: the page asks
 * the API for the period the tab names, anchored to the week or the
 * month the URL carries.
 *
 * The module is pure: no React, no fetch. It is a leaf, and it is
 * unit tested without the DOM.
 */

import { currentMondayIso, currentMonthIso, mondayIsoOf } from "./calendar";

/** The API period a tab asks for. The wire strings live here, as leaf
 * modules do not import the API layer. */
export type StatisticsPeriod = "today" | "this-week" | "this-month";

/** The id of a statistics tab. */
export type StatisticsTabId = "today" | "week" | "month";

/** One tab of the statistics page. */
export interface StatisticsTab {
  /** The id in the query string. */
  id: StatisticsTabId;
  /** The name on the tab. */
  label: string;
  /** The API period the tab asks for. */
  period: StatisticsPeriod;
}

/** The tabs, in the order they are shown. */
export const STATISTICS_TABS: ReadonlyArray<StatisticsTab> = [
  { id: "today", label: "Today", period: "today" },
  { id: "week", label: "This week", period: "this-week" },
  { id: "month", label: "This month", period: "this-month" },
];

/** The tab the page opens on, and the one an unknown tab falls back to. */
export const DEFAULT_STATISTICS_TAB: StatisticsTabId = "today";

/**
 * The tab a value of the query string names.
 *
 * An unknown value falls back to the first tab: a bookmark to a tab
 * that is gone lands on the page, not on an error. The old `?period=`
 * links land here too (D6): the page writes `?tab=` on the first
 * render.
 */
export function statisticsTabFromValue(value: string | null | undefined): StatisticsTabId {
  const found = STATISTICS_TABS.find((tab) => tab.id === value);
  return found ? found.id : DEFAULT_STATISTICS_TAB;
}

/** The tab of a query string. */
export function statisticsTabFromSearchParams(params: URLSearchParams): StatisticsTabId {
  return statisticsTabFromValue(params.get("tab"));
}

/** The API period of a tab. */
export function periodForTab(tab: StatisticsTabId): StatisticsPeriod {
  return STATISTICS_TABS.find((entry) => entry.id === tab)?.period ?? "today";
}

/** The Monday the week tab shows, from the URL or the current week. */
export function weekFromSearchParams(params: URLSearchParams): string {
  return mondayIsoOf(params.get("week") ?? "") ?? currentMondayIso();
}

/** The month the month tab shows, from the URL or the current month. */
export function monthFromSearchParams(params: URLSearchParams): string {
  const raw = params.get("month") ?? "";
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(raw) ? raw : currentMonthIso();
}