/**
 * Writes the React side of the vault into the shared lib/typescript: the <secure-vault-field> host
 * web component (closed shadow DOM around the vault iframe), the zero-state VaultField wrapper, the
 * --v-* theme, and per kind its requests (no Redux: ids and set-flags only) and a VaultPanel.
 *
 * @module generators/secure_gen/gen_vault_react
 * @example
 * ```ts
 * import { gen_vault_react } from "@/generators/secure_gen/gen_vault_react";
 * await gen_vault_react(secureGenerator);
 * ```
 */
import { join } from "@/utils/path";
import { generateFile, generateFileOnce } from "@/generators/index";
import type { SecureGenerator } from "@/readers/secure_genfile";
import { kindPath, VAULT_DEV_ORIGIN } from "@/injectors/secure_gen/inject_vault";

const tsDir = ({ AppData }: SecureGenerator) => join(AppData.LibDir, "lib", "typescript");

const componentName = ({ generate, name }: SecureGenerator) =>
  generate.component || `${name.singleUpperCamel}VaultPanel`;

const host_element = `/**
 * <secure-vault-field>: hosts the vault iframe in a closed shadow root. It forwards the --v-* theme,
 * declarative rules and single-use vault tokens, and re-emits validation and write events. It never
 * holds a secret: values exist only inside the iframe, on the vault origin.
 *
 * Security: validationRules are copied as plain JSON, never functions, because they cross
 * postMessage and are compiled inside the vault. tokenProvider mints each single-use vault token
 * with the host app's own session, so the vault never sees that session. Every field has its own
 * iframe, so a message is handled only when it comes from the vault origin and from this field's
 * own iframe window.
 *
 * @module components/vault/secure-vault-field
 * @example
 * \`\`\`ts
 * import "@components/vault/secure-vault-field";
 * el.tokenProvider = (action) => mintVaultToken(id, field, action);
 * \`\`\`
 */
type VaultAction = "reveal" | "write";
type TokenProvider = (action: VaultAction) => Promise<string | null>;
type VaultRules = {
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  patternFlags?: string;
  errorMessage?: string;
};

const THEME_KEYS = [
  "--v-font-family", "--v-mono-font", "--v-font-size", "--v-color",
  "--v-bg", "--v-border", "--v-radius", "--v-padding",
  "--v-focus-border", "--v-focus-ring", "--v-error-color",
  "--v-btn-bg", "--v-btn-color", "--v-btn-border", "--v-btn-radius",
];

class SecureVaultField extends HTMLElement {
  #shadow: ShadowRoot;
  #iframe: HTMLIFrameElement | null = null;
  #abort: AbortController | null = null;
  #vaultOrigin = "";
  #isValid = true;
  #validationRules: VaultRules | null = null;
  #tokenProvider: TokenProvider | null = null;

  constructor() {
    super();
    this.#shadow = this.attachShadow({ mode: "closed" });
  }

  set validationRules(rules: VaultRules | null) {
    this.#validationRules = rules ? JSON.parse(JSON.stringify(rules)) : null;
  }

  set tokenProvider(provider: TokenProvider | null) {
    this.#tokenProvider = provider;
  }

  get isValid() {
    return this.#isValid;
  }

  connectedCallback() {
    const cfg = (window as any).__VAULT_CONFIG__ || {},
      iframe = document.createElement("iframe");
    this.#vaultOrigin = new URL(this.getAttribute("vault-origin") || cfg.vaultOrigin).origin;
    this.#abort = new AbortController();
    iframe.src = \`\${this.#vaultOrigin}/index.html\`;
    iframe.title = this.getAttribute("label") || "Secure field";
    iframe.setAttribute("sandbox", "allow-scripts allow-same-origin");
    iframe.setAttribute("allow", \`clipboard-write \${this.#vaultOrigin}\`);
    iframe.setAttribute("referrerpolicy", "no-referrer");
    iframe.style.cssText = "border: none; width: 100%; height: 42px; display: block; color-scheme: normal;";
    this.#iframe = iframe;
    window.addEventListener("message", (e) => this.#handleMessage(e), { signal: this.#abort.signal });
    this.#shadow.appendChild(iframe);
  }

  disconnectedCallback() {
    this.#abort?.abort();
    this.#shadow.replaceChildren();
    this.#iframe = null;
  }

  async submit() {
    if (!this.#isValid)
      return this.#emit("write_error", { reason: "validation_failed" });
    const token = await this.#mintToken("write");
    if (!token) return this.#emit("write_error", { reason: "unauthorized" });
    this.#post({ type: "COMMIT_WRITE", token });
  }

  #post(message: object) {
    this.#iframe?.contentWindow?.postMessage(message, this.#vaultOrigin);
  }

  #emit(type: string, detail?: object) {
    this.dispatchEvent(new CustomEvent(type, { detail }));
  }

  async #handleMessage(event: MessageEvent) {
    if (event.origin !== this.#vaultOrigin || event.source !== this.#iframe?.contentWindow) return;
    const { type, height, valid, error, reason } = event.data || {};

    switch (type) {
      case "VAULT_READY":
        return this.#start();
      case "RESIZE":
        if (typeof height === "number" && this.#iframe) this.#iframe.style.height = \`\${Math.min(height, 400)}px\`;
        return;
      case "VALIDATION_CHANGE":
        this.#isValid = Boolean(valid);
        return this.#emit("validation_change", { valid: this.#isValid, error });
      case "WRITE_SUCCESS":
        return this.#emit("write_success");
      case "WRITE_ERROR":
        return this.#emit("write_error", { reason, error });
    }
  }

  async #start() {
    const mode = this.getAttribute("mode") || "reveal";
    this.#post({ type: "INIT_THEME", theme: this.#extractThemeVars() });
    if (mode === "write")
      return this.#post({ type: "SETUP_WRITE", placeholder: this.getAttribute("placeholder") || "", rules: this.#validationRules });
    return this.#reveal();
  }

  async #reveal() {
    const token = await this.#mintToken("reveal");
    if (token) this.#post({ type: "REVEAL_SECRET", token });
  }

  async #mintToken(action: VaultAction) {
    try {
      return (await this.#tokenProvider?.(action)) || null;
    } catch {
      return null;
    }
  }

  #extractThemeVars() {
    const styles = getComputedStyle(this);
    return Object.fromEntries(
      THEME_KEYS.map((k) => [k, styles.getPropertyValue(k).trim()]).filter(([, v]) => v),
    );
  }
}

if (!customElements.get("secure-vault-field")) customElements.define("secure-vault-field", SecureVaultField);

export type { VaultAction, TokenProvider, VaultRules };
`;

