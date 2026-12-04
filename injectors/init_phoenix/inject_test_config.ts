import { envConfigFile } from "@/utils/config_paths";
import { inject_file, Injection, InjectType } from "..";
import { AppData } from "../../readers/get_app_data";
import { db } from "../../utils/database";

// Lets containerized tests reach the compose database service. add_db writes each database's
// test config this way already; this adapts any repo config that is there before it.
const withDbHost = (content: string) => content.replace(/hostname: "localhost"/g, `hostname: System.get_env("DB_HOST", "localhost")`);

const inject_test_config = async ({ UmbrellaDir, Database }: AppData) => {
  const file = envConfigFile(UmbrellaDir, "test");
  const injections: Injection[] = [[InjectType.REPLACE, /[\s\S]*/, (content: string) => db(Database).localize(withDbHost(content))]];
  return inject_file({ file, injections }, "inject_test_config");
};

export { inject_test_config };
