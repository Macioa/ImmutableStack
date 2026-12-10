/**
 * Writes the vault origin app (apps/<app>_vault): the iframe page served from its own subdomain, its
 * closed-shadow-DOM widget with declarative validation, and a dependency-free server that sets the
 * vault's CSP and fills its allowed parent origins and API base from env (or writes them to dist/).
 *
 * @module generators/secure_gen/gen_vault_origin
 * @example
 * ```ts
 * import { gen_vault_origin } from "@/generators/secure_gen/gen_vault_origin";
 * await gen_vault_origin(secureGenerator);
 * ```
 */
import { join } from "@/utils/path";
import { generateFileOnce } from "@/generators/index";
import type { SecureGenerator } from "@/readers/secure_genfile";

const vaultAppDir = ({ AppData }: SecureGenerator) =>
  join(AppData.AppDir, `${AppData.AppNameSnake}_vault`);

/**
 * The vault iframe page. server.mjs fills vault-allowed-origins with the comma-separated parent
 * origins allowed to embed and message the vault, and vault-api-base with the vault API base.
 */
const index_html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="referrer" content="no-referrer" />
  <meta name="vault-allowed-origins" content="__VAULT_ALLOWED_ORIGINS__" />
  <meta name="vault-api-base" content="__VAULT_API_BASE__" />
  <style>
    html, body { margin: 0; padding: 0; background: transparent; overflow: hidden; }
  </style>
</head>
<body>
  <vault-inner-widget id="widget"></vault-inner-widget>
  <script src="./vault-widget.js"></script>
</body>
</html>
`;

const widget_js = `/**
 * The vault iframe: secrets live only here, inside a closed shadow root on the vault origin.
 * The host page never sees a value: it sends theme, rules and single-use tokens by postMessage.
 * Validation is purely declarative: primitives only, never eval or a function from the host; an
 * invalid regex is ignored because the server checks the rules again. VAULT_READY is posted to each
 * configured parent origin, so only the real parent's origin receives it.
 *
 * @module vault-widget
 * @example
 * \\\`\\\`\\\`html
 * <vault-inner-widget id="widget"></vault-inner-widget>
 * <script src="./vault-widget.js"></script>
 * \\\`\\\`\\\`
 */
const allowedOrigins = (document.querySelector('meta[name="vault-allowed-origins"]')?.content || "")
  .split(",")
  .map((o) => o.trim())
  .filter(Boolean);

const apiBase = (document.querySelector('meta[name="vault-api-base"]')?.content || "").replace(/\\/$/, "");
let verifiedParentOrigin = null;

class VaultInnerWidget extends HTMLElement {
  #shadow;
  #secretValue = "";
  #rules = null;