const vault_field = `/**
 * VaultField: a zero-state React wrapper around <secure-vault-field>. It keeps no value, so a secret
 * never enters React state, Redux, cookies or storage; submit() asks the iframe to write it. The
 * rules (JSON) and token provider are set as properties before the element connects.
 *
 * @module components/vault/VaultField
 * @example
 * \`\`\`tsx
 * <VaultField ref={ref} mode="write" tokenProvider={(a) => mint(id, "api_key", a)} validation={rules} />
 * \`\`\`
 */
import { createElement, forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import "./secure-vault-field";
import "./vault.css";
import type { TokenProvider, VaultRules } from "./secure-vault-field";

const env = (import.meta as any).env || {};
const VAULT_ORIGIN: string = env["VITE_VAULT_ORIGIN"] || "${VAULT_DEV_ORIGIN}";

type VaultFieldHandle = { submit: () => Promise<void> | undefined; isValid: () => boolean };

type VaultFieldProps = {
  tokenProvider: TokenProvider;
  mode?: "reveal" | "write";
  placeholder?: string;
  label?: string;
  validation?: VaultRules | null;
  vaultOrigin?: string;
  className?: string;
  onValidationChange?: (detail: { valid: boolean; error?: string }) => void;
  onSaved?: () => void;
  onError?: (detail: { reason?: string; error?: string }) => void;
};

const VaultField = forwardRef<VaultFieldHandle, VaultFieldProps>(function VaultField(
  { tokenProvider, mode = "reveal", placeholder, label, validation, vaultOrigin = VAULT_ORIGIN, className, onValidationChange, onSaved, onError },
  ref,
) {
  const elRef = useRef<any>(null);

  useEffect(() => {
    const el = elRef.current;
    if (!el) return;
    el.validationRules = validation || null;
    el.tokenProvider = tokenProvider;
  }, [validation, tokenProvider]);

  useImperativeHandle(ref, () => ({
    submit: () => elRef.current?.submit(),
    isValid: () => elRef.current?.isValid ?? true,
  }));

  useEffect(() => {
    const el = elRef.current,
      handleValid = (e: Event) => onValidationChange?.((e as CustomEvent).detail),
      handleSuccess = () => onSaved?.(),
      handleError = (e: Event) => onError?.((e as CustomEvent).detail || {});
    if (!el) return;
    el.addEventListener("validation_change", handleValid);
    el.addEventListener("write_success", handleSuccess);
    el.addEventListener("write_error", handleError);
    return () => {
      el.removeEventListener("validation_change", handleValid);
      el.removeEventListener("write_success", handleSuccess);
      el.removeEventListener("write_error", handleError);
    };
  }, [onValidationChange, onSaved, onError]);

  return createElement("secure-vault-field", {
    ref: elRef,
    "vault-origin": vaultOrigin,
    mode,
    placeholder,
    label,
    className: ["vault-field", className].filter(Boolean).join(" "),
  });
});

export { VaultField, VAULT_ORIGIN };
export type { VaultFieldHandle, VaultFieldProps };
`;

