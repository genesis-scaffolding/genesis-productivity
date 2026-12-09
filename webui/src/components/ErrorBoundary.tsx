import { Component, type ErrorInfo, type ReactNode } from "react";
import { AlertTriangle } from "lucide-react";

import { Button } from "./ui/button";

interface ErrorBoundaryProps {
  children: ReactNode;
  fallback?: (message: string, reset: () => void) => ReactNode;
}

interface ErrorBoundaryState {
  message: string | null;
}

/** Keeps one broken route from blanking the whole app. */
export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { message: null };

  static getDerivedStateFromError(error: unknown): ErrorBoundaryState {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  override componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error("Route failed", error, info.componentStack);
  }

  private reset = () => {
    this.setState({ message: null });
  };

  override render(): ReactNode {
    const { message } = this.state;
    if (!message) return this.props.children;
    if (this.props.fallback) return this.props.fallback(message, this.reset);
    return (
      <div role="alert" className="flex flex-col items-start gap-3 rounded-[var(--radius)] border border-danger/40 bg-panel p-6">
        <div className="flex items-center gap-2 text-danger">
          <AlertTriangle aria-hidden="true" className="size-5" />
          <h2 className="text-body font-semibold">This page failed to render</h2>
        </div>
        <p className="text-body text-ink-muted">{message}</p>
        <Button variant="secondary" size="sm" className="h-11 sm:h-9" onClick={this.reset}>
          Try again
        </Button>
      </div>
    );
  }
}
