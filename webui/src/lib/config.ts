/**
 * The configuration's pure helpers.
 *
 * The settings page renders itself from the configuration document,
 * so the wording of a layer lives here: one place, no drift between
 * the page and the tests.
 *
 * The layer is a local type on purpose: the leaf layer does not
 * import the API layer. The wire type is the same union, so the
 * values fit without a cast.
 */

/** The layer an effective value came from (ADR-035). */
export type ConfigLayer = "environment" | "yaml" | "default";

/** The type of a configuration field, mirrored from the API. */
export type ConfigFieldKind = "string" | "integer" | "boolean" | "background" | "music";

/** The human label of a layer. */
export function configSourceLabel(source: ConfigLayer): string {
  switch (source) {
    case "environment":
      return "environment";
    case "yaml":
      return "configs.yaml";
    case "default":
      return "built-in default";
  }
}

/**
 * The effective value of a field, rendered for a human.
 *
 * The boolean is rendered as "on" and "off", because "true" and
 * "false" are the API's words, not the page's.
 */
export function configValueLabel(value: unknown): string {
  if (value === null || value === undefined) return "not set";
  if (typeof value === "boolean") return value ? "on" : "off";
  if (typeof value === "number") return String(value);
  return String(value);
}

/** The stored value of a field, rendered for a human. */
export function configStoredLabel(stored: unknown): string {
  if (stored === null || stored === undefined) return "not set";
  return configValueLabel(stored);
}

/**
 * The effective value of a field, rendered for a human.
 *
 * A background field with no value has no image: the overlay paints
 * its gradient. A music field with no value has no track: the
 * overlay is silent. The API reports both as an empty value
 * (ADR-045, ADR-049), so the card says what the empty value means
 * instead of showing a blank.
 */
export function configEffectiveLabel(type: ConfigFieldKind, value: unknown): string {
  if (type === "background" && (value === null || value === undefined || value === "")) {
    return "the gradient";
  }
  if (type === "music" && (value === null || value === undefined || value === "")) {
    return "silent";
  }
  return configValueLabel(value);
}