const vault_css = `/* The vault iframe reads these from <secure-vault-field> when it boots (INIT_THEME).
   They follow the active theme's --imm-* tokens; override any of them on :root. */
:root {
  --v-font-family: var(--imm-font-body);
  --v-mono-font: var(--imm-font-mono);
  --v-font-size: 14px;
  --v-color: var(--imm-text-strong);
  --v-bg: var(--imm-surface-sunken);
  --v-border: var(--imm-line-width) var(--imm-border-style) var(--imm-line-strong);
  --v-radius: var(--imm-radius-sm);
  --v-padding: 8px 12px;
  --v-focus-border: var(--imm-cyan);
  --v-focus-ring: 0 0 0 3px color-mix(in srgb, var(--imm-cyan) 25%, transparent);
  --v-error-color: var(--imm-danger);
  --v-btn-bg: var(--imm-navy);
  --v-btn-color: var(--imm-text-strong);
  --v-btn-border: var(--imm-line-width) var(--imm-border-style) var(--imm-line-strong);
  --v-btn-radius: var(--imm-radius-sm);
}

secure-vault-field { display: block; width: 100%; }
`;

/**
 * Request imports and base URL for the target API. An add_api target runs on its own port: the
 * server writes VITE_UI_<API>_URL to the UI .env at boot, and the emitted requests read it.
 */
const requestBase = ({ target }: SecureGenerator) => {
  const envKey = `VITE_UI_${target.Api.toUpperCase()}_URL`;
  return target.Api === "web"
    ? { imports: `import { Request } from "../index";`, base: "" }
    : {
        imports: `import { Request, withSlash } from "../index";

const apiUrl = (import.meta as any).env["${envKey}"];
const baseUrl = apiUrl ? \`\${withSlash(apiUrl)}api/\` : undefined;`,
        base: "baseUrl, ",
      };
};

