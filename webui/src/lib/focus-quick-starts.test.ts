import {
  DEFAULT_FOCUS_DURATIONS,
  focusDurations,
  quickStartBody,
  quickStarts,
  type FocusDurations,
} from "@/lib/focus-quick-starts";
import { describe, expect, it } from "vitest";

/**
 * The quick starts.
 *
 * The list is shared by the focus page's menu and the phone's quick
 * add tray, so it is decided once: what a short break is, how long a
 * long break is, and what the request says. The lengths are the
 * account's own, so the list is built from the lengths the
 * configuration document carries.
 */
describe("the quick starts", () => {
  it("lists the six sessions a start menu can begin without a dialog", () => {
    expect(quickStarts(DEFAULT_FOCUS_DURATIONS).map((start) => start.id)).toEqual([
      "work",
      "short-break",
      "long-break",
      "workout",
      "play",
      "sleep",
    ]);
  });

  it("makes a short break a five minute countdown of the break category", () => {
    const shortBreak = quickStarts(DEFAULT_FOCUS_DURATIONS).find(
      (start) => start.id === "short-break",
    );
    expect(shortBreak).toMatchObject({
      label: "Short break",
      category: "break",
      mode: "countdown",
      durationMinutes: 5,
    });
  });

  it("makes a long break a fifteen minute countdown of the break category", () => {
    const longBreak = quickStarts(DEFAULT_FOCUS_DURATIONS).find(
      (start) => start.id === "long-break",
    );
    expect(longBreak).toMatchObject({
      label: "Long break",
      category: "break",
      mode: "countdown",
      durationMinutes: 15,
    });
  });

  it("makes the work session a pomodoro countdown of the work category", () => {
    const work = quickStarts(DEFAULT_FOCUS_DURATIONS).find((start) => start.id === "work");
    expect(work).toMatchObject({
      label: "Work",
      category: "work",
      mode: "countdown",
      durationMinutes: 25,
    });
  });

  it("carries the lengths the account configured", () => {
    const durations: FocusDurations = {
      pomodoroMinutes: 40,
      shortBreakMinutes: 7,
      longBreakMinutes: 20,
    };
    const starts = quickStarts(durations);
    expect(starts.find((start) => start.id === "work")?.durationMinutes).toBe(40);
    expect(starts.find((start) => start.id === "short-break")?.durationMinutes).toBe(7);
    expect(starts.find((start) => start.id === "long-break")?.durationMinutes).toBe(20);
  });

  it("makes the workout, the play and the sleep count-ups of their own category", () => {
    const countUps = quickStarts(DEFAULT_FOCUS_DURATIONS).filter(
      (start) => start.mode === "countup",
    );
    expect(countUps.map((start) => start.label)).toEqual(["Workout", "Play", "Sleep"]);
    expect(countUps.map((start) => start.category)).toEqual(["workout", "play", "sleep"]);
    // A count-up has no length: it runs until it is stopped.
    for (const countUp of countUps) {
      expect(countUp.durationMinutes).toBeNull();
    }
  });

  it("carries a display label that says what pressing the pill does", () => {
    const starts = quickStarts(DEFAULT_FOCUS_DURATIONS);
    expect(starts.map((start) => start.display_label)).toEqual([
      "Start work",
      "Start short break",
      "Start long break",
      "Start workout",
      "Start play",
      "Start sleep",
    ]);
    // The recorded label is what the time log stores: plain, no verb.
    for (const start of starts) {
      expect(start.display_label).toBe(`Start ${start.label.toLowerCase()}`);
    }
  });

  it("sends the body the API takes", () => {
    const shortBreak = quickStarts(DEFAULT_FOCUS_DURATIONS).find(
      (start) => start.id === "short-break",
    );
    expect(quickStartBody(shortBreak!)).toEqual({
      label: "Short break",
      mode: "countdown",
      duration_minutes: 5,
      category: "break",
    });

    const sleep = quickStarts(DEFAULT_FOCUS_DURATIONS).find((start) => start.id === "sleep");
    expect(quickStartBody(sleep!)).toEqual({
      label: "Sleep",
      mode: "countup",
      duration_minutes: null,
      category: "sleep",
    });
  });
});

/**
 * The lengths of the countdown sessions.
 *
 * They come from the configuration document, and the built-in
 * lengths are the safety net for a document that does not answer.
 */
describe("the focus durations", () => {
  it("falls back to the built-in lengths for an empty document", () => {
    expect(focusDurations([])).toEqual(DEFAULT_FOCUS_DURATIONS);
  });

  it("reads the lengths the document carries", () => {
    expect(
      focusDurations([
        { path: "focus.pomodoro_minutes", value: 40 },
        { path: "focus.short_break_minutes", value: 7 },
        { path: "focus.long_break_minutes", value: 20 },
      ]),
    ).toEqual({
      pomodoroMinutes: 40,
      shortBreakMinutes: 7,
      longBreakMinutes: 20,
    });
  });

  it("keeps the built-in length for a field the document does not carry", () => {
    expect(
      focusDurations([{ path: "focus.pomodoro_minutes", value: 40 }]),
    ).toEqual({
      pomodoroMinutes: 40,
      shortBreakMinutes: 5,
      longBreakMinutes: 15,
    });
  });

  it("ignores a value that is not a length", () => {
    for (const value of [null, 0, -5, "twenty", 25.5]) {
      expect(focusDurations([{ path: "focus.pomodoro_minutes", value }])).toEqual(
        DEFAULT_FOCUS_DURATIONS,
      );
    }
  });
});
