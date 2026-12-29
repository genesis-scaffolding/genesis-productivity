import { redirect, type LoaderFunctionArgs } from "react-router-dom";
import { createBrowserRouter } from "react-router-dom";

import { App } from "./App";
import { ApiError, apiFetch } from "./api/client";
import { queryKeys } from "./api/keys";
import type { SessionUser, UserConfigDocument } from "./api/types";
import { queryClient } from "./query-client";
import { safeInternalPath } from "@/lib/navigation";
import { Calendar } from "./routes/calendar";
import { Character } from "./routes/character";
import { ContactDetail } from "./routes/contact-detail";
import { Contacts } from "./routes/contacts";
import { Dashboard } from "./routes/dashboard";
import { Focus } from "./routes/focus";
import { Journal } from "./routes/journal";
import { JournalEntry } from "./routes/journal-entry";
import { LifeStory } from "./routes/life-story";
import { Login } from "./routes/login";
import { NotFound } from "./routes/notfound";
import { Onboarding } from "./routes/onboarding";
import { Profile } from "./routes/profile";
import { ProjectDetail } from "./routes/project-detail";
import { Projects } from "./routes/projects";
import { Series } from "./routes/series";
import { Settings } from "./routes/settings";
import { Statistics } from "./routes/statistics";
import { TaskDetail } from "./routes/task-detail";
import { TaskEdit } from "./routes/task-edit";
import { TaskNew } from "./routes/task-new";
import { Tasks } from "./routes/tasks";

/**
 * The route table.
 *
 * One explicit table, so adding a page is one import and one entry. The
 * shell is the layout route, the pages are its children.
 *
 * The SPA owns every path the API does not. The API owns `/api/v1/*` and
 * `/health` (ADR-037 section 3a), so no route here may start with one of
 * those. `webui/src/api-paths.test.ts` is the test.
 */

/**
 * The route guard.
 *
 * It asks two questions:
 *
 * 1. is there a session? (`GET /api/v1/auth/me`). No session means a
 *    redirect to `/login`, with a `next` parameter that returns the
 *    user to where they were.
 * 2. has the onboarding decision been made? (`GET /api/v1/user-config`).
 *    A decision that is not made means a redirect to `/setup`.
 *
 * The session and the decision are server state, so they are read from
 * the API. There is no session provider and no onboarding provider:
 * a context would duplicate the query cache and add a second staleness
 * rule.
 */
export async function guardLoader({ request }: LoaderFunctionArgs) {
  // The two questions are asked in parallel: the config is only
  // needed when a session exists, but running it concurrently costs
  // nothing extra, and a 401 from either redirects to the login.
  const [sessionResult, configResult] = await Promise.allSettled([
    apiFetch<SessionUser>("/auth/me"),
    apiFetch<UserConfigDocument>("/user-config"),
  ]);

  if (sessionResult.status === "rejected") {
    const error = sessionResult.reason;
    if (error instanceof ApiError && error.status === 401) {
      const url = new URL(request.url);
      // The path the user was heading for, if it is a path of this
      // origin: a protocol-relative path is not one, and the login
      // page must not be sent to another site.
      const next = safeInternalPath(`${url.pathname}${url.search}`, "/");
      throw redirect(`/login?next=${encodeURIComponent(next)}`);
    }
    throw error;
  }

  if (configResult.status === "rejected") {
    const error = configResult.reason;
    if (error instanceof ApiError && error.status === 401) {
      throw redirect("/login");
    }
    throw error;
  }

  const session = sessionResult.value;
  const config = configResult.value;

  // Seed the cache with the answers, so the hooks that read the
  // same two resources do not fetch them a second time on first
  // mount: the loader's answers are the hooks' answers.
  queryClient.setQueryData(queryKeys.session.current, session);
  queryClient.setQueryData(queryKeys.config.all, config);

  const decision = config.fields.find((field) => field.path === "onboarding.completed");
  if (decision && decision.value !== true) {
    throw redirect("/setup");
  }

  return { username: session.username };
}

export const router = createBrowserRouter([
  { path: "/login", element: <Login /> },
  { path: "/setup", element: <Onboarding /> },
  {
    path: "/",
    element: <App />,
    loader: guardLoader,
    // The guard answers do not change on a navigation inside the
    // layout: the session and the onboarding decision change only
    // through login, logout and a config patch, which invalidate
    // their keys themselves. Entering the layout branch runs the
    // loader (a new route instance), so the guard still runs on
    // every fresh entry; only revalidations are skipped.
    shouldRevalidate: () => false,
    children: [
      { index: true, element: <Dashboard /> },
      { path: "focus", element: <Focus /> },
      { path: "projects", element: <Projects /> },
      { path: "projects/:uid", element: <ProjectDetail /> },
      { path: "tasks", element: <Tasks /> },
      { path: "tasks/new", element: <TaskNew /> },
      { path: "tasks/:uid", element: <TaskDetail /> },
      { path: "tasks/:uid/edit", element: <TaskEdit /> },
      { path: "calendar", element: <Calendar /> },
      { path: "series", element: <Series /> },
      { path: "journal", element: <Journal /> },
      { path: "journal/:uid", element: <JournalEntry /> },
      { path: "contacts", element: <Contacts /> },
      { path: "contacts/:uid", element: <ContactDetail /> },
      { path: "statistics", element: <Statistics /> },
      { path: "settings", element: <Settings /> },
      { path: "profile", element: <Profile /> },
      { path: "life-story", element: <LifeStory /> },
      { path: "character", element: <Character /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);
