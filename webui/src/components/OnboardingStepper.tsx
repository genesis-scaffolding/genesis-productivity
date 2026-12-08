import { Check } from "lucide-react";

import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

export interface OnboardingStep {
  /** The step's id: the key in the shared copy file. */
  id: string;
  /** The step's name, as the stepper shows it. */
  label: string;
}

export interface OnboardingStepperProps {
  /** The steps, in the order the wizard walks them. */
  steps: Array<OnboardingStep>;
  /** The index of the step the wizard is on. */
  current: number;
}

/**
 * The wizard's progress.
 *
 * The stepper is the wizard's map: the steps, the one the wizard is
 * on, and how far along it is. It reads nothing and owns nothing: the
 * step itself lives in the URL, so the stepper is a rendering of the
 * URL and of the copy file.
 */
export function OnboardingStepper({ steps, current }: OnboardingStepperProps) {
  const index = Math.min(Math.max(current, 0), Math.max(steps.length - 1, 0));
  const percent = steps.length === 0 ? 0 : Math.round(((index + 1) / steps.length) * 100);

  return (
    <div className="space-y-3">
      <div className="space-y-1">
        <Progress value={percent} aria-label={`Step ${index + 1} of ${steps.length}`} />
        <p className="text-label text-ink-muted">
          Step {index + 1} of {steps.length}
        </p>
      </div>
      <ol className="flex flex-wrap gap-x-4 gap-y-1 text-label">
        {steps.map((step, position) => {
          const done = position < index;
          const currentStep = position === index;
          return (
            <li
              key={step.id}
              className={cn(
                "flex items-center gap-1",
                currentStep ? "font-semibold text-ink" : "text-ink-muted",
              )}
            >
              {done ? <Check aria-hidden="true" className="size-3" /> : null}
              <span>{step.label}</span>
            </li>
          );
        })}
      </ol>
    </div>
  );
}
