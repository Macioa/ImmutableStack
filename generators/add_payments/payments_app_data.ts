import { join } from "@/utils/path";
import type { AppData } from "@/readers/get_app_data";
import type { ApiAppData } from "@/generators/add_api";

// Payments live in the auth app: plans and orders belong to its accounts (the tenants) and use AuthRepo
type PaymentsNames = {
  AuthApp: string; // my_app_auth
  Web: string; // AuthWeb: the auth app's module namespace
  Repo: string; // MyApp.AuthRepo
  AuthDir: string; // <umbrella>/apps/my_app_auth
  PaymentsDir: string; // <umbrella>/apps/my_app_auth/lib/my_app_auth/payments
  ControllersDir: string; // <umbrella>/apps/my_app_auth/lib/my_app_auth/controllers
  TestDir: string; // <umbrella>/apps/my_app_auth/test/payments
  MigrationsDir: string; // <umbrella>/apps/my_app_auth_db/priv/auth_repo/migrations
  SeedsFile: string; // <umbrella>/apps/my_app_auth_db/priv/auth_repo/seeds.exs
};

type PaymentsAppData = ApiAppData & PaymentsNames;

const AUTH_API = { ApiNameSnake: "auth", ApiNameCamel: "AuthWeb" };

const paymentsAppData = (appData: AppData): PaymentsAppData => {
  const { AppNameSnake, AppNameCamel, AppDir } = appData;
  const AuthApp = `${AppNameSnake}_auth`;
  const AuthDir = join(AppDir, AuthApp);
  const DbDir = join(AppDir, `${AppNameSnake}_auth_db`);
  return {
    ...(appData as ApiAppData),
    ...AUTH_API,
    AuthApp,
    Web: AUTH_API.ApiNameCamel,
    Repo: `${AppNameCamel}.AuthRepo`,
    AuthDir,
    PaymentsDir: join(AuthDir, `lib/${AuthApp}/payments`),
    ControllersDir: join(AuthDir, `lib/${AuthApp}/controllers`),
    TestDir: join(AuthDir, "test/payments"),
    MigrationsDir: join(DbDir, "priv/auth_repo/migrations"),
    SeedsFile: join(DbDir, "priv/auth_repo/seeds.exs"),
  };
};

export { paymentsAppData, AUTH_API };
export type { PaymentsAppData };
