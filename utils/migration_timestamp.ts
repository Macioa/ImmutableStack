/**
 * The version an Ecto migration's file name starts with: the UTC time, to the second. Migrations
 * made together are told apart, and ordered, with secondsLater.
 *
 * @module utils/migration_timestamp
 * @example
 * ```ts
 * import { migration_timestamp } from "@/utils/migration_timestamp";
 * const filename = `${migration_timestamp()}_create_posts.exs`;
 * ```
 */
const migration_timestamp = ({ secondsLater = 0 } = {}) =>
  new Date(Date.now() + secondsLater * 1000).toISOString().replace(/\D/g, "").slice(0, 14);

export { migration_timestamp };
