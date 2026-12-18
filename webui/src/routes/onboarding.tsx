import { useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Check } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";

import { ApiError } from "@/api/client";
import type { UserConfigPatch } from "@/api/types";
import { usePatchUserConfig, useWriteProfile } from "@/api/mutations";
import {
  useContactList,
  useJournalList,
  useProfile,
  useProjectList,
  useTaskList,
  useUserConfig,
} from "@/api/queries";
import { ContactFormDialog } from "@/components/ContactFormDialog";
import { JournalEditor } from "@/components/JournalEditor";
import { TextSkeleton } from "@/components/LoadingStates";
import { Markdown } from "@/components/Markdown";
import { MarkdownEditor } from "@/components/MarkdownEditor";
import { OnboardingStepper } from "@/components/OnboardingStepper";
import { ProjectFormDialog } from "@/components/ProjectFormDialog";
import { TaskFormDialog } from "@/components/tasks/TaskFormDialog";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { todayIsoDate } from "@/lib/format";
import { ONBOARDING_COPY, onboardingStepCopy } from "@/lib/onboarding-copy";
import { useToast } from "@/providers/toast-provider";

/**
 * The steps of the wizard, in the order it walks them.
 *
 * The ids are the keys of the shared copy file
 * (`src/genesis/onboarding/copy.json`), so the copy and the step
 * cannot drift.
 */
const STEPS: Array<{ id: string; label: string }> = [
  { id: "purpose", label: "Welcome" },
  { id: "profile", label: "Profile" },
  { id: "projects", label: "Projects" },
  { id: "tasks", label: "Tasks" },
  { id: "journals", label: "Journal" },
  { id: "contacts", label: "Contacts" },
];

const FIRST_STEP: { id: string; label: string } = { id: "purpose", label: "Welcome" };

/**
 * The onboarding wizard.
 *
 * The wizard lives at `/setup`: it is the route the guard redirects
 * to when the onboarding decision is not made, and the route the
 * settings page's "Run setup again" hands the session back to.
 *
 * The step is URL state (`?step=profile`), so a reload or a shared
 * link resumes where the user was.
 *
 * Each step creates real objects through the real API, the same way
 * the Streamlit wizard does: a profile, projects, tasks, journal
 * entries, contacts. When the wizard reaches its end, it writes the
 * decision into the configuration:
 *
 *     PATCH /api/v1/user-config   {"onboarding": {"completed": true}}
 *
 * and the skip control writes the same decision with `skipped: true`.
 *
 * The wizard is outside the shell, so it brings its own scroll
 * container: the document is locked (see `styles/index.css`), and the
 * wizard scrolls inside its own box. The box is the visible area
 * (`h-dvh`), not the large viewport (`min-h-screen`), so the wizard
 * is never taller than the screen.
 */
