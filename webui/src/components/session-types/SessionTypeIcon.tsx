import {
  BookOpen,
  Brain,
  Camera,
  Code,
  Coffee,
  Dumbbell,
  Gamepad2,
  Globe,
  Heart,
  Leaf,
  Mic,
  Moon,
  Music,
  Palette,
  Pencil,
  Star,
  Target,
  Timer,
  Utensils,
  Zap,
} from "lucide-react";

import { DEFAULT_SESSION_TYPE_ICON, SESSION_TYPE_ICONS } from "@/lib/session-types";

/**
 * The icons of the session types, drawn by name.
 *
 * The icon is a name in the catalogue (`lib/session-types.ts`), and
 * this is the one map from name to picture: the focus page's start
 * menu, the settings tables and the type dialog all draw through it,
 * so the surfaces cannot drift on what an icon looks like (ADR-056).
 *
 * An icon the map does not know falls back to the default, the way
 * the parser falls back: a hand-edited file never breaks a surface.
 */
const ICONS: Record<string, React.ComponentType<{ className?: string }>> = {
  brain: Brain,
  coffee: Coffee,
  timer: Timer,
  dumbbell: Dumbbell,
  zap: Zap,
  moon: Moon,
  "book-open": BookOpen,
  mic: Mic,
  music: Music,
  pencil: Pencil,
  code: Code,
  heart: Heart,
  star: Star,
  target: Target,
  palette: Palette,
  globe: Globe,
  utensils: Utensils,
  gamepad: Gamepad2,
  leaf: Leaf,
  camera: Camera,
};

export interface SessionTypeIconProps {
  /** The name of the icon in the catalogue. */
  name: string;
  /** The size class of the picture. */
  className?: string;
}

/** One icon of the catalogue, drawn by name. */
export function SessionTypeIcon({ name, className = "size-4" }: SessionTypeIconProps) {
  const resolved = ICONS[name] ?? ICONS[DEFAULT_SESSION_TYPE_ICON] ?? Timer;
  const Icon = resolved;
  return <Icon aria-hidden="true" className={className} />;
}

/** The icon names the picker offers: the catalogue, in its order. */
export const PICKABLE_SESSION_TYPE_ICONS: ReadonlyArray<string> = SESSION_TYPE_ICONS;