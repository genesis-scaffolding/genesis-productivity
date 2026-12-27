import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: ["node_modules/**", "webui/dist/**", "dist/**", ".venv/**", "**/__pycache__/**"],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    files: ["webui/src/**/*.{ts,tsx}"],
    languageOptions: {
      globals: globals.browser,
    },
    plugins: {
      "react-hooks": reactHooks,
    },
    rules: {
      ...reactHooks.configs.flat.recommended.rules,
    },
  },
  {
    // The screenshot harness drives the app in a real browser: it is
    // a Node script, not part of the bundle. The browser globals are
    // for the code that runs inside the page.
    files: ["tools/**/*.mjs"],
    languageOptions: {
      globals: { ...globals.node, ...globals.browser },
    },
  },
  {
    // The service worker runs in the worker global scope, not the
    // page's: `self` is its global. It is plain JavaScript, not part
    // of the bundle, and it is not linted as a module.
    files: ["webui/public/sw.js"],
    languageOptions: {
      globals: globals.serviceworker,
      sourceType: "script",
    },
  },
);
