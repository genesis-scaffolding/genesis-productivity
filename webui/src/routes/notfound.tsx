import { Link } from "react-router-dom";

import { EmptyState } from "../components/EmptyState";
import { Button } from "../components/ui/button";

export function NotFound() {
  return (
    <EmptyState
      title="Page not found"
      description="That route does not exist. Check the address, or go back to the dashboard."
      action={
        <Button asChild className="h-11 sm:h-9">
          <Link to="/">Back to the dashboard</Link>
        </Button>
      }
    />
  );
}
