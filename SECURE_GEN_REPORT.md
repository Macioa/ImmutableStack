# secure_genfile / secure_gen: report (temporary, not in git)

Branch `secure_vault_gen` (worktree `../ImmutableStack_secure_gen`, from `origin/beta`), commit `21ddd41`, local only.
Sample: `~/Documents/GitHub/secvault_umbrella` (`-sqlite -cache`, add_auth, secure_genfile/secure_gen api_key, genfile/gen note).

## What was built

| Piece              | Where (generated project)                                       | Notes                                                                                                                               |
| ------------------ | --------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Secure genfile     | `.secure_genfile_<name>.ts`                                     | Every `ImmutableGlobal` field is secret. **`auth_tags` is required.** `validation` holds JSON rules per field                       |
| Token store        | `lib/<app>/vault/token_store.ex`                                | ETS, single-use jti, sweep every 60s (one store per node)                                                                           |
| Vault tokens       | `lib/<app>/vault/tokens.ex`                                     | 30s PASETO **v4.public** (Ed25519, its own `VAULT_TOKEN_SEED`); claims: sub, kind, record_id, field, action, jti, exp, aud          |
| At-rest encryption | `vault/cipher.ex`, `vault/encrypted.ex`                         | AES-256-GCM, Ecto type, fields `redact: true`                                                                                       |
| Per kind           | `vault/schemas/<kind>.ex`, `vault/kinds/<kind>.ex`, migration   | Records are owned by a user. The list shows only which fields are set. The server checks the genfile rules again                    |
| Mint API           | `<Kind>VaultController` in the target API                       | `RequireAccess` with auth_tags; list/create/delete/mint_token                                                                       |
| Vault IO           | `VaultIoController`, `/vault_api/{reveal,write}`                | Accepts vault tokens only; `Vault.Registry` allowlists the kinds                                                                    |
| Vault origin       | `apps/<app>_vault/`                                             | iframe + closed shadow DOM widget; `server.mjs` sets CSP, frame-ancestors, no-store; `--build` writes dist with `_headers`          |
| React              | `lib/typescript/components/vault/*`, `requests/vault/<kind>.ts` | `<secure-vault-field>` (closed shadow root, per-iframe `event.source` check), zero-state `VaultField`, `<Kind>VaultPanel`, no Redux |
| Config             | dev/test `config.exs`, `runtime.exs`                            | Random dev/test keys; prod `VAULT_TOKEN_SEED`, `VAULT_ENCRYPTION_KEY`, `VAULT_ORIGIN` (+ CORS)                                      |

## Validation

| Check                                                                                                                                 | Result      |
| ------------------------------------------------------------------------------------------------------------------------------------- | ----------- |
| Empty `auth_tags` refused, nothing written                                                                                            | ✅          |
| `mix compile --warnings-as-errors` (whole sample)                                                                                     | ✅          |
| Core tests: single-use, wrong action, tamper, AES round trip/tamper, owner scope, ciphertext in DB                                    | ✅ 8 passed |
| Web tests: no token → 401, write→reveal, token reuse → 401, reveal token can't write, server rule → 422                               | ✅ 4 passed |
| UI `tsc -b`, oxlint on generated TS/JS                                                                                                | ✅ clean    |
| Browser e2e (UI :5180, vault :4100, API :4000, tagged user): create, invalid value shows the inline error in the iframe, save, reveal | ✅          |
| Host can't reach the value: `shadowRoot` null, no iframe in host DOM, value absent from DOM/localStorage/cookies                      | ✅          |
| Original `genfile` + `gen` in the same sample, then compile                                                                           | ✅          |
| No existing tool file changed (only `package.json` build scripts, `docs/GENERATOR_INDEX.md`)                                          | ✅          |

## Deviations / open items

| Item                           | Detail                                                                                                                                           |
| ------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| PASETO v4.public, not v4.local | Erlang `:crypto` has no XChaCha20. I used add_auth's dependency-free v4.public approach with a separate seed. The claims hold only ids           |
| `immutable` CLI                | It is the Go port (`imm_stack_install`). `-secure_genfile` / `-secure_gen` still need registering there. Until then: `node .build/secure_gen.js` |
| Keys                           | Prod uses plain env vars, not the project's Infisical keys files                                                                                 |
| Token store                    | Per node (ETS); multi-node needs sticky vault routes or a shared store                                                                           |
| Panel mount                    | The panel isn't added to `App.tsx`; import `<Kind>VaultPanel` yourself                                                                           |
| Non-web `api` target           | Mint routes go to that API, but the UI requests use `API_URL` (as gen's requests do)                                                             |
| Not tested                     | Postgres, `add_api` targets, mobile apps, prod `--build` deployment                                                                              |
