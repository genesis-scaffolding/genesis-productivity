import type { TimeLogCategory } from "@/lib/focus";
import { categoryLabel } from "@/lib/focus";
import { CATEGORY_HEX } from "@/lib/categoryColors";
import { formatMinutes } from "@/lib/format";

/**
 * The order the waffle and its legend read the categories in.
 *
 * The reader's order: work first, the active categories next, the
 * rest and sleep last. The shared `CATEGORY_ORDER` serves the daily
 * activity chart's stacking and stays as it is; this list is the
 * composition chart's own.
 */
const WAFFLE_ORDER: ReadonlyArray<TimeLogCategory> = [
  "work",
  "learning",
  "workout",
  "housework",
  "family",
  "play",
  "break",
  "personal",
  "other",
  "sleep",
];

/**
 * The life-balance composition: the ten categories over the trailing
 * 30 days, as a waffle.
 *
 * The chart is the view of the API's `minutes_by_category` (minutes,
 * over the trailing 30): the browser draws the categories it is given
 * and the share each one takes. Categories with no minutes are not
 * drawn; the legend lists only what is there.
 *
 * **The waffle is a 10 by 10 grid of 100 cells, one per percent of
 * the logged time.** A pie is poor at comparing the angles of small,
 * similar slices, and the long tail of a life is mostly small slices;
 * a cell per percent makes 4% against 6% a count, which the eye does
 * accurately. The cells are filled in the shared category palette,
 * in the chart's own order, largest share first.
 *
 * **The chart's order is the reader's order, not the palette's.**
 * The shared `CATEGORY_ORDER` stacks the daily activity chart and is
 * left alone; this chart lists the categories in the order they are
 * read: work first, then the active categories, sleep and the rest
 * last. `personal` and `other` keep their palette positions after
 * `break` and before `sleep` when they carry minutes.
 *
 * **The grid is the logged time, not all the time.** The unlogged
 * hours are the vast majority of a 30 day window and would bury the
 * chart in grey; the coverage (logged hours over the hours in the
 * window) is a caption line instead. `totalMinutes` carries it.
 */
export function CompositionChart({
  minutesByCategory,
  windowHours = 30 * 24,
  exclude = [],
}: {
  minutesByCategory: Record<string, number>;
  /** The length of the window, for the coverage caption. */
  windowHours?: number;
  /** The categories the window's waffle leaves out (sleep on Today). */
  exclude?: ReadonlyArray<string>;
}) {
  const data = WAFFLE_ORDER.filter(
    (cat) => !exclude.includes(cat) && (minutesByCategory[cat] ?? 0) > 0,
  ).map((cat) => ({
    category: cat as TimeLogCategory,
    minutes: minutesByCategory[cat] ?? 0,
  }));
  const total = data.reduce((sum, row) => sum + row.minutes, 0);
  if (total <= 0) return null;

  // One cell per percent, filled largest share first, and the
  // rounding is the largest-remainder method so the cells always sum
  // to exactly 100: no cell is invented and none is lost.
  const exact = data.map((row) => (row.minutes / total) * 100);
  const floors = exact.map(Math.floor);
  let remainder = 100 - floors.reduce((sum, value) => sum + value, 0);
  const order = exact
    .map((value, index) => ({ index, fraction: value - (floors[index] ?? 0) }))
    .sort((a, b) => b.fraction - a.fraction);
  const cells: number[] = [...floors];
  for (const { index } of order) {
    if (remainder <= 0) break;
    cells[index] = (cells[index] ?? 0) + 1;
    remainder -= 1;
  }
  const filled: TimeLogCategory[] = [];
  data.forEach((row, index) => {
    for (let i = 0; i < (cells[index] ?? 0); i += 1) filled.push(row.category);
  });

  // The coverage: the logged hours over the hours in the window.
  const loggedHours = total / 60;
  const coverage = Math.round((loggedHours / windowHours) * 100);

  return (
    <div className="flex flex-col items-center gap-4 sm:flex-row">
      <div className="flex w-44 shrink-0 flex-col items-center gap-2">
        <div
          role="img"
          aria-label={`Waffle of the logged time: ${data
            .map((row) => `${categoryLabel(row.category)} ${Math.round((row.minutes / total) * 100)} percent`)
            .join(", ")}`}
          className="grid w-40 grid-cols-10 gap-px"
        >
          {Array.from({ length: 100 }, (_, index) => {
            const category = filled[index];
            return (
              <span
                key={index}
                className="aspect-square rounded-[1px]"
                style={{ background: category ? CATEGORY_HEX[category] ?? CATEGORY_HEX.other : "transparent" }}
                title={category ? `${categoryLabel(category)}: ${formatMinutes(data.find((row) => row.category === category)!.minutes)}` : undefined}
              />
            );
          })}
        </div>
        <p className="text-center text-label text-ink-muted tabular-nums">
          {formatMinutes(total)} logged of {windowHours} h ({coverage}%)
        </p>
      </div>
      <ul className="grid flex-1 grid-cols-2 gap-x-4 gap-y-1.5 self-center">
        {data.map((row) => (
          <li key={row.category} className="flex items-center gap-1.5 text-label text-ink-muted">
            <span
              aria-hidden="true"
              className="size-2.5 shrink-0 rounded-sm"
              style={{ background: CATEGORY_HEX[row.category] ?? CATEGORY_HEX.other }}
            />
            <span className="truncate">{categoryLabel(row.category)}</span>
            <span className="ml-auto tabular-nums">{formatMinutes(row.minutes)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}