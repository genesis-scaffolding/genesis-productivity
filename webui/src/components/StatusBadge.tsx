import type { ComponentProps } from "react";

import { cn } from "@/lib/utils";
import { Badge } from "./ui/badge";

export type StatusTone = "neutral" | "brand" | "success" | "danger";

const TONES: Record<StatusTone, string> = {
  neutral: "bg-muted text-muted-foreground",
  brand: "bg-primary/10 text-primary",
  success: "bg-success/15 text-success",
  danger: "bg-destructive/15 text-destructive",
};

export type StatusBadgeProps = ComponentProps<typeof Badge> & {
  tone?: StatusTone;
};

/** A badge that carries a status tone. The shadcn badge is the base. */
export function StatusBadge({ tone = "neutral", className, ...props }: StatusBadgeProps) {
  return <Badge variant="secondary" className={cn(TONES[tone], className)} {...props} />;
}
