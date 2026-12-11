// The settings `pnpm deploy` (scripts/deploy-selfhost.mjs) sends to the Cloudflare Worker, taken from the one list of
// settings in src/core/config.ts, so a new setting reaches the Worker without being added here.

import { RUNTIME_ENV_NAMES, type RuntimeEnv, type RuntimeEnvName } from "../src/core/config.js";

/** Each Trading 212 account's key and secret: sent together, or neither. */
export const CREDENTIAL_PAIRS = [
  ["DEMO", "T212_DEMO_API_KEY", "T212_DEMO_API_SECRET"],
  ["LIVE", "T212_LIVE_API_KEY", "T212_LIVE_API_SECRET"],
] as const satisfies ReadonlyArray<readonly [string, RuntimeEnvName, RuntimeEnvName]>;

/**
 * Settings not copied as they are: the Worker takes its public address from each request (PUBLIC_BASE_URL), the
 * login password and signing secret are checked before they are sent, and each Trading 212 key goes only with its
 * secret (CREDENTIAL_PAIRS).
 */
export const HANDLED_APART = [
  "PUBLIC_BASE_URL",
  "APP_LOGIN_PASSWORD",
  "AUTH_SIGNING_SECRET",
  ...CREDENTIAL_PAIRS.flatMap(([, key, secret]) => [key, secret]),
] as const satisfies readonly RuntimeEnvName[];

/** Every other setting the server reads: sent when set. */
export const FORWARDED: readonly RuntimeEnvName[] = RUNTIME_ENV_NAMES.filter((name) => !(HANDLED_APART as readonly string[]).includes(name));

/**
 * The body of `wrangler secret bulk`: a value sets a secret, null deletes it. A setting not in `.env.local` is left as
 * it is on the Worker (it may have been set with `wrangler secret put` or in the dashboard) unless `prune` is given,
 * which deletes it so the Worker falls back to the default in code. A Trading 212 key goes only with its secret: an
 * account with either missing is deleted, as before.
 */
export function workerSecrets(env: RuntimeEnv, { prune = false }: { prune?: boolean } = {}): Record<string, string | null> {
  const secrets: Record<string, string | null> = {
    APP_LOGIN_PASSWORD: env.APP_LOGIN_PASSWORD || null,
    AUTH_SIGNING_SECRET: env.AUTH_SIGNING_SECRET || null,
  };
  for (const name of FORWARDED) {
    if (env[name]) secrets[name] = env[name]!;
    else if (prune) secrets[name] = null;
  }
  for (const [, keyName, secretName] of CREDENTIAL_PAIRS) {
    const both = Boolean(env[keyName] && env[secretName]);
    secrets[keyName] = both ? env[keyName]! : null;
    secrets[secretName] = both ? env[secretName]! : null;
  }
  return secrets;
}

/** The settings `.env.local` leaves out: kept on the Worker as they are, or deleted with `prune`. */
export const unsetSettings = (env: RuntimeEnv): RuntimeEnvName[] => FORWARDED.filter((name) => !env[name]);