const requests = (generator: SecureGenerator) => {
  const { name } = generator,
    { singleUpperCamel, singleLowerCamel, pluralUpperCamel } = name,
    path = kindPath(generator).slice(1),
    { imports, base } = requestBase(generator);
  return `/**
 * ${singleUpperCamel} vault requests: list, create and delete records and mint single-use vault
 * tokens. No dispatch and no Redux: a list holds ids and which fields are set, never a value.
 * A non-web API runs on its own port; its base URL comes from the UI .env, written at server boot.
 *
 * @module requests/vault/${name.singleSnake}
 * @example
 * \`\`\`ts
 * const { data } = await list${pluralUpperCamel}Vault();
 * \`\`\`
 */
${imports}

type ${singleUpperCamel}VaultField = ${generator.fields.map((f) => `"${f}"`).join(" | ")};
type ${singleUpperCamel}VaultRecord = {
  id: string;
  inserted_at: string;
  updated_at: string;
  set: Record<${singleUpperCamel}VaultField, boolean>;
};

const ${singleLowerCamel}VaultFields: ${singleUpperCamel}VaultField[] = ${JSON.stringify(generator.fields)};

const list${pluralUpperCamel}Vault = () =>
  Request.API<{ data: ${singleUpperCamel}VaultRecord[] }>({ ${base}name: "list${pluralUpperCamel}Vault", route: "${path}" });

const create${singleUpperCamel}Vault = () =>
  Request.API<{ data: { id: string } }>({ ${base}name: "create${singleUpperCamel}Vault", route: "${path}", options: { method: "POST" } });

const delete${singleUpperCamel}Vault = (id: string) =>
  Request.API({ ${base}name: "delete${singleUpperCamel}Vault", route: \`${path}/\${encodeURIComponent(id)}\`, options: { method: "DELETE" } });

const mint${singleUpperCamel}VaultToken = (id: string, field: ${singleUpperCamel}VaultField, action: "reveal" | "write") =>
  Request.API<{ vault_token: string }>({
    ${base}name: "mint${singleUpperCamel}VaultToken",
    route: \`${path}/\${encodeURIComponent(id)}/vault_token\`,
    options: { method: "POST", body: JSON.stringify({ action, field }) },
  }).then(({ vault_token }) => vault_token);

export {
  list${pluralUpperCamel}Vault,
  create${singleUpperCamel}Vault,
  delete${singleUpperCamel}Vault,
  mint${singleUpperCamel}VaultToken,
  ${singleLowerCamel}VaultFields,
};
export type { ${singleUpperCamel}VaultField, ${singleUpperCamel}VaultRecord };
`;
};

const step_up_requests = `/**
 * Step-up before a reveal: confirm it is you again with a passkey (an Ithibati assertion that
 * starts no new session) or your password. The grant lasts a few minutes, server-side only.
 *
 * @module requests/vault/step_up
 * @example
 * \`\`\`ts
 * if (!(await stepUpStatus())) await stepUpWithPasskey();
 * \`\`\`
 */
import { authenticate } from "ithibati";
import { Request } from "../index";

const post = (name: string, route: string, body?: object) =>
  Request.API({ name, route, options: { method: "POST", ...(body ? { body: JSON.stringify(body) } : {}) } });

const stepUpStatus = () =>
  Request.API<{ stepped_up: boolean }>({ name: "vaultStepUpStatus", route: "vault/step_up" }).then(
    ({ stepped_up }) => stepped_up,
  );

const stepUpWithPassword = (password: string) =>
  post("vaultStepUpPassword", "vault/step_up/password", { password });

const stepUpWithPasskey = () =>
  post("vaultStepUpChallenge", "vault/step_up/challenge")
    .then(authenticate)
    .then((credential) => post("vaultStepUpPasskey", "vault/step_up/passkey", { credential }));

export { stepUpStatus, stepUpWithPassword, stepUpWithPasskey };
`;

const step_up_component = `/**
 * StepUp: asks the signed-in user to confirm it is them before a secret is revealed, with a
 * passkey or their password. The password is sent once and cleared; it is never the secret.
 *
 * @module components/vault/StepUp
 * @example
 * \`\`\`tsx
 * <StepUp onDone={() => setMode("reveal")} onCancel={() => setMode("idle")} />
 * \`\`\`
 */
import { useState } from "react";
import { stepUpWithPasskey, stepUpWithPassword } from "@requests/vault/step_up";

function StepUp({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [password, setPassword] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    run = (attempt: () => Promise<unknown>) => {
      setBusy(true);
      setError("");
      return attempt()
        .then(onDone)
        .catch((e) => setError(e.message === "step_up_failed" ? "That did not match" : e.message))
        .finally(() => {
          setPassword("");
          setBusy(false);
        });
    };

  return (
    <form
      className="vault-step-up"
      onSubmit={(e) => {
        e.preventDefault();
        run(() => stepUpWithPassword(password));
      }}
    >
      <span className="vault-step-up-title">Confirm it is you to reveal</span>
      <button type="button" disabled={busy} onClick={() => run(stepUpWithPasskey)}>
        Use passkey
      </button>
      <input
        type="password"
        autoComplete="current-password"
        aria-label="Password"
        placeholder="or password"
        value={password}
        onChange={(e) => setPassword(e.target.value)}
      />
      <button type="submit" disabled={busy || !password}>
        Confirm
      </button>
      <button type="button" onClick={onCancel}>
        Cancel
      </button>
      {error && (
        <span className="vault-error" role="alert">
          {error}
        </span>
      )}
    </form>
  );
}

export { StepUp };
`;

