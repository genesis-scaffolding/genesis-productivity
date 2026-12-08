import { useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";

import { ApiError } from "@/api/client";
import { useLogin } from "@/api/mutations";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { safeInternalPath } from "@/lib/navigation";

/**
 * The sign-in page.
 *
 * The password is posted once and the response sets the session
 * cookie. The cookie is HttpOnly: the JavaScript never reads it and
 * never stores it, so signing out is a route call and nothing else.
 *
 * The `next` parameter carries the page the user was heading for, so
 * the guard's redirect lands back where the user was.
 *
 * The page is outside the shell, so it brings its own scroll
 * container: the document is locked (see `styles/index.css`), and the
 * page scrolls inside its own box.
 */
export function Login() {
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [searchParams] = useSearchParams();
  const navigate = useNavigate();
  const login = useLogin();

  const next = safeInternalPath(searchParams.get("next"), "/");
  const error = login.error instanceof ApiError ? login.error.message : null;

  async function handleSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    try {
      await login.mutateAsync({ username, password });
      navigate(next, { replace: true });
    } catch {
      // The error is rendered from the mutation's state.
    }
  }

  return (
    <div className="flex h-dvh items-center justify-center overflow-y-auto bg-canvas px-4">
      <Card className="my-auto w-full max-w-sm">
        <CardHeader>
          <CardTitle>Genesis Productivity</CardTitle>
          <CardDescription>Sign in to continue.</CardDescription>
        </CardHeader>
        <CardContent>
          <form className="space-y-4" onSubmit={handleSubmit}>
            <div className="space-y-2">
              <Label htmlFor="username">Username</Label>
              <Input
                id="username"
                name="username"
                autoComplete="username"
                autoFocus
                required
                value={username}
                onChange={(event) => setUsername(event.target.value)}
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="password">Password</Label>
              <Input
                id="password"
                name="password"
                type="password"
                autoComplete="current-password"
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
              />
            </div>
            {error ? (
              <p role="alert" className="text-body text-danger">
                {error}
              </p>
            ) : null}
            <Button type="submit" className="w-full" disabled={login.isPending}>
              {login.isPending ? "Signing in..." : "Sign in"}
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