  constructor() {
    super();
    this.#shadow = this.attachShadow({ mode: "closed" });
    this.#shadow.innerHTML = \`
      <style>
        :host {
          display: block;
          font-family: var(--v-font-family, system-ui, sans-serif);
          font-size: var(--v-font-size, 14px);
          color: var(--v-color, #111827);
        }
        .row {
          display: flex;
          align-items: center;
          gap: 8px;
          background: var(--v-bg, #ffffff);
          border: var(--v-border, 1px solid #d1d5db);
          border-radius: var(--v-radius, 6px);
          padding: var(--v-padding, 8px 12px);
          box-sizing: border-box;
          min-height: 38px;
        }
        .row:focus-within {
          border-color: var(--v-focus-border, #2563eb);
          box-shadow: var(--v-focus-ring, 0 0 0 2px rgba(37, 99, 235, 0.2));
        }
        .row.invalid { border-color: var(--v-error-color, #dc2626); }
        .value-box, input {
          flex: 1;
          border: none;
          outline: none;
          background: transparent;
          color: inherit;
          font-family: var(--v-mono-font, ui-monospace, monospace);
          font-size: inherit;
          width: 100%;
          overflow-wrap: anywhere;
        }
        button {
          cursor: pointer;
          background: var(--v-btn-bg, #f3f4f6);
          color: var(--v-btn-color, #111827);
          border: var(--v-btn-border, 1px solid #d1d5db);
          border-radius: var(--v-btn-radius, 4px);
          padding: 4px 10px;
          font-size: 12px;
        }
        .error-msg {
          color: var(--v-error-color, #dc2626);
          font-size: 12px;
          margin-top: 4px;
          display: none;
        }
        .error-msg.visible { display: block; }
      </style>
      <div class="row" id="container"></div>
      <div class="error-msg" id="error-box"></div>
    \`;
  }

  applyTheme(theme = {}) {
    Object.entries(theme)
      .filter(([k]) => k.startsWith("--v-"))
      .forEach(([k, v]) => this.style.setProperty(k, String(v)));
    this.#notifyResize();
  }

  async executeReveal(token) {
    const container = this.#shadow.getElementById("container");
    container.textContent = "Loading...";
    this.#notifyResize();

    try {
      const { secret } = await fetch(\`\${apiBase}/reveal\`, {
          method: "POST",
          headers: { Authorization: \`Bearer \${token}\` },
          credentials: "omit",
          cache: "no-store",
        }).then((res) => (res.ok ? res.json() : Promise.reject(new Error(String(res.status))))),
        span = document.createElement("span"),
        copyBtn = document.createElement("button");
      this.#secretValue = secret;
      span.className = "value-box";
      span.textContent = secret;
      copyBtn.type = "button";
      copyBtn.textContent = "Copy";
      copyBtn.onclick = async () => {
        await navigator.clipboard.writeText(this.#secretValue);
        copyBtn.textContent = "Copied!";
        setTimeout(() => (copyBtn.textContent = "Copy"), 1500);
      };
      container.replaceChildren(span, copyBtn);
    } catch {
      container.textContent = "Unable to load secret.";
    }
    this.#notifyResize();
  }

  setupWriteMode(placeholder = "Enter secret...", rules = null) {
    this.#rules = this.#sanitizeRules(rules);
    const container = this.#shadow.getElementById("container"),
      input = document.createElement("input"),
      toggleBtn = document.createElement("button");

    input.type = "password";
    input.autocomplete = "off";
    input.spellcheck = false;
    input.placeholder = String(placeholder);
    input.id = "secret-input";
    if (this.#rules?.maxLength) input.maxLength = this.#rules.maxLength;
    input.addEventListener("input", () => {
      const result = this.validate();
      this.#postToParent({ type: "VALIDATION_CHANGE", valid: result.valid, error: result.error });
    });

    toggleBtn.type = "button";
    toggleBtn.textContent = "Show";
    toggleBtn.onclick = () => {
      const hide = input.type === "password";
      input.type = hide ? "text" : "password";
      toggleBtn.textContent = hide ? "Hide" : "Show";
    };

    container.replaceChildren(input, toggleBtn);
    this.#notifyResize();
  }

  #sanitizeRules(raw) {
    if (!raw || typeof raw !== "object") return null;
    const clean = {
      required: Boolean(raw.required),
      minLength: Number.isInteger(raw.minLength) && raw.minLength > 0 ? raw.minLength : null,
      maxLength: Number.isInteger(raw.maxLength) && raw.maxLength > 0 ? raw.maxLength : null,
      regex: null,
      errorMessage: typeof raw.errorMessage === "string" ? raw.errorMessage.slice(0, 120) : "Invalid format",
    };
    if (typeof raw.pattern === "string" && raw.pattern.length <= 256) {
      const flags = typeof raw.patternFlags === "string" ? raw.patternFlags.replace(/[^imsu]/g, "") : "";
      try {
        clean.regex = new RegExp(raw.pattern, flags);
      } catch {
        clean.regex = null;
      }
    }
    return clean;
  }

  validate() {
    const input = this.#shadow.getElementById("secret-input"),
      val = input ? input.value : "",
      r = this.#rules,
      checks = r
        ? [
            [r.required && val.length === 0, r.errorMessage || "This field is required"],
            [r.minLength && val.length < r.minLength, \`Minimum \${r.minLength} characters\`],
            [r.maxLength && val.length > r.maxLength, \`Maximum \${r.maxLength} characters\`],
            [r.regex && val.length > 0 && !r.regex.test(val), r.errorMessage],
          ]
        : [],
      error = checks.find(([failed]) => failed)?.[1] || "",
      row = this.#shadow.getElementById("container"),
      errBox = this.#shadow.getElementById("error-box");

    row.classList.toggle("invalid", Boolean(error));
    errBox.textContent = error;
    errBox.classList.toggle("visible", Boolean(error));
    this.#notifyResize();
    return { valid: !error, error };
  }

  async submitWrite(token) {
    const check = this.validate(),
      input = this.#shadow.getElementById("secret-input");
    if (!check.valid)
      return this.#postToParent({ type: "WRITE_ERROR", reason: "validation_failed", error: check.error });

    try {
      const { ok, body } = await fetch(\`\${apiBase}/write\`, {
        method: "POST",
        headers: { Authorization: \`Bearer \${token}\`, "Content-Type": "application/json" },
        credentials: "omit",
        cache: "no-store",
        body: JSON.stringify({ value: input?.value || "" }),
      }).then(async (res) => ({ ok: res.ok, body: await res.json().catch(() => ({})) }));
      if (!ok) return this.#postToParent({ type: "WRITE_ERROR", reason: "api_error", error: body.error || "" });
      input.value = "";
      this.#postToParent({ type: "WRITE_SUCCESS" });
    } catch {
      this.#postToParent({ type: "WRITE_ERROR", reason: "api_error" });
    }
  }

  #postToParent(payload) {
    if (verifiedParentOrigin) window.parent.postMessage(payload, verifiedParentOrigin);
  }

  #notifyResize() {
    requestAnimationFrame(() =>
      this.#postToParent({ type: "RESIZE", height: document.documentElement.scrollHeight }),
    );
  }
}

customElements.define("vault-inner-widget", VaultInnerWidget);
const widget = document.getElementById("widget");

window.addEventListener("message", async (event) => {
  if (event.source !== window.parent || !allowedOrigins.includes(event.origin)) return;
  verifiedParentOrigin = event.origin;

  const { type, token, theme, placeholder, rules } = event.data || {};
  switch (type) {
    case "INIT_THEME":
      return widget.applyTheme(theme);
    case "REVEAL_SECRET":
      return token && (await widget.executeReveal(token));
    case "SETUP_WRITE":
      return widget.setupWriteMode(placeholder, rules);
    case "COMMIT_WRITE":
      return token && (await widget.submitWrite(token));
  }
});

allowedOrigins.forEach((origin) => window.parent.postMessage({ type: "VAULT_READY" }, origin));
`;

const server_mjs = ({ AppData }: SecureGenerator) => `#!/usr/bin/env node
/**
 * Serves the vault origin with its security headers, or writes it to dist/ for a CDN.
 *   node server.mjs           serve on VAULT_PORT (default 4100)
 *   node server.mjs --build   write dist/ (index.html filled in, plus _headers with the CSP)
 * Env: VAULT_ALLOWED_ORIGINS (comma-separated host app origins), VAULT_API_BASE (main web origin + /vault_api)
 * Production: serve it from its own subdomain (vault.example.com), never the app's origin.
 *
 * @module server
 * @example
 * \\\`\\\`\\\`sh
 * VAULT_ALLOWED_ORIGINS=https://app.example.com VAULT_API_BASE=https://api.example.com/vault_api node server.mjs --build
 * \\\`\\\`\\\`
 */
import { createServer } from "node:http";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url)),
  devUiOrigins = ["localhost", "127.0.0.1"].flatMap((host) =>
    Array.from({ length: 11 }, (_, i) => \`http://\${host}:\${5173 + i}\`),
  ),
  allowed = (process.env.VAULT_ALLOWED_ORIGINS || devUiOrigins.join(","))
    .split(",")
    .map((o) => new URL(o.trim()).origin),
  apiBase = (process.env.VAULT_API_BASE || "http://localhost:4000/vault_api").replace(/\\/$/, ""),
  apiOrigin = new URL(apiBase).origin,
  port = Number(process.env.VAULT_PORT || 4100),
  attr = (s) => s.replace(/[&"<>]/g, (c) => \`&#\${c.charCodeAt(0)};\`),
  csp = [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    \`connect-src \${apiOrigin}\`,
    \`frame-ancestors \${allowed.join(" ")}\`,
    "base-uri 'none'",
    "form-action 'none'",
  ].join("; "),
  headers = {
    "Content-Security-Policy": csp,
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Resource-Policy": "same-origin",
  },
  page = () =>
    readFileSync(join(here, "public", "index.html"), "utf8")
      .replace("__VAULT_ALLOWED_ORIGINS__", attr(allowed.join(",")))
      .replace("__VAULT_API_BASE__", attr(apiBase)),
  widget = () => readFileSync(join(here, "public", "vault-widget.js"), "utf8"),
  routes = {
    "/": () => ["text/html; charset=utf-8", page()],
    "/index.html": () => ["text/html; charset=utf-8", page()],
    "/vault-widget.js": () => ["text/javascript; charset=utf-8", widget()],
  };

const build = () => {
  const dist = join(here, "dist"),
    headerLines = Object.entries(headers).map(([k, v]) => \`  \${k}: \${v}\`).join("\\n");
  mkdirSync(dist, { recursive: true });
  writeFileSync(join(dist, "index.html"), page());
  writeFileSync(join(dist, "vault-widget.js"), widget());
  writeFileSync(join(dist, "_headers"), \`/*\\n\${headerLines}\\n\`);
  console.log(\`${AppData.AppNameSnake}_vault: wrote \${dist}\`);
};

const serve = () =>
  createServer((req, res) => {
    const route = req.method === "GET" && routes[new URL(req.url || "/", "http://vault").pathname],
      [type, body] = route ? route() : [];
    if (!type) return res.writeHead(404, headers).end();
    res.writeHead(200, { ...headers, "Content-Type": type }).end(body);
  }).listen(port, () => console.log(\`${AppData.AppNameSnake}_vault on http://localhost:\${port} (api \${apiBase})\`));

process.argv.includes("--build") ? build() : serve();
`;

const package_json = ({ AppData }: SecureGenerator) =>
  JSON.stringify(
    {
      name: `${AppData.AppNameSnake}_vault`,
      private: true,
      version: "0.0.0",
      type: "module",
      description:
        "The vault origin: the iframe that holds secret values, served from its own subdomain",
      scripts: {
        dev: "node server.mjs",
        start: "node server.mjs",
        build: "node server.mjs --build",
      },
    },
    null,
    2,
  ) + "\n";

const readme = ({ AppData }: SecureGenerator) => `# ${AppData.AppNameSnake}_vault

The vault origin made by \`immutable -secure_gen\`. Secret values are typed, shown and copied only
inside this iframe (a closed shadow root on its own origin), so they never reach the host app's
React state, Redux, cookies or storage.

- Dev: \`node server.mjs\` serves http://localhost:4100 (VAULT_PORT), embeddable by the Vite UIs.
- Prod: \`node server.mjs --build\` writes dist/ with the allowed origins filled in and a \`_headers\`
  file with the CSP. Serve it from its own subdomain (e.g. https://vault.example.com) with
  VAULT_ALLOWED_ORIGINS=https://app.example.com and VAULT_API_BASE=https://api.example.com/vault_api,
  and set VAULT_ORIGIN, VAULT_TOKEN_SEED and VAULT_ENCRYPTION_KEY for the Phoenix release.
- The UIs read VITE_VAULT_ORIGIN (default http://localhost:4100).
`;

const gen_vault_origin = async (generator: SecureGenerator) => {
  const dir = vaultAppDir(generator),
    caller = "gen_vault_origin";
  return Promise.all([
    generateFileOnce(
      { dir: join(dir, "public"), filename: "index.html", content: index_html },
      caller,
    ),
    generateFileOnce(
      { dir: join(dir, "public"), filename: "vault-widget.js", content: widget_js },
      caller,
    ),
    generateFileOnce({ dir, filename: "server.mjs", content: server_mjs(generator) }, caller),
    generateFileOnce({ dir, filename: "package.json", content: package_json(generator) }, caller),
    generateFileOnce({ dir, filename: "README.md", content: readme(generator) }, caller),
  ]);
};

export { gen_vault_origin, vaultAppDir };