const panel = (generator: SecureGenerator) => {
  const { name, validation } = generator,
    { singleUpperCamel, singleLowerCamel, pluralUpperCamel, singleSnake } = name,
    component = componentName(generator);
  return `/**
 * ${component}: the signed-in user's ${name.pluralSnake}. Every field is written and revealed only
 * inside the vault iframe; this component keeps ids and set-flags, never a value.
 *
 * VALIDATION holds the genfile's declarative rules: the vault checks them as you type and the
 * server checks them again. A reveal needs a recent step-up; if it lapsed, the row asks again
 * instead of failing. A reload starts when the signed-in user changes (sign in, sign out or a
 * different user), and a response from a superseded load (an earlier user, or before sign-in) is
 * dropped, so no user sees another user's records.
 *
 * @module components/vault/${component}
 * @example
 * \`\`\`tsx
 * <${component} />
 * \`\`\`
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { useSelector } from "react-redux";
import { selectUserdata } from "@state/User";
import { VaultField } from "./VaultField";
import type { VaultFieldHandle } from "./VaultField";
import type { VaultRules } from "./secure-vault-field";
import { StepUp } from "./StepUp";
import { stepUpStatus } from "@requests/vault/step_up";
import {
  list${pluralUpperCamel}Vault,
  create${singleUpperCamel}Vault,
  delete${singleUpperCamel}Vault,
  mint${singleUpperCamel}VaultToken,
  ${singleLowerCamel}VaultFields,
} from "@requests/vault/${singleSnake}";
import type { ${singleUpperCamel}VaultField, ${singleUpperCamel}VaultRecord } from "@requests/vault/${singleSnake}";

const VALIDATION: Partial<Record<${singleUpperCamel}VaultField, VaultRules>> = ${JSON.stringify(validation, null, 2)};

const label = (field: string) => field.replace(/_/g, " ");

function FieldRow({ id, field, isSet, onSaved }: { id: string; field: ${singleUpperCamel}VaultField; isSet: boolean; onSaved: () => void }) {
  const [mode, setMode] = useState<"idle" | "step_up" | "reveal" | "write">("idle"),
    [error, setError] = useState(""),
    ref = useRef<VaultFieldHandle>(null),
    tokenProvider = useCallback(
      (action: "reveal" | "write") =>
        mint${singleUpperCamel}VaultToken(id, field, action).catch((e) => {
          if (e.message === "step_up_required") setMode("step_up");
          throw e;
        }),
      [id, field],
    ),
    reveal = () =>
      stepUpStatus()
        .then((ok) => setMode(ok ? "reveal" : "step_up"))
        .catch((e) => setError(e.message)),
    saved = useCallback(() => {
      setMode("idle");
      setError("");
      onSaved();
    }, [onSaved]),
    failed = useCallback((d: { reason?: string; error?: string }) => setError(d.error || d.reason || "Not saved"), []);

  return (
    <div className="vault-row">
      <strong className="vault-label">{label(field)}</strong>
      {mode === "idle" && <span className="vault-state">{isSet ? "••••••••" : "not set"}</span>}
      {mode === "step_up" && <StepUp onDone={() => setMode("reveal")} onCancel={() => setMode("idle")} />}
      {(mode === "reveal" || mode === "write") && (
        <VaultField
          ref={ref}
          mode={mode}
          label={label(field)}
          placeholder={\`Enter \${label(field)}\`}
          validation={VALIDATION[field] || null}
          tokenProvider={tokenProvider}
          onSaved={saved}
          onError={failed}
        />
      )}
      <span className="vault-actions">
        {mode === "idle" && isSet && <button type="button" onClick={reveal}>Reveal</button>}
        {mode === "idle" && <button type="button" onClick={() => setMode("write")}>{isSet ? "Replace" : "Set"}</button>}
        {mode === "write" && <button type="button" onClick={() => ref.current?.submit()}>Save</button>}
        {(mode === "reveal" || mode === "write") && <button type="button" onClick={() => setMode("idle")}>{mode === "reveal" ? "Hide" : "Cancel"}</button>}
      </span>
      {error && <span className="vault-error" role="alert">{error}</span>}
    </div>
  );
}

function ${component}() {
  const [records, setRecords] = useState<${singleUpperCamel}VaultRecord[]>([]),
    [error, setError] = useState(""),
    showError = (e: Error) => setError(e.message),
    latestLoad = useRef(0),
    load = useCallback(() => {
      const loadId = ++latestLoad.current,
        isLatest = () => loadId === latestLoad.current;
      return list${pluralUpperCamel}Vault()
        .then(({ data }) => isLatest() && setRecords(data))
        .catch((e) => isLatest() && showError(e));
    }, []),
    create = () => create${singleUpperCamel}Vault().then(load).catch(showError),
    remove = (id: string) => delete${singleUpperCamel}Vault(id).then(load).catch(showError),
    userId = useSelector(selectUserdata)?.id ?? null;

  useEffect(() => {
    setRecords([]);
    setError("");
    load();
  }, [load, userId]);

  return (
    <section className="panel vault-panel">
      <h2 className="panel-title">${pluralUpperCamel}</h2>
      {error && <p className="vault-error" role="alert">{error}</p>}
      {records.map((record) => (
        <div className="vault-record" key={record.id}>
          {${singleLowerCamel}VaultFields.map((field) => (
            <FieldRow key={field} id={record.id} field={field} isSet={record.set[field]} onSaved={load} />
          ))}
          <button type="button" className="vault-delete" onClick={() => remove(record.id)}>Delete</button>
        </div>
      ))}
      <button type="button" onClick={create}>New ${name.singleSnake.replace(/_/g, " ")}</button>
    </section>
  );
}

export { ${component} };
`;
};

