/**
 * Writes all the shared Phoenix utility modules (chunk, dynamic query, map, paginate, broadcast, error bodies, auth declarations) in one call.
 *
 * @module generators/init_phoenix/phx_utils/index
 * @example
 * ```ts
 * import { gen_phx_utils } from "@/generators/init_phoenix/phx_utils/index";
 * gen_phx_utils(appData);
 * ```
 */
import { AppData } from "../../../readers/get_app_data";
import { gen_broadcast_util } from "./gen_broadcast_util";
import { gen_chunk_util } from "./gen_chunk_util";
import { gen_declare_auth_util } from "./gen_declare_auth_util";
import { gen_dynamic_query_util } from "./gen_dynamic_query_util";
import { gen_error_body_util } from "./gen_error_body_util";
import { gen_map_util } from "./gen_map_util";
import { gen_paginate_util } from "./gen_paginate_util";

const gen_phx_utils = async (appdata: AppData) =>
  Promise.all([
    gen_chunk_util(appdata),
    gen_dynamic_query_util(appdata),
    gen_paginate_util(appdata),
    gen_map_util(appdata),
    gen_broadcast_util(appdata),
    gen_error_body_util(appdata),
    gen_declare_auth_util(appdata),
  ]);

export { gen_phx_utils };
