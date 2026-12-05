import { join } from "@/utils/path";
import { AppData } from "@/readers/get_app_data";

type MobileNames = {
  name: string; // the component: mobile, driver_mobile
  app: string; // its folder in apps/: my_app_mobile, my_app_driver_mobile
  dir: string; // apps/my_app_mobile
  appId: string; // Android package and iOS bundle id: com.my_app.driver_mobile
};

// Every mobile app's name ends in mobile: add_mobile driver creates <app>_driver_mobile (component driver_mobile)
const mobileName = (raw: string = "mobile") => {
  const clean =
    raw
      .toLowerCase()
      .replace(/[\s-]/g, "_")
      .replace(/[^a-z0-9_]/g, "") || "mobile";
  return clean === "mobile" || clean.endsWith("_mobile") ? clean : `${clean}_mobile`;
};

const mobileNames = ({ AppNameSnake, AppDir }: AppData, raw?: string): MobileNames => {
  const name = mobileName(raw);
  const app = `${AppNameSnake}_${name}`;
  return { name, app, dir: join(AppDir, app), appId: `com.${AppNameSnake}.${name}` };
};

export { mobileNames, mobileName };
export type { MobileNames };
