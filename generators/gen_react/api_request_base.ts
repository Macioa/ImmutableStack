/**
 * Request imports and base URL for a genfile's target API. The main web app ("web") is the
 * default API_URL. An add_api app runs on its own port: the server writes VITE_UI_<API>_URL to
 * the UI .env at boot, and the emitted requests read it. A tenant entity on another API sets
 * sendAccountToOtherApi, since withAccount leaves the account headers out for other APIs.
 *
 * @module generators/gen_react/api_request_base
 * @example
 * ```ts
 * import { apiRequestBase } from "@/generators/gen_react/api_request_base";
 * const { imports, constants, base } = apiRequestBase("billing", { indexPath: "./index", names: ["dispatchSingle"], tenant: true });
 * ```
 */

type ApiRequestBaseOptions = { indexPath?: string; names?: string[]; tenant?: boolean };

const apiRequestBase = (
  api: string = "web",
  { indexPath = "./index", names = [], tenant = false }: ApiRequestBaseOptions = {},
) => {
  const envKey = `VITE_UI_${api.toUpperCase()}_URL`,
    importLine = (more: string[]) =>
      `import { ${["Request", ...names, ...more].join(", ")} } from "${indexPath}";`;
  return api === "web"
    ? { imports: importLine([]), constants: "", base: "" }
    : {
        imports: importLine(["withSlash"]),
        constants: `
const apiUrl = (import.meta as any).env["${envKey}"];
const baseUrl = apiUrl ? \`\${withSlash(apiUrl)}api/\` : undefined;
`,
        base: `baseUrl, ${tenant ? "sendAccountToOtherApi: true, " : ""}`,
      };
};

export { apiRequestBase };
