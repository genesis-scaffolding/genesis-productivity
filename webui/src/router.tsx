import { createBrowserRouter } from "react-router-dom";

import { App } from "./App";
import { Dashboard } from "./routes/dashboard";
import { NotFound } from "./routes/notfound";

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
export const router = createBrowserRouter([
  {
    path: "/",
    element: <App />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);
