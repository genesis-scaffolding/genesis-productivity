import { LogOut, Monitor, Moon, Sun } from "lucide-react";
import { useEffect, useRef } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { ApiError } from "@/api/client";
import { useLogout, usePatchUserConfig } from "@/api/mutations";
import { useSession, useUserConfig } from "@/api/queries";
import { BackupPanel } from "@/components/BackupPanel";
import { ConfigField } from "@/components/ConfigField";
import { NotificationPermissions } from "@/components/NotificationPermissions";
import { PageHeader } from "@/components/PageHeader";
import { GROUP_ROW, SettingsGroup } from "@/components/settings/SettingsGroup";
import { QuickActionsTab } from "@/components/settings/QuickActionsTab";
import { SessionTypesGroup } from "@/components/settings/SessionTypesGroup";
import { Button } from "@/components/ui/button";
import { PanelSkeleton, TextSkeleton } from "@/components/LoadingStates";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { LG_UP, useMediaQuery } from "@/hooks/use-media-query";
import { cn } from "@/lib/utils";
import {
  DEFAULT_SETTINGS_TAB,
  SETTINGS_TABS,
  ownedSections,
  settingsTabFromValue,
  type SettingsTabId,
} from "@/lib/settings";
import { useToast } from "@/providers/toast-provider";
import { useTheme, type Theme } from "@/providers/theme-provider";

/** The app's themes, in the order the settings page draws them. */
const THEMES: Array<{ value: Theme; label: string; Icon: typeof Sun }> = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
];

/** The key of the default background in the focus section. */
const FOCUS_DEFAULT_KEY = "background_url";

/** The key of the default music track in the focus section. */
const FOCUS_DEFAULT_MUSIC_KEY = "music_track";

/** The key of the music autoplay switch in the focus section. */
const FOCUS_MUSIC_AUTOPLAY_KEY = "music_autoplay";

/**
 * The keys of the three session durations in the focus section.
 *
 * The lengths of the work session and of the two breaks: the quick
 * starts begin a session of that length.
 */
const FOCUS_DURATION_KEYS = ["pomodoro_minutes", "short_break_minutes", "long_break_minutes"];

/**
 * One group of the settings page.
 *
 * A group is a card (ADR-047). A group of fields draws them from one
 * section of the document; the other groups are the page's own: the
 * theme, the account, the wizard and the backup tools.
 */
type Group =
  | { kind: "appearance"; title: string; description: string }
  | { kind: "account"; title: string }
  | { kind: "browser"; title: string }
  | { kind: "quick-actions"; title: string }
  | { kind: "session-types"; title: string }
  | { kind: "setup"; title: string; description: string }
  | {
      kind: "fields";
      title: string;
      description?: string;
      /** The section of the document the fields come from. */
      section: string;
      /** The keys of the section the group holds. */
      keys?: string[];
      /** The keys of the section the group leaves out. */
      excludeKeys?: string[];
      /** The types of the section the group holds. */
      types?: string[];
      /** The fields are tiles in a grid, not rows in a list. */
      tiles?: boolean;
    }
  | { kind: "other"; title: string; description: string };

/**
 * The groups of every tab.
 *
 * The registry in `lib/settings.ts` says which section belongs to
 * which tab; this says how a tab's section is cut into groups. The
 * focus section is the one that is cut the most: the default
 * background and the default track are settings of their own, the
 * ten category backgrounds and the ten category tracks are lists of
 * choices, and the autoplay switch is the music's own setting.
 */
const GROUPS: Record<SettingsTabId, Group[]> = {
  general: [
    {
      kind: "appearance",
      title: "Appearance",
      description: "The theme of the app. The choice is stored on this device.",
    },
    { kind: "account", title: "Account" },
    { kind: "fields", title: "Game", section: "game" },
    {
      kind: "other",
      title: "Other settings",
      description: "Settings the app has no category of its own for yet.",
    },
  ],
  notifications: [
    {
      kind: "browser",
      title: "Browser notifications",
    },
    {
      kind: "fields",
      title: "ntfy server",
      description:
        "The server the app posts its notifications to, and the topic it posts them to.",
      section: "ntfy",
    },
  ],
  focus: [
    {
      kind: "fields",
      title: "Session durations",
      description:
        "The length of the work session and of the two breaks. The quick starts use them.",
      section: "focus",
      keys: FOCUS_DURATION_KEYS,
    },
    {
      kind: "session-types",
      title: "Session types",
    },
    {
      kind: "fields",
      title: "Default background",
      description:
        "The background of the focus overlay when a session category has none of its own.",
      section: "focus",
      keys: [FOCUS_DEFAULT_KEY],
    },
    {
      kind: "fields",
      title: "Category backgrounds",
      description:
        "One background per session category. The category's own background wins over the default one.",
      section: "focus",
      excludeKeys: [FOCUS_DEFAULT_KEY],
      types: ["background"],
      tiles: true,
    },
    {
      kind: "fields",
      title: "Music",
      description: "The music the fullscreen focus overlay loops while it is up.",
      section: "focus",
      keys: [FOCUS_DEFAULT_MUSIC_KEY, FOCUS_MUSIC_AUTOPLAY_KEY],
    },
    {
      kind: "fields",
      title: "Music by category",
      description:
        "One track per session category. The category's own track wins over the default one.",
      section: "focus",
      excludeKeys: [FOCUS_DEFAULT_MUSIC_KEY, FOCUS_MUSIC_AUTOPLAY_KEY],
      types: ["music"],
      tiles: true,
    },
  ],
  tasks: [
    {
      kind: "fields",
      title: "Recurring tasks",
      description: "How many future occurrences of a recurring task are kept.",
      section: "recurrence",
    },
  ],
  "quick-actions": [
    {
      kind: "quick-actions",
      title: "Quick actions",
    },
  ],
  setup: [
    {
      kind: "fields",
      title: "Setup state",
      description: "The state of the setup wizard.",
      section: "onboarding",
    },
    {
      kind: "setup",
      title: "Run setup again",
      description:
        "The setup wizard asks its questions again. Your data stays as it is: your profile, projects, tasks, journal entries and contacts are not touched.",
    },
  ],
  data: [],
};

