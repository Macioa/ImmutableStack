/**
 * Finds the scopes of a router.ex that routes are added to.
 *
 * @module injectors/shared/router_scopes
 * @example
 * ```ts
 * import { API_SCOPE } from "@/injectors/shared/router_scopes";
 * const injection = [InjectType.AFTER, API_SCOPE, routes];
 * ```
 */

/** The /api scope in the code, not the moduledoc's example, with or without the formatter's parens */
const API_SCOPE = /^  scope "\/api", [\w.]+ do\n\s*pipe_through[\s(]{1,3}:api\)?(?=\s*\n)/m;

export { API_SCOPE };
