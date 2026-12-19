import { describe, expect, it } from "vitest";

import type { ActiveSession } from "@/api/types";

import {
  clockUrgency,
  countdownProgress,
  elapsedSeconds,
  focusBackgroundUrl,
  focusMusicAutoplay,
  focusMusicTrack,
  formatClock,
  minutesToNextMilestone,
  remainingSeconds,
  sessionLabel,
  sessionSeconds,
} from "./focus";

/**
 * The focus clock's arithmetic.
 *
 * A fixed clock: the times are exact, so the numbers the clock shows
 * are pinned.
 */

const NOW = Date.parse("2026-09-05T10:00:00.000Z");

function session(overrides: Partial<ActiveSession> = {}): ActiveSession {
  return {
    uid: "l-1",
    label: "Reading",
    start: "2026-09-05T09:00:00.000Z",
    due: null,
    mode: "countup",
    status: "in-progress",
    category: "play",
    task_id: null,
    task_title: null,
    description: null,
    last_milestone_minutes: 0,
    ...overrides,
  };
}

describe("the focus clock's arithmetic", () => {
  it("counts the elapsed time of a countup session", () => {
    expect(elapsedSeconds(session(), NOW)).toBe(3600);
    expect(sessionSeconds(session(), NOW)).toBe(3600);
  });

  it("counts the remaining time of a countdown session", () => {
    const countdown = session({
      mode: "countdown",
      start: "2026-09-05T09:30:00.000Z",
      due: "2026-09-05T10:30:00.000Z",
    });

    expect(remainingSeconds(countdown, NOW)).toBe(1800);
    expect(sessionSeconds(countdown, NOW)).toBe(1800);
  });

  it("reads zero when the countdown is over", () => {
    const countdown = session({
      mode: "countdown",
      start: "2026-09-05T09:00:00.000Z",
      due: "2026-09-05T09:30:00.000Z",
    });

    expect(remainingSeconds(countdown, NOW)).toBe(0);
    expect(sessionSeconds(countdown, NOW)).toBe(0);
    expect(formatClock(sessionSeconds(countdown, NOW))).toBe("00:00");
  });

  it("never counts below zero", () => {
    const startedLater = session({ start: "2026-09-05T11:00:00.000Z" });

    expect(elapsedSeconds(startedLater, NOW)).toBe(0);
  });

  it("turns amber under five minutes and red at zero", () => {
    const countdown = session({
      mode: "countdown",
      start: "2026-09-05T09:00:00.000Z",
      due: "2026-09-05T11:00:00.000Z",
    });

    expect(clockUrgency(countdown, NOW)).toBe("calm");
    // Four minutes left.
    expect(clockUrgency(countdown, NOW + 56 * 60 * 1000)).toBe("ending");
    // The countdown is over.
    expect(clockUrgency(countdown, NOW + 61 * 60 * 1000)).toBe("over");
  });

  it("keeps a short countup session in the calm urgency", () => {
    // It started ten minutes ago.
    const short = session({ start: "2026-09-05T09:50:00.000Z" });
    expect(clockUrgency(short, NOW)).toBe("calm");
  });

  it("calls a long countup long, and a longer one overrun", () => {
    // Half an hour on.
    const half = session({ start: "2026-09-05T09:30:00.000Z" });
    expect(clockUrgency(half, NOW)).toBe("long");

    // Ninety minutes on.
    const long = session({ start: "2026-09-05T08:30:00.000Z" });
    expect(clockUrgency(long, NOW)).toBe("overrun");
  });

  it("formats the clock as minutes and seconds, or hours", () => {
    expect(formatClock(0)).toBe("00:00");
    expect(formatClock(9)).toBe("00:09");
    expect(formatClock(65)).toBe("01:05");
    expect(formatClock(3600)).toBe("1:00:00");
    expect(formatClock(3725)).toBe("1:02:05");
  });

  it("reports the share of a countdown that has passed", () => {
    const countdown = session({
      mode: "countdown",
      start: "2026-09-05T09:00:00.000Z",
      due: "2026-09-05T11:00:00.000Z",
    });

    expect(countdownProgress(countdown, NOW)).toBe(0.5);
    expect(countdownProgress(session(), NOW)).toBe(0);
  });

  it("counts the minutes to the next milestone", () => {
    // An hour in: the 30 and the 60 minute milestones have passed.
    expect(minutesToNextMilestone(session(), NOW)).toBe(30);
    // Three quarters of an hour in: the 60 minute milestone is next.
    expect(minutesToNextMilestone(session({ start: "2026-09-05T09:15:00.000Z" }), NOW)).toBe(15);
  });

  it("shows the task's title with the label when there is one", () => {
    expect(sessionLabel(session())).toBe("Reading");
    expect(sessionLabel(session({ task_title: "Read a book" }))).toBe("Reading · Read a book");
  });
});