/**
 * The settings page.
 *
 * The page is a set of category tabs, and a group of settings is a
 * card (ADR-047). The tabs are the sections the configuration
 * document already has, so a new field needs no page code: it lands in
 * the group of its section, and a section no tab owns lands in the
 * "Other settings" group.
 *
 * The page is one page at every width. The tab list is a horizontal
 * strip below `lg` and a vertical rail from `lg` up, which is where
 * the app stops being a phone (ADR-042). The orientation is the only
 * thing the viewport decides, and the tab itself is URL state
 * (`?tab=`), so a tab is linkable, the back button works and the tab
 * survives a reload.
 */
export function Settings() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const config = useUserConfig();
  const patch = usePatchUserConfig();

  const tab = settingsTabFromValue(searchParams.get("tab"));
  const isDesktop = useMediaQuery(LG_UP);
  const stripRef = useRef<HTMLDivElement>(null);
  const { theme, setTheme } = useTheme();
  const session = useSession();
  const logout = useLogout();

  function setTab(next: string) {
    const params = new URLSearchParams(searchParams);
    if (next === DEFAULT_SETTINGS_TAB) params.delete("tab");
    else params.set("tab", next);
    setSearchParams(params);
  }

  // The strip scrolls sideways on a phone, so the tab the reader is
  // on has to be in view when the page opens. The strip is measured,
  // not assumed: the labels are wider once the font has loaded, and
  // the window may be resized under the page.
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    const list = strip.querySelector<HTMLElement>('[data-slot="tabs-list"]');

    function centerActive() {
      const active = strip?.querySelector<HTMLElement>('[data-state="active"]');
      if (!active || !strip) return;
      const stripBox = strip.getBoundingClientRect();
      const activeBox = active.getBoundingClientRect();
      const delta = activeBox.left - stripBox.left - (stripBox.width - activeBox.width) / 2;
      if (Math.abs(delta) < 1) return;
      strip.scrollBy({ left: delta });
    }

    centerActive();
    // jsdom has no ResizeObserver, and a browser without one does not
    // need the strip to follow the window.
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(centerActive);
    observer.observe(strip);
    if (list) observer.observe(list);
    return () => observer.disconnect();
  }, [tab]);

  const fields = config.data?.fields ?? [];

  async function runSetupAgain() {
    try {
      // The decision is set, not cleared: it is a decision, not a
      // setting. The skipped flag goes with it, so the wizard starts
      // from the beginning and not from a skipped state.
      await patch.mutateAsync({ onboarding: { completed: false, skipped: false } });
      navigate("/setup");
    } catch (error) {
      toast.push(
        error instanceof ApiError ? error.message : "The setup could not be started again.",
        "danger",
      );
    }
  }

  function renderGroup(group: Group) {
    switch (group.kind) {
      case "appearance":
        return (
          <SettingsGroup key={group.title} title={group.title} description={group.description}>
            <div className={GROUP_ROW}>
              <ToggleGroup
                type="single"
                variant="outline"
                size="sm"
                value={theme}
                onValueChange={(value) => {
                  if (value) setTheme(value as Theme);
                }}
              >
                {THEMES.map(({ value, label, Icon }) => (
                  <ToggleGroupItem key={value} value={value} aria-label={`${label} theme`}>
                    <Icon aria-hidden="true" className="size-4" />
                    {label}
                  </ToggleGroupItem>
                ))}
              </ToggleGroup>
            </div>
          </SettingsGroup>
        );

      case "browser":
        // The browser notification control (ADR-054): the one-time
        // enable control and the status line. It is not a section of
        // the configuration document: the permission is the
        // browser's, not the server's.
        return <NotificationPermissions key={group.title} />;

      case "quick-actions":
        // The quick action list of the phone's tray (ADR-055). It is
        // a list of choices with a cap and an order, so it is not a
        // row with a Save button: the tab draws the list itself, the
        // way the data tab draws the backup tools.
        return <QuickActionsTab key={group.title} />;

      case "session-types":
        // The session types are their own model (ADR-056): the
        // definitions live in their own section of the document, and
        // the section draws the two tables and the add control
        // itself, the way the quick actions tab draws its list.
        return <SessionTypesGroup key={group.title} />;

      case "account":
        return (
          <SettingsGroup
            key={group.title}
            title={group.title}
            description={
              session.isPending ? (
                /* The name is not known yet: the page does not
                   write a placeholder of its own (ADR-046). */
                <TextSkeleton lines={1} className="h-4 w-40" />
              ) : session.data?.username ? (
                /* The sentence is only said when the name is
                   known: a sentence with a hole in it reads as a
                   broken sentence. */
                `Signed in as ${session.data.username}.`
              ) : null
            }
          >
            <div className={GROUP_ROW}>
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={logout.isPending}
                onClick={() => {
                  logout.mutate(undefined, { onSuccess: () => navigate("/login", { replace: true }) });
                }}
              >
                <LogOut aria-hidden="true" className="size-4" />
                Sign out
              </Button>
            </div>
          </SettingsGroup>
        );

      case "setup":
        return (
          <SettingsGroup key={group.title} title={group.title} description={group.description}>
            <div className={GROUP_ROW}>
              <Button type="button" size="sm" variant="outline" onClick={runSetupAgain} disabled={patch.isPending}>
                {patch.isPending ? "Starting..." : "Run setup again"}
              </Button>
            </div>
          </SettingsGroup>
        );

      case "fields": {
        const groupFields = fields.filter((field) => {
          if (field.section !== group.section) return false;
          if (group.types && !group.types.includes(field.type)) return false;
          if (group.keys) return group.keys.includes(field.key);
          if (group.excludeKeys) return !group.excludeKeys.includes(field.key);
          return true;
        });
        return (
          <SettingsGroup key={group.title} title={group.title} description={group.description}>
            {config.isPending ? (
              <div className={GROUP_ROW}>
                <PanelSkeleton />
              </div>
            ) : config.isError ? (
              <div className={GROUP_ROW}>
                <p role="alert" className="text-body text-danger">
                  {config.error instanceof ApiError
                    ? config.error.message
                    : "The configuration could not be read."}
                </p>
              </div>
            ) : group.tiles ? (
              <div className={`grid grid-cols-1 gap-3 lg:grid-cols-2 ${GROUP_ROW}`}>
                {groupFields.map((field) => (
                  <ConfigField key={field.path} field={field} variant="tile" />
                ))}
              </div>
            ) : (
              groupFields.map((field) => <ConfigField key={field.path} field={field} />)
            )}
          </SettingsGroup>
        );
      }

      case "other": {
        const owned = ownedSections();
        const otherFields = fields.filter((field) => !owned.includes(field.section));
        if (config.isPending || config.isError || otherFields.length === 0) return null;
        return (
          <SettingsGroup key={group.title} title={group.title} description={group.description}>
            {otherFields.map((field) => (
              <ConfigField key={field.path} field={field} />
            ))}
          </SettingsGroup>
        );
      }
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" caption="Account, configuration and data management." />

      <Tabs
        value={tab}
        onValueChange={setTab}
        orientation={isDesktop ? "vertical" : "horizontal"}
        className={isDesktop ? "items-start gap-6" : "flex-col gap-4"}
      >
        <div
          ref={stripRef}
          // The strip scrolls sideways on a phone. The mobile rule
          // forces overflow-y to hidden so the strip can never scroll
          // or chop vertically (CSS computes overflow-y: auto to
          // auto when overflow-x is auto, so it must be stated), and
          // hides its scrollbar; horizontal scrolling is kept.
          className={
            isDesktop
              ? "sticky top-0 z-10 shrink-0"
              : "scrollbar-hidden overflow-x-auto overflow-y-hidden"
          }
        >
          <TabsList className={isDesktop ? "flex-col items-stretch gap-1" : "w-max gap-1"}>
            {SETTINGS_TABS.map((entry) => (
              <TabsTrigger
                key={entry.id}
                value={entry.id}
                className={cn(
                  "h-auto flex-none px-3 py-2 text-body text-ink-muted",
                  isDesktop ? "w-full justify-start" : "shrink-0",
                )}
              >
                {entry.label}
              </TabsTrigger>
            ))}
          </TabsList>
        </div>

        {SETTINGS_TABS.map((entry) => (
          <TabsContent key={entry.id} value={entry.id} className="space-y-6">
            {entry.id === "data" ? (
              <BackupPanel />
            ) : (
              GROUPS[entry.id].map((group) => renderGroup(group))
            )}
          </TabsContent>
        ))}
      </Tabs>
    </div>
  );
}
