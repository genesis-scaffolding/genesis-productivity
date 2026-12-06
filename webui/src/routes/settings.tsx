import { useNavigate, useSearchParams } from "react-router-dom";

import { ApiError } from "@/api/client";
import { usePatchUserConfig } from "@/api/mutations";
import { useUserConfig } from "@/api/queries";
import { BackupPanel } from "@/components/BackupPanel";
import { ConfigField } from "@/components/ConfigField";
import { PageHeader } from "@/components/PageHeader";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useToast } from "@/providers/toast-provider";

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
          {config.isPending ? (
            <div className="space-y-3">
              <Skeleton className="h-32 w-full" />
              <Skeleton className="h-32 w-full" />
            </div>
          ) : config.isError ? (
            <Card>
              <CardContent className="pt-6">
                <p role="alert" className="text-sm text-danger">
                  {config.error instanceof ApiError
                    ? config.error.message
                    : "The configuration could not be read."}
                </p>
              </CardContent>
            </Card>
          ) : (
            sections.map((section) => (
              <section key={section} className="space-y-3">
                <h3 className="text-sm font-semibold tracking-wide text-ink uppercase">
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
                      <CardTitle className="text-sm font-semibold text-ink">Run setup again</CardTitle>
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
    default:
      return section;
  }
}