/**
 * The background of a focus session.
 *
 * The chain is the category's own background, else the default
 * background, else the gradient (ADR-045).
 */
describe("the focus background", () => {
  it("uses the background of the session's own category", () => {
    const values = {
      "focus.background_url": "/backgrounds/default.gif",
      "focus.background_work": "/backgrounds/deep-work.gif",
    };

    expect(focusBackgroundUrl(values, "work")).toBe("/backgrounds/deep-work.gif");
  });

  it("falls back to the default background", () => {
    const values = {
      "focus.background_url": "/backgrounds/default.gif",
      "focus.background_work": "/backgrounds/deep-work.gif",
    };

    expect(focusBackgroundUrl(values, "sleep")).toBe("/backgrounds/default.gif");
  });

  it("falls back to the default for a category the document does not know", () => {
    const values = { "focus.background_url": "/backgrounds/default.gif" };

    expect(focusBackgroundUrl(values, "hobby")).toBe("/backgrounds/default.gif");
  });

  it("paints the gradient when nothing is set", () => {
    expect(focusBackgroundUrl({}, "work")).toBe("");
    expect(focusBackgroundUrl({ "focus.background_url": "" }, "work")).toBe("");
    expect(focusBackgroundUrl({ "focus.background_work": "" }, "work")).toBe("");
  });
});

/**
 * The music of a focus session.
 *
 * The account's choice, read from the configuration document the way
 * the background is (ADR-049). The chain is the category's own
 * track, else the default track, else silence.
 */
describe("the focus music", () => {
  const OPTIONS = [
    { value: "/music/focus-flow.mp3", label: "Focus Flow" },
    { value: "/music/deep-rain.mp3", label: "Deep Rain" },
    { value: "/music/night-hum.mp3", label: "Night Hum" },
  ];

  it("returns the track and the name the catalogue gives it", () => {
    const values = { "focus.music_track": "/music/night-hum.mp3" };

    expect(focusMusicTrack(values, OPTIONS, "work")).toEqual({
      url: "/music/night-hum.mp3",
      label: "Night Hum",
    });
  });

  it("uses the track of the session's own category", () => {
    const values = {
      "focus.music_track": "/music/night-hum.mp3",
      "focus.music_work": "/music/deep-rain.mp3",
    };

    expect(focusMusicTrack(values, OPTIONS, "work")).toEqual({
      url: "/music/deep-rain.mp3",
      label: "Deep Rain",
    });
  });

  it("falls back to the default track", () => {
    const values = {
      "focus.music_track": "/music/night-hum.mp3",
      "focus.music_work": "/music/deep-rain.mp3",
    };

    expect(focusMusicTrack(values, OPTIONS, "sleep")).toEqual({
      url: "/music/night-hum.mp3",
      label: "Night Hum",
    });
  });

  it("falls back to the default for a category the document does not know", () => {
    const values = { "focus.music_track": "/music/night-hum.mp3" };

    expect(focusMusicTrack(values, OPTIONS, "hobby")).toEqual({
      url: "/music/night-hum.mp3",
      label: "Night Hum",
    });
  });

  it("is silent when the account has chosen no track", () => {
    expect(focusMusicTrack({}, OPTIONS, "work")).toEqual({ url: "", label: "" });
    expect(focusMusicTrack({ "focus.music_track": "" }, OPTIONS, "work")).toEqual({ url: "", label: "" });
    expect(focusMusicTrack({ "focus.music_work": "" }, OPTIONS, "work")).toEqual({ url: "", label: "" });
  });

  it("keeps a track the catalogue does not know as its own label", () => {
    const values = { "focus.music_track": "https://example.com/track.mp3" };

    expect(focusMusicTrack(values, OPTIONS, "work")).toEqual({
      url: "https://example.com/track.mp3",
      label: "https://example.com/track.mp3",
    });
  });
});

/**
 * The autoplay switch.
 *
 * The music starts by itself unless the account has turned the switch
 * off (ADR-049).
 */
describe("the focus music autoplay", () => {
  it("is on when the account has said nothing", () => {
    expect(focusMusicAutoplay({})).toBe(true);
  });

  it("is off when the account has turned it off", () => {
    expect(focusMusicAutoplay({ "focus.music_autoplay": false })).toBe(false);
  });

  it("is on when the account has turned it on", () => {
    expect(focusMusicAutoplay({ "focus.music_autoplay": true })).toBe(true);
  });
});
