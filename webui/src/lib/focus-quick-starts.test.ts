import { QUICK_STARTS, quickStartBody, LONG_BREAK_MINUTES, POMODORO_DURATION, SHORT_BREAK_MINUTES } from "@/lib/focus-quick-starts";
import { describe, expect, it } from "vitest";

/**
 * The quick starts.
 *
 * The list is shared by the focus page's menu and the phone's quick
 * add tray, so it is decided once: what a short break is, how long a
 * long break is, and what the request says.
 */
describe("the quick starts", () => {
  it("lists the five sessions a start menu can begin without a dialog", () => {
    expect(QUICK_STARTS.map((start) => start.id)).toEqual([
      "work",
      "short-break",
      "long-break",
      "workout",
      "play",
      "sleep",
    ]);
  });

  it("makes a short break a five minute countdown of the break category", () => {
    const shortBreak = QUICK_STARTS.find((start) => start.id === "short-break");
    expect(shortBreak).toMatchObject({
      label: "Short break",
      category: "break",
      mode: "countdown",
      durationMinutes: 5,
    });
    expect(SHORT_BREAK_MINUTES).toBe(5);
  });

  it("makes a long break a fifteen minute countdown of the break category", () => {
    const longBreak = QUICK_STARTS.find((start) => start.id === "long-break");
    expect(longBreak).toMatchObject({
      label: "Long break",
      category: "break",
      mode: "countdown",
      durationMinutes: 15,
    });
    expect(LONG_BREAK_MINUTES).toBe(15);
  });

  it("makes the work session a pomodoro countdown of the work category", () => {
    const work = QUICK_STARTS.find((start) => start.id === "work");
    expect(work).toMatchObject({
      label: "Work",
      category: "work",
      mode: "countdown",
      durationMinutes: POMODORO_DURATION,
    });
    expect(POMODORO_DURATION).toBe(25);
  });

  it("makes the workout, the play and the sleep count-ups of their own category", () => {
    const countUps = QUICK_STARTS.filter((start) => start.mode === "countup");
    expect(countUps.map((start) => start.label)).toEqual(["Workout", "Play", "Sleep"]);
    expect(countUps.map((start) => start.category)).toEqual(["workout", "play", "sleep"]);
    // A count-up has no length: it runs until it is stopped.
    for (const countUp of countUps) {
      expect(countUp.durationMinutes).toBeNull();
    }
  });

  it("carries a display label that says what pressing the pill does", () => {
    expect(QUICK_STARTS.map((start) => start.display_label)).toEqual([
      "Start work",
      "Start short break",
      "Start long break",
      "Start workout",
      "Start play",
      "Start sleep",
    ]);
    // The recorded label is what the time log stores: plain, no verb.
    for (const start of QUICK_STARTS) {
      expect(start.display_label).toBe(`Start ${start.label.toLowerCase()}`);
    }
  });

  it("sends the body the API takes", () => {
    const shortBreak = QUICK_STARTS.find((start) => start.id === "short-break");
    expect(quickStartBody(shortBreak!)).toEqual({
      label: "Short break",
      mode: "countdown",
      duration_minutes: 5,
      category: "break",
    });

    const sleep = QUICK_STARTS.find((start) => start.id === "sleep");
    expect(quickStartBody(sleep!)).toEqual({
      label: "Sleep",
      mode: "countup",
      duration_minutes: null,
      category: "sleep",
    });
  });
});
