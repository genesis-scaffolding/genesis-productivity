import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "../components/ui/card";
import { onboardingStepCopy } from "../lib/onboarding-copy";

/**
 * The setup page: the onboarding wizard's home.
 *
 * The wizard itself lands in a later phase (ADR-037 phase 8). What
 * lands now is the route the router guard redirects to, and the
 * shared copy the wizard will use: the words live in one JSON file,
 * `src/genesis/onboarding/copy.json`, that the Python side reads too.
 */
export function Setup() {
  const copy = onboardingStepCopy("purpose");

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas px-4">
      <Card className="w-full max-w-2xl">
        <CardHeader>
          <CardTitle>{copy.title || "Setup"}</CardTitle>
          <CardDescription>
            The onboarding wizard lands in a later phase of the SPA port. The copy it will use is
            already shared with the Python side.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="space-y-3 text-sm text-ink-muted">
            {copy.body ? <p className="whitespace-pre-line">{copy.body}</p> : null}
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