const panel_css = `.vault-panel .vault-record { display: grid; gap: 8px; padding: 12px 0; border-bottom: var(--imm-line-width) var(--imm-border-style) var(--imm-line); }
.vault-panel .vault-row { display: grid; grid-template-columns: 9rem 1fr auto; align-items: center; gap: 8px; }
.vault-panel .vault-label { text-transform: capitalize; }
.vault-panel .vault-state { color: var(--imm-muted); font-family: var(--v-mono-font); }
.vault-panel .vault-actions { display: flex; gap: 6px; }
.vault-panel .vault-error { grid-column: 2 / -1; color: var(--v-error-color); font-size: 12px; }
.vault-panel .vault-delete { justify-self: start; }
.vault-panel .vault-step-up { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.vault-panel .vault-step-up-title { color: var(--imm-muted); font-size: 12px; }
`;

const gen_vault_react = async (generator: SecureGenerator) => {
  const dir = tsDir(generator),
    components = join(dir, "components", "vault"),
    requestsDir = join(dir, "requests", "vault"),
    caller = "gen_vault_react",
    component = componentName(generator);
  return Promise.all([
    generateFile(
      { dir: components, filename: "secure-vault-field.ts", content: host_element },
      caller,
    ),
    generateFile({ dir: components, filename: "VaultField.tsx", content: vault_field }, caller),
    generateFile({ dir: components, filename: "StepUp.tsx", content: step_up_component }, caller),
    generateFile({ dir: requestsDir, filename: "step_up.ts", content: step_up_requests }, caller),
    generateFileOnce(
      { dir: components, filename: "vault.css", content: vault_css + panel_css },
      caller,
    ),
    generateFile(
      {
        dir: requestsDir,
        filename: `${generator.name.singleSnake}.ts`,
        content: requests(generator),
      },
      caller,
    ),
    generateFileOnce(
      { dir: components, filename: `${component}.tsx`, content: panel(generator) },
      caller,
    ),
  ]);
};

export { gen_vault_react };
