import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { describe, expect, it } from "vitest";

/**
 * The frontend import direction, as a test.
 *
 * It is the counterpart of tests/test_plugin_boundary.py on the Python
 * side. It walks webui/src, reads the import specifiers and fails when a
 * file imports from a layer above it.
 *
 * The hooks layer sits below the components and the routes: a hook
 * reads no provider and imports nothing but the leaf layer, so a page
 * or a component may use one.
 */

const SRC_ROOT = dirname(fileURLToPath(import.meta.url));

type Layer = "root" | "routes" | "components" | "components/ui" | "providers" | "api" | "hooks" | "lib";

const ALL_LAYERS: Array<Layer> = ["root", "routes", "components", "components/ui", "providers", "api", "hooks", "lib"];

/** What each layer may import. The root files are the composition layer. */
const ALLOWED: Record<Layer, Array<Layer>> = {
  root: ALL_LAYERS,
  routes: ["root", "routes", "components", "components/ui", "providers", "api", "hooks", "lib"],
  components: ["root", "components", "components/ui", "providers", "api", "hooks", "lib"],
  "components/ui": ["components/ui", "lib"],
  providers: ["providers", "components/ui", "lib"],
  api: ["api", "lib"],
  hooks: ["hooks", "lib"],
  lib: ["lib"],
};

const IMPORT_PATTERNS: Array<RegExp> = [
  /(?:^|\n)\s*import\s+(?:type\s+)?[^;]*?\bfrom\s*["']([^"']+)["']/g,
  /(?:^|\n)\s*import\s*["']([^"']+)["']/g,
  /(?:^|\n)\s*export\s+(?:type\s+)?[^;]*?\bfrom\s*["']([^"']+)["']/g,
  /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
];

function sourceFiles(directory: string): Array<string> {
  const found: Array<string> = [];
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      found.push(...sourceFiles(path));
      continue;
    }
    if (!entry.name.endsWith(".ts") && !entry.name.endsWith(".tsx")) continue;
    if (entry.name.endsWith(".d.ts")) continue;
    if (entry.name.includes(".test.")) continue;
    found.push(path);
  }
  return found;
}

function layerOf(path: string): Layer {
  const parts = relative(SRC_ROOT, path).split(sep);
  const first = parts[0];
  if (first === "components" && parts[1] === "ui") return "components/ui";
  if (first === "routes" || first === "components" || first === "providers" || first === "api" || first === "hooks" || first === "lib") {
    return first;
  }
  return "root";
}

function importSpecifiers(source: string): Array<string> {
  const specifiers: Array<string> = [];
  for (const pattern of IMPORT_PATTERNS) {
    for (const match of source.matchAll(pattern)) {
      const specifier = match[1];
      if (specifier) specifiers.push(specifier);
    }
  }
  return specifiers;
}

/** The layer a specifier points at, or null when it is an npm package. */
function targetLayer(specifier: string, file: string): Layer | null {
  let path: string;
  if (specifier.startsWith("@/")) {
    path = resolve(SRC_ROOT, specifier.slice(2));
  } else if (specifier.startsWith(".")) {
    path = resolve(dirname(file), specifier);
  } else {
    return null;
  }
  if (relative(SRC_ROOT, path).startsWith("..")) return null;
  return layerOf(path);
}

describe("the frontend import direction", () => {
  it("finds the source files", () => {
    expect(sourceFiles(SRC_ROOT).length).toBeGreaterThan(0);
  });

  it("has no import from a layer above", () => {
    const violations: Array<string> = [];

    for (const file of sourceFiles(SRC_ROOT)) {
      const layer = layerOf(file);
      const source = readFileSync(file, "utf8");
      for (const specifier of importSpecifiers(source)) {
        const target = targetLayer(specifier, file);
        if (target === null) continue;
        if (ALLOWED[layer].includes(target)) continue;
        violations.push(
          `${relative(SRC_ROOT, file)} (${layer}) imports ${specifier} (${target}), which is above it`,
        );
      }
    }

    expect(violations).toEqual([]);
  });
});
