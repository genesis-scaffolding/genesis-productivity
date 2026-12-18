import { LogOut, Monitor, Moon, Sun } from "lucide-react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { ApiError } from "@/api/client";
import { useLogout, usePatchUserConfig } from "@/api/mutations";
import { useSession, useUserConfig } from "@/api/queries";
import { BackupPanel } from "@/components/BackupPanel";
import { ConfigField } from "@/components/ConfigField";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { PanelSkeleton, TextSkeleton } from "@/components/LoadingStates";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { useToast } from "@/providers/toast-provider";
import { useTheme, type Theme } from "@/providers/theme-provider";

/** The app's themes, in the order the settings page draws them. */
const THEMES: Array<{ value: Theme; label: string; Icon: typeof Sun }> = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
];

/**
 * The settings page.
 *
 * The page renders itself from the configuration document: every
 * field of the document is one `ConfigField`, so the page does not
 * know what a field is and a new field needs no page code.
 *
 * The tabs are URL state (`?tab=`), so a tab is linkable and the
 * back button works.
 */
export function Settings() {
  const [searchParams, setSearchParams] = useSearchParams();
  const navigate = useNavigate();
  const toast = useToast();
  const config = useUserConfig();
  const patch = usePatchUserConfig();

  const tab = searchParams.get("tab") === "backup" ? "backup" : "config";
  const { theme, setTheme } = useTheme();
  const session = useSession();
  const logout = useLogout();

  function setTab(next: string) {
    const params = new URLSearchParams(searchParams);
    if (next === "config") params.delete("tab");
    else params.set("tab", next);
    setSearchParams(params);
  }

  const fields = config.data?.fields ?? [];
  const sections: Array<string> = [];
  for (const field of fields) {
    if (!sections.includes(field.section)) sections.push(field.section);
  }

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

  return (
    <div className="space-y-6">
      <PageHeader title="Settings" caption="Account, configuration and data management." />

      <Tabs value={tab} onValueChange={setTab}>
        <TabsList>
          <TabsTrigger value="config">Configuration</TabsTrigger>
          <TabsTrigger value="backup">Backup</TabsTrigger>
        </TabsList>

        <TabsContent value="config" className="space-y-6 pt-2">
          <Card>
            <CardHeader>
              <CardTitle className="text-body font-semibold text-ink">Appearance</CardTitle>
              <CardDescription>
                The theme of the app. The choice is stored on this device.
              </CardDescription>
            </CardHeader>
            <CardContent>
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
            </CardContent>
          </Card>

          <Card>
            <CardHeader>
              <CardTitle className="text-body font-semibold text-ink">Account</CardTitle>
              <CardDescription>
                {session.isPending ? (
                  /* The name is not known yet: the page does not
                     write a placeholder of its own (ADR-046). */
                  <TextSkeleton lines={1} className="h-4 w-40" />
                ) : session.data?.username ? (
                  /* The sentence is only said when the name is
                     known: a sentence with a hole in it reads as a
                     broken sentence. */
                  `Signed in as ${session.data.username}.`
                ) : null}
              </CardDescription>
            </CardHeader>
            <CardContent>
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
            </CardContent>
          </Card>

          {config.isPending ? (
            <div className="space-y-3">
              <PanelSkeleton />
              <PanelSkeleton />
            </div>
          ) : config.isError ? (
            <Card>
              <CardContent className="pt-6">
                <p role="alert" className="text-body text-danger">
                  {config.error instanceof ApiError
                    ? config.error.message
                    : "The configuration could not be read."}
                </p>
              </CardContent>
            </Card>
          ) : (
            sections.map((section) => (
              <section key={section} className="space-y-3">
                <h3 className="text-lead font-semibold text-ink">
                  {sectionTitle(section)}
                </h3>
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-2">
                  {fields
                    .filter((field) => field.section === section)
                    .map((field) => (
                      <ConfigField key={field.path} field={field} />
                    ))}
                </div>
                {section === "onboarding" ? (
                  <Card>
                    <CardHeader>
                      <CardTitle className="text-body font-semibold text-ink">Run setup again</CardTitle>
                      <CardDescription>
                        The setup wizard asks its questions again. Your data stays as it is: your
                        profile, projects, tasks, journal entries and contacts are not touched.
                      </CardDescription>
                    </CardHeader>
                    <CardContent>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={runSetupAgain}
                        disabled={patch.isPending}
                      >
                        {patch.isPending ? "Starting..." : "Run setup again"}
                      </Button>
                    </CardContent>
                  </Card>
                ) : null}
              </section>
            ))
          )}
        </TabsContent>

        <TabsContent value="backup" className="pt-2">
          <BackupPanel />
        </TabsContent>
      </Tabs>
    </div>
  );
}

/** The human title of a configuration section. */
function sectionTitle(section: string): string {
  switch (section) {
    case "ntfy":
      return "Notifications";
    case "recurrence":
      return "Recurring tasks";
    case "game":
      return "Game";
    case "onboarding":
      return "Setup";
    case "focus":
      return "Focus";
    default:
      return section;
  }
}
