/**
 * The limits the server enforces on admin changes and the UI shows, so both are written from one value.
 *
 * @module generators/add_auth/admin_log_limits
 * @example
 * ```ts
 * import { MAX_REASON } from "./admin_log_limits";
 * const field = `const MAX_REASON = ${MAX_REASON};`;
 * ```
 */

/** Characters in the reason of a change */
const MAX_REASON = 500;

/** Characters in the message of an appeal */
const MAX_MESSAGE = 2000;

/** Rows on one page of a list */
const PAGE_SIZE = 10;

export { MAX_REASON, MAX_MESSAGE, PAGE_SIZE };
