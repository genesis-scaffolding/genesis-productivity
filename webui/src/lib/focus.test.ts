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
  parseYouTubeUrl,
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

/**
 * The YouTube reference of the focus music (ADR-053).
 *
 * The parse decides the playback backend: a YouTube video or playlist
 * rides the hidden player, everything else the audio path. The rules
 * are exact hosts, never a substring match, and the ids are checked
 * against the YouTube id alphabet.
 */
describe("the YouTube reference", () => {
  it("parses a watch link", () => {
    expect(parseYouTubeUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({
      src: "https://www.youtube.com/embed/dQw4w9WgXcQ",
      videoId: "dQw4w9WgXcQ",
      listId: "",
      fromMusic: false,
    });
  });

  it("parses a youtu.be link, ignoring its query", () => {
    expect(parseYouTubeUrl("https://youtu.be/dQw4w9WgXcQ?t=42")).toEqual({
      src: "https://www.youtube.com/embed/dQw4w9WgXcQ",
      videoId: "dQw4w9WgXcQ",
      listId: "",
      fromMusic: false,
    });
  });

  it("parses the embed, shorts, live and v shapes", () => {
    const embed = {
      src: "https://www.youtube.com/embed/dQw4w9WgXcQ",
      videoId: "dQw4w9WgXcQ",
      listId: "",
      fromMusic: false,
    };

    expect(parseYouTubeUrl("https://www.youtube.com/embed/dQw4w9WgXcQ")).toEqual(embed);
    expect(parseYouTubeUrl("https://www.youtube.com/shorts/dQw4w9WgXcQ")).toEqual(embed);
    expect(parseYouTubeUrl("https://www.youtube.com/live/dQw4w9WgXcQ")).toEqual(embed);
    expect(parseYouTubeUrl("https://m.youtube.com/v/dQw4w9WgXcQ")).toEqual(embed);
  });

  it("parses a watch link on every YouTube host", () => {
    const embed = {
      src: "https://www.youtube.com/embed/dQw4w9WgXcQ",
      videoId: "dQw4w9WgXcQ",
      listId: "",
      fromMusic: false,
    };

    expect(parseYouTubeUrl("https://youtube.com/watch?v=dQw4w9WgXcQ")).toEqual(embed);
    expect(parseYouTubeUrl("https://www.youtube-nocookie.com/watch?v=dQw4w9WgXcQ")).toEqual(embed);
  });

  it("ignores the watch link's other parameters", () => {
    expect(parseYouTubeUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=42s&si=abc&feature=share")).toEqual({
      src: "https://www.youtube.com/embed/dQw4w9WgXcQ",
      videoId: "dQw4w9WgXcQ",
      listId: "",
      fromMusic: false,
    });
  });

  it("does not care about the query order", () => {
    const list = {
      src: "https://www.youtube.com/embed/videoseries?list=PLtestplaylist01",
      videoId: "",
      listId: "PLtestplaylist01",
      fromMusic: false,
    };

    expect(parseYouTubeUrl("https://www.youtube.com/watch?list=PLtestplaylist01&v=dQw4w9WgXcQ")).toEqual(list);
    expect(parseYouTubeUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLtestplaylist01")).toEqual(list);
  });

  it("parses a playlist link", () => {
    expect(parseYouTubeUrl("https://www.youtube.com/playlist?list=PLtestplaylist01")).toEqual({
      src: "https://www.youtube.com/embed/videoseries?list=PLtestplaylist01",
      videoId: "",
      listId: "PLtestplaylist01",
      fromMusic: false,
    });
  });

  it("parses a YouTube Music playlist id", () => {
    expect(parseYouTubeUrl("https://www.youtube.com/playlist?list=OLAK5uy_nK2F7XqJmZ3")).toEqual({
      src: "https://www.youtube.com/embed/videoseries?list=OLAK5uy_nK2F7XqJmZ3",
      videoId: "",
      listId: "OLAK5uy_nK2F7XqJmZ3",
      fromMusic: false,
    });
  });

  it("parses an embed videoseries link", () => {
    expect(parseYouTubeUrl("https://www.youtube.com/embed/videoseries?list=PLtestplaylist01")).toEqual({
      src: "https://www.youtube.com/embed/videoseries?list=PLtestplaylist01",
      videoId: "",
      listId: "PLtestplaylist01",
      fromMusic: false,
    });
  });

  it("normalises a music.youtube.com watch link", () => {
    expect(parseYouTubeUrl("https://music.youtube.com/watch?v=dQw4w9WgXcQ")).toEqual({
      src: "https://www.youtube.com/embed/dQw4w9WgXcQ",
      videoId: "dQw4w9WgXcQ",
      listId: "",
      fromMusic: true,
    });
  });

  it("normalises a music.youtube.com playlist link", () => {
    expect(parseYouTubeUrl("https://music.youtube.com/playlist?list=OLAK5uy_nK2F7XqJmZ3")).toEqual({
      src: "https://www.youtube.com/embed/videoseries?list=OLAK5uy_nK2F7XqJmZ3",
      videoId: "",
      listId: "OLAK5uy_nK2F7XqJmZ3",
      fromMusic: true,
    });
  });

  it("rejects a music.youtube.com browse link, which then takes the audio path", () => {
    // The input then behaves as a non-YouTube URL: the audio path,
    // CSP-blocked, "Music failed". That is honest (ADR-053).
    expect(parseYouTubeUrl("https://music.youtube.com/browsempcluj")).toBeNull();
    expect(parseYouTubeUrl("https://music.youtube.com/channel/UCuAXFkgsw1L7xaCfnd5JJOw")).toBeNull();
    expect(parseYouTubeUrl("https://music.youtube.com/search?q=lofi")).toBeNull();
    expect(parseYouTubeUrl("https://music.youtube.com/library")).toBeNull();
  });

  it("rejects the adversarial hosts", () => {
    expect(parseYouTubeUrl("https://evilyoutube.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(parseYouTubeUrl("https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(parseYouTubeUrl("https://notyoutube.be/dQw4w9WgXcQ")).toBeNull();
    expect(parseYouTubeUrl("https://www.youtubekids.com/watch?v=dQw4w9WgXcQ")).toBeNull();
  });

  it("rejects the other schemes", () => {
    expect(parseYouTubeUrl("ftp://www.youtube.com/watch?v=dQw4w9WgXcQ")).toBeNull();
    expect(parseYouTubeUrl("javascript:alert(1)")).toBeNull();
    expect(parseYouTubeUrl("//www.youtube.com/watch?v=dQw4w9WgXcQ")).toBeNull();
  });

  it("rejects the invalid ids", () => {
    // Ten characters, too short.
    expect(parseYouTubeUrl("https://www.youtube.com/watch?v=dQw4w9WgXc")).toBeNull();
    // Twelve characters, too long.
    expect(parseYouTubeUrl("https://www.youtube.com/watch?v=dQw4w9WgXcQx")).toBeNull();
    // Not the id alphabet.
    expect(parseYouTubeUrl("https://www.youtube.com/watch?v=dQw4w9WgXc!")).toBeNull();
    // A playlist id of twelve characters, too short.
    expect(parseYouTubeUrl("https://www.youtube.com/playlist?list=PLtestplayl")).toBeNull();
    // No id at all.
    expect(parseYouTubeUrl("https://www.youtube.com/watch")).toBeNull();
    expect(parseYouTubeUrl("https://youtu.be/")).toBeNull();
  });

  it("rejects the empty string and the non-URL", () => {
    expect(parseYouTubeUrl("")).toBeNull();
    expect(parseYouTubeUrl("not a url")).toBeNull();
    expect(parseYouTubeUrl("/music/night-hum.mp3")).toBeNull();
  });

  it("rejects the shapes that are not content", () => {
    expect(parseYouTubeUrl("https://www.youtube.com/")).toBeNull();
    expect(parseYouTubeUrl("https://www.youtube.com/feed/subscriptions")).toBeNull();
    expect(parseYouTubeUrl("https://www.youtube.com/results?search_query=lofi")).toBeNull();
  });
});
