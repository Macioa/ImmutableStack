/**
 * Whether the project has its auth API app (<app>_auth), the app add_auth creates.
 *
 * @module utils/auth_app
 * @example
 * ```ts
 * import { has_auth_app } from "@/utils/auth_app";
 * if (!has_auth_app(appData)) throw new Error("run add_auth first");
 * ```
 */
import { existsSync } from "fs";

const has_auth_app = ({ AuthAppDir }: { AuthAppDir: string }) => existsSync(AuthAppDir);

export { has_auth_app };
