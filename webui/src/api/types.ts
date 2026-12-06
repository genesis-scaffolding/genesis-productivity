/**
 * The wire types, mirrored from the API's OpenAPI schemas.
 *
 * They are mirrored by hand: the API's schemas live in
 * `src/genesis/api/schemas.py` and the two files have to move
 * together. There is no build step that generates them.
 */

export interface HealthResponse {
  status: string;
}

/** The signed-in user. `GET /api/v1/auth/me`. */
export interface SessionUser {
  username: string;
}

/** The body of `POST /api/v1/auth/session/login`. */
export interface SessionLoginBody {
  username: string;
  password: string;
}

/** The layer a configuration value was resolved from (ADR-035). */
export type ConfigSource = "environment" | "yaml" | "default";

/** The type of a configuration field. */
export type ConfigFieldType = "string" | "integer" | "boolean";

/**
 * One field of the user's configuration.
 *
 * `value` is the effective value, `stored` the value in the
 * configuration file (null when the file does not set it), and
 * `source` the layer the effective value came from.
 */
export interface ConfigField {
  path: string;
  section: string;
  key: string;
  label: string;
  type: ConfigFieldType;
  value: unknown;
  stored: unknown;
  source: ConfigSource;
  env_var: string | null;
  clearable: boolean;
}

/** The user's configuration document. `GET /api/v1/user-config`. */
export interface UserConfigDocument {
  fields: ConfigField[];
}

/** A patch of the user's configuration. `PATCH /api/v1/user-config`. */
export type UserConfigPatch = Record<string, Record<string, unknown>>;

/** The task statuses. `src/genesis/entities/task.py`. */
export type TaskStatus = "needs-action" | "in-progress" | "completed" | "canceled";

/** The project statuses. `src/genesis/entities/project.py`. */
export type ProjectStatus = "needs-action" | "in-progress" | "completed" | "canceled";
