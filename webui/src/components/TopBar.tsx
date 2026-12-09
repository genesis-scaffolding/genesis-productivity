import { LogOut, Monitor, Moon, Sun } from "lucide-react";
import { useNavigate } from "react-router-dom";

import { useLogout } from "@/api/mutations";
import { useHealth, useSession } from "@/api/queries";
import { cn } from "@/lib/utils";
import { useTheme, type Theme } from "@/providers/theme-provider";
import { FocusClock } from "./FocusClock";
import { StatusBadge } from "./StatusBadge";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { ToggleGroup, ToggleGroupItem } from "./ui/toggle-group";

const THEMES: Array<{ value: Theme; label: string; Icon: typeof Sun }> = [
  { value: "light", label: "Light", Icon: Sun },
  { value: "dark", label: "Dark", Icon: Moon },
  { value: "system", label: "System", Icon: Monitor },
];

export function TopBar() {
  const { theme, setTheme } = useTheme();
  const health = useHealth();
  const session = useSession();
  const logout = useLogout();
  const navigate = useNavigate();

  const tone = health.isError ? "danger" : health.isPending ? "neutral" : "success";
  const label = health.isError ? "API unreachable" : health.isPending ? "Checking API" : health.data?.status ?? "unknown";
  const CurrentIcon = THEMES.find((option) => option.value === theme)?.Icon ?? Monitor;

  return (
    /* The phone has no top bar, and neither has the tablet below
       the sidebar. The bottom bar carries the navigation and the
       capture button, the page's own title is the heading, and the
       menu carries the rest: the account, the theme, the focus
       session. The top bar arrives with the sidebar, which is where
       the app's name, the health badge and the clock belong. */
    <header className="hidden h-14 shrink-0 items-center gap-2 border-b border-line bg-panel px-4 sm:gap-3 lg:flex">
      {/* The phone's navigation is the bottom bar, so the drawer
          trigger is gone. The app's name is not a title either: the
          page's own title is right below, and a name truncated to
          "Genes..." is worse than no name. */}
      <h1 className="hidden truncate text-body font-semibold text-ink sm:block">Genesis Productivity</h1>

      {/* The API's health is the operator's business. It is on the
          desktop, where there is room for it, and not on the phone. */}
      <StatusBadge tone={tone} className="hidden gap-1.5 sm:inline-flex">
        <span
          aria-hidden="true"
          className={cn(
            "size-1.5 rounded-full",
            health.isError ? "bg-danger" : health.isPending ? "bg-ink-muted" : "bg-success",
          )}
        />
        {label}
      </StatusBadge>

      {/* The live focus clock. On the phone it is on the left, alone:
          the bar has the clock and the account, and the clock is the
          thing a person glances at. On the desktop it is with the
          other controls on the right. */}
      <div className="order-first flex items-center gap-1 sm:order-none sm:ml-auto">
        <FocusClock />
      </div>

      <div className="ml-auto flex items-center gap-1 sm:ml-0">
        <div className="hidden sm:block">
          <ToggleGroup
            type="single"
            variant="outline"
            size="sm"
            value={theme}
            onValueChange={(value) => {
              if (value) setTheme(value as Theme);
            }}
          >
            {THEMES.map(({ value, label: themeLabel, Icon }) => (
              <ToggleGroupItem key={value} value={value} aria-label={`${themeLabel} theme`}>
                <Icon aria-hidden="true" className="size-4" />
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>

        <div className="sm:hidden">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="ghost" size="icon" aria-label="Theme">
                <CurrentIcon aria-hidden="true" className="size-4" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              <DropdownMenuRadioGroup
                value={theme}
                onValueChange={(value) => setTheme(value as Theme)}
              >
                {THEMES.map(({ value, label: themeLabel, Icon }) => (
                  <DropdownMenuRadioItem key={value} value={value}>
                    <Icon aria-hidden="true" />
                    {themeLabel}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>

        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" size="sm" aria-label="Account">
              {session.data?.username ?? "Account"}
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>{session.data?.username ?? "Not signed in"}</DropdownMenuLabel>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onSelect={() => {
                logout.mutate(undefined, {
                  onSuccess: () => navigate("/login", { replace: true }),
                });
              }}
            >
              <LogOut aria-hidden="true" className="size-4" />
              Sign out
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
    </header>
  );
}