export function Onboarding() {
  const [searchParams, setSearchParams] = useSearchParams();
  const toast = useToast();
  const config = useUserConfig();
  const patch = usePatchUserConfig();
  const write = useWriteProfile();
  const profile = useProfile("profile");

  const requested = searchParams.get("step") ?? FIRST_STEP.id;
  const found = STEPS.findIndex((step) => step.id === requested);
  const index = found < 0 ? 0 : found;
  const step = STEPS[index] ?? FIRST_STEP;
  const copy = onboardingStepCopy(step.id);

  const decided = config.data?.fields.find((field) => field.path === "onboarding.completed")?.value === true;
  const skipped = config.data?.fields.find((field) => field.path === "onboarding.skipped")?.value === true;
  const startedAt = config.data?.fields.find((field) => field.path === "onboarding.started_at")?.value;

  // The profile draft lives here, in the wizard, so the wizard can
  // save it when the user leaves the profile step.
  const [profileDraft, setProfileDraft] = useState<string | null>(null);

  // The wizard stamps the start once, when it opens on an account
  // that has no decision yet. The stamp is a patch, like every other
  // write of the wizard.
  const stamped = useRef(false);
  useEffect(() => {
    if (stamped.current || !config.data) return;
    stamped.current = true;
    if (decided === true || startedAt) return;
    void patch
      .mutateAsync({ onboarding: { started_at: new Date().toISOString() } })
      .catch(() => undefined);
  }, [config.data, decided, startedAt, patch]);

  async function saveProfileDraft() {
    if (profileDraft === null) return;
    const stored = profile.data?.content ?? "";
    if (profileDraft.trim() === stored.trim()) return;
    try {
      await write.mutateAsync({
        target: "profile",
        content: profileDraft,
        note: "onboarding wizard",
      });
    } catch (error) {
      toast.push(
        error instanceof ApiError ? error.message : "The profile could not be saved.",
        "danger",
      );
    }
  }

  async function goToStep(next: number) {
    if (step.id === "profile") await saveProfileDraft();
    const params = new URLSearchParams(searchParams);
    const target = STEPS[Math.min(Math.max(next, 0), STEPS.length - 1)];
    if (!target) return;
    if (target.id === FIRST_STEP.id) params.delete("step");
    else params.set("step", target.id);
    setSearchParams(params);
  }

  async function finish(withSkip: boolean) {
    if (step.id === "profile") await saveProfileDraft();
    const onboarding: Record<string, unknown> = {
      completed: true,
      completed_at: new Date().toISOString(),
    };
    if (withSkip) onboarding.skipped = true;
    const body: UserConfigPatch = { onboarding };
    try {
      await patch.mutateAsync(body);
    } catch (error) {
      toast.push(
        error instanceof ApiError ? error.message : "The decision could not be written.",
        "danger",
      );
    }
  }

  if (decided) {
    return <Terminal skipped={skipped} />;
  }

  return (
    <div className="flex h-dvh items-start justify-center overflow-y-auto bg-canvas px-4 py-10">
      <Card className="w-full max-w-3xl">
        <CardHeader>
          <CardTitle>Setup</CardTitle>
          <CardDescription>
            {copy.title || "Setup"} — step {index + 1} of {STEPS.length}.
          </CardDescription>
        </CardHeader>
        <CardContent className="space-y-6">
          <OnboardingStepper steps={STEPS} current={index} />

          <div className="space-y-2">
            <h2 className="text-lead font-semibold text-ink">{copy.title}</h2>
            <div className="text-body text-ink-muted">
              <Markdown content={copy.body} />
            </div>
          </div>

          <StepBody
            stepId={step.id}
            profileDraft={profileDraft}
            onProfileDraft={setProfileDraft}
          />

          <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
            <Button
              type="button"
              variant="outline"
              onClick={() => void goToStep(index - 1)}
              disabled={index === 0}
            >
              <ArrowLeft aria-hidden="true" className="size-4" />
              Back
            </Button>
            {index === STEPS.length - 1 ? (
              <Button type="button" onClick={() => void finish(false)} disabled={patch.isPending}>
                <Check aria-hidden="true" className="size-4" />
                Finish
              </Button>
            ) : (
              <Button type="button" onClick={() => void goToStep(index + 1)}>
                Next
                <ArrowRight aria-hidden="true" className="size-4" />
              </Button>
            )}
            <Button
              type="button"
              variant="ghost"
              className="ml-auto"
              onClick={() => void finish(true)}
              disabled={patch.isPending}
            >
              Skip setup
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * The screen the wizard shows once the decision is made.
 */
function Terminal({ skipped }: { skipped: boolean }) {
  return (
    <div className="flex h-dvh items-center justify-center overflow-y-auto bg-canvas px-4">
      <Card className="my-auto w-full max-w-2xl">
        <CardHeader>
          <CardTitle>Setup</CardTitle>
          <CardDescription>{skipped ? "Setup skipped." : "Setup complete."}</CardDescription>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-body text-ink-muted">
            {skipped
              ? "You skipped the setup. Everything still works, and you can run the wizard again from the Settings page."
              : "Your account is ready. You can run the setup wizard again from the Settings page."}
          </p>
          <Button asChild size="sm">
            <Link to="/">Go to the Dashboard</Link>
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}

/**
 * The body of one step: the part that creates real objects.
 */
function StepBody({
  stepId,
  profileDraft,
  onProfileDraft,
}: {
  stepId: string;
  profileDraft: string | null;
  onProfileDraft: (value: string) => void;
}) {
  switch (stepId) {
    case "profile":
      return <ProfileStep draft={profileDraft} onDraft={onProfileDraft} />;
    case "projects":
      return <ProjectsStep />;
    case "tasks":
      return <TasksStep />;
    case "journals":
      return <JournalsStep />;
    case "contacts":
      return <ContactsStep />;
    default:
      return null;
  }
}

/** The profile step: a guided write into the profile document. */
function ProfileStep({
  draft,
  onDraft,
}: {
  draft: string | null;
  onDraft: (value: string) => void;
}) {
  const toast = useToast();
  const profile = useProfile("profile");
  const write = useWriteProfile();

  const stored = profile.data?.content ?? "";

  async function save() {
    if (draft === null) return;
    try {
      await write.mutateAsync({ target: "profile", content: draft, note: "onboarding wizard" });
      toast.push("Saved", "success");
    } catch (error) {
      toast.push(
        error instanceof ApiError ? error.message : "The profile could not be saved.",
        "danger",
      );
    }
  }

  return (
    <div className="space-y-3">
      <MarkdownEditor
        key="onboarding-profile"
        initialValue={stored}
        onChange={onDraft}
        placeholder={ONBOARDING_COPY.profile_prompts}
        label="Your profile"
        rows={10}
      />
      <div className="flex items-center gap-2">
        <Button type="button" size="sm" onClick={save} disabled={write.isPending}>
          {write.isPending ? "Saving..." : "Save"}
        </Button>
        {profile.isPending ? (
          <TextSkeleton lines={1} />
        ) : !stored ? (
          <p className="text-label text-ink-muted">
            Your profile is still empty. Your agent will have no context about you.
          </p>
        ) : null}
      </div>
    </div>
  );
}

/** The projects step: the projects, and the create dialog. */
function ProjectsStep() {
  const [open, setOpen] = useState(false);
  const projects = useProjectList({ limit: 50, offset: 0, sort: [] });
  const items = projects.data?.items ?? [];

  return (
    <div className="space-y-3">
      <Button type="button" size="sm" onClick={() => setOpen(true)}>
        New project
      </Button>
      <ProjectFormDialog open={open} onOpenChange={setOpen} />
      {projects.isPending ? (
        <TextSkeleton lines={2} />
      ) : items.length === 0 ? (
        <p className="text-body text-ink-muted">No projects yet.</p>
      ) : (
        <ul className="space-y-1 text-body text-ink">
          {items.map((project) => (
            <li key={project.uid}>{project.name}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The tasks step: the tasks, and the create dialog. */
function TasksStep() {
  const [open, setOpen] = useState(false);
  const tasks = useTaskList({ limit: 50, offset: 0, sort: [] });
  const items = tasks.data?.items ?? [];

  return (
    <div className="space-y-3">
      <Button type="button" size="sm" onClick={() => setOpen(true)}>
        Add task
      </Button>
      <TaskFormDialog open={open} onOpenChange={setOpen} />
      {tasks.isPending ? (
        <TextSkeleton lines={2} />
      ) : items.length === 0 ? (
        <p className="text-body text-ink-muted">No tasks yet.</p>
      ) : (
        <ul className="space-y-1 text-body text-ink">
          {items.map((task) => (
            <li key={task.uid}>{task.title}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The journal step: the entries, and the editor. */
function JournalsStep() {
  const [writing, setWriting] = useState(false);
  const journals = useJournalList({ limit: 50, offset: 0, sort: [] });
  const items = journals.data?.items ?? [];

  return (
    <div className="space-y-3">
      <Button type="button" size="sm" onClick={() => setWriting((open) => !open)}>
        {writing ? "Close the editor" : "New entry"}
      </Button>
      {writing ? (
        <JournalEditor
          key="onboarding-journal"
          defaultType="daily"
          defaultDate={todayIsoDate()}
          onSaved={() => setWriting(false)}
          onCancel={() => setWriting(false)}
        />
      ) : null}
      {journals.isPending ? (
        <TextSkeleton lines={2} />
      ) : items.length === 0 ? (
        <p className="text-body text-ink-muted">No journal entries yet.</p>
      ) : (
        <ul className="space-y-1 text-body text-ink">
          {items.map((entry) => (
            <li key={entry.uid}>
              {entry.title ?? entry.type} — {entry.date}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** The contacts step: the contacts, and the create dialog. */
function ContactsStep() {
  const [open, setOpen] = useState(false);
  const contacts = useContactList({ limit: 50, offset: 0, sort: [] });
  const items = contacts.data?.items ?? [];

  return (
    <div className="space-y-3">
      <Button type="button" size="sm" onClick={() => setOpen(true)}>
        New contact
      </Button>
      <ContactFormDialog open={open} onOpenChange={setOpen} />
      {contacts.isPending ? (
        <TextSkeleton lines={2} />
      ) : items.length === 0 ? (
        <p className="text-body text-ink-muted">No contacts yet.</p>
      ) : (
        <ul className="space-y-1 text-body text-ink">
          {items.map((contact) => (
            <li key={contact.uid}>{contact.name}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
