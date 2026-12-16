/** Host header allowlist (DNS-rebinding guard). Used by proxy.ts. */

type EnvLike = Record<string, string | undefined>;
export function defaultAllowedHosts(env: EnvLike = process.env): string[] {
  const port = env.APP_PORT || "3001";
  return [`localhost:${port}`, `127.0.0.1:${port}`, "localhost:3000", "127.0.0.1:3000"];
}

export function allowedHosts(env: EnvLike = process.env): string[] {
  const configured = (env.ALLOWED_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim().toLowerCase())
    .filter(Boolean);
  return configured.length > 0 ? configured : defaultAllowedHosts(env).map((h) => h.toLowerCase());
}

/** True when the Host header exactly matches (case-insensitively) an allowlisted host[:port]. */
export function isHostAllowed(host: string | null | undefined, env: EnvLike = process.env): boolean {
  if (!host) return false;
  return allowedHosts(env).includes(host.trim().toLowerCase());
}
