/**
 * The shared lib/typescript folders a UI or a mobile app imports by alias (@utils/*, @state/*, @theme/*), and that folder's path from apps/.
 *
 * @module utils/shared_typescript
 * @example
 * ```ts
 * import { sharedTsPath } from "@/utils/shared_typescript";
 * const path = sharedTsPath(appData); // my_app/lib/typescript
 * ```
 */
import path from "path";
import type { AppData } from "@/readers/get_app_data";

/** The shared lib/typescript folders a UI or a mobile app imports by alias (@utils/*, @state/*) */
const SHARED_TS_ALIASES = ["utils", "state", "requests", "components", "theme"];

/** The shared lib/typescript folder from apps/, as path segments: [my_app, lib, typescript] */
const sharedTsSegments = ({ AppDir, TypescriptDir }: Pick<AppData, "AppDir" | "TypescriptDir">) =>
  path.relative(AppDir, TypescriptDir).split(path.sep);

/** The same folder as a forward-slash path from apps/: my_app/lib/typescript */
const sharedTsPath = (appData: Pick<AppData, "AppDir" | "TypescriptDir">) =>
  sharedTsSegments(appData).join("/");

export { SHARED_TS_ALIASES, sharedTsSegments, sharedTsPath };
