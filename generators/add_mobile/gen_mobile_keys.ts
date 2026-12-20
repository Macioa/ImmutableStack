/**
 * Writes the key file for a mobile app's external service keys.
 *
 * Each mobile app has its own file and a group named after it, so two apps' keys never share an env
 * var (mobile: MOBILE_ANDROID_KEYSTORE_BASE64). Infisical holds the values, and the mobile
 * dockerfile reads them as build secrets. Only prod gets the file: only the prod Android build
 * reads the keys, and a blank key in dev would make the dev server pull from Infisical, and open
 * its login page, for keys Phoenix never uses.
 *
 * @module generators/add_mobile/gen_mobile_keys
 * @example
 * ```ts
 * import { gen_mobile_keys } from "@/generators/add_mobile/gen_mobile_keys";
 * gen_mobile_keys(appData, names);
 * ```
 */
import { AppData } from "@/readers/get_app_data";
import { gen_key_file, KeyCategory } from "@/generators/init_configs/gen_keys";
import type { MobileNames } from "@/utils/mobile_names";

const mobileKeys = ({ name, app }: MobileNames): KeyCategory => ({
  category: name,
  title: `${app} signing`,
  groups: () => [
    {
      group: `${name}_android`,
      comment: [
        "Android release signing. keystore_base64: the .jks/.keystore file, base64 encoded.",
        "Blank: the build is signed with the debug key (fine for testing, not for the stores).",
        `docker build reads them as secrets: infisical run --env=prod -- docker build ... (docker/components/${app}.dockerfile)`,
      ],
      keys: [
        ["keystore_base64", ""],
        ["keystore_password", ""],
        ["key_alias", ""],
        ["key_password", ""],
      ],
    },
  ],
});

const gen_mobile_keys = (appData: AppData, names: MobileNames) =>
  gen_key_file(appData, "prod", mobileKeys(names));

export { gen_mobile_keys };
