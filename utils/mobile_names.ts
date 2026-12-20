/**
 * Names for a mobile app: every name ends in mobile, so add_mobile driver creates <app>_driver_mobile (component driver_mobile), with its dir and app id.
 *
 * For add_mobile driver in my_app: name is driver_mobile, app is my_app_driver_mobile, dir is
 * apps/my_app_driver_mobile, and appId (the Android package and iOS bundle id) is
 * com.my_app.driver_mobile.
 *
 * @module utils/mobile_names
 * @example
 * ```ts
 * import { mobileNames } from "@/utils/mobile_names";
 * const { app, dir, appId } = mobileNames(appData, "driver");
 * ```
 */
import { AppData, appFolder } from "@/readers/get_app_data";
import { toCleanSnake } from "@/utils/string";

type MobileNames = {
  name: string;
  app: string;
  dir: string;
  appId: string;
};

/** Every mobile app's name ends in mobile: add_mobile driver creates <app>_driver_mobile (component driver_mobile) */
const mobileName = (raw: string = "mobile") => {
  const clean = toCleanSnake(raw) || "mobile";
  return clean === "mobile" || clean.endsWith("_mobile") ? clean : `${clean}_mobile`;
};

const mobileNames = (appData: AppData, raw?: string): MobileNames => {
  const { AppNameSnake } = appData,
    name = mobileName(raw),
    { app, dir } = appFolder(appData, name);
  return { name, app, dir, appId: `com.${AppNameSnake}.${name}` };
};

export { mobileNames, mobileName };
export type { MobileNames };
