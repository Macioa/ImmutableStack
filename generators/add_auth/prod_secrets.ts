/**
 * The keys prod needs with auth, read at boot from Infisical's prod environment, with how to generate
 * each one. The README's Prod secrets section and the auth module docs both read this list.
 *
 * @module generators/add_auth/prod_secrets
 * @example
 * ```ts
 * import { AUTH_PROD_SECRETS, authSecret } from "@/generators/add_auth/prod_secrets";
 * AUTH_PROD_SECRETS.map(({ key }) => key); // ["API_TOKEN_SIGNING_SEED", "OAUTH_TOKEN_KEY"]
 * authSecret("OAUTH_TOKEN_KEY").generate; // "`openssl rand -base64 32`"
 * ```
 */

type ProdSecret = { key: string; generate: string; purpose: string };

const AUTH_PROD_SECRETS: ProdSecret[] = [
  {
    key: "API_TOKEN_SIGNING_SEED",
    generate:
      '`elixir -e "IO.puts Base.url_encode64(:crypto.strong_rand_bytes(32), padding: false)"`',
    purpose: "Signs API access tokens (32 bytes in url-safe base64)",
  },
  {
    key: "OAUTH_TOKEN_KEY",
    generate: "`openssl rand -base64 32`",
    purpose: "Encrypts stored OAuth tokens; replacing it makes them unreadable",
  },
];

const authSecret = (key: string) =>
  AUTH_PROD_SECRETS.find((secret) => secret.key === key) as ProdSecret;

export { AUTH_PROD_SECRETS, authSecret };
export type { ProdSecret };
