import "dotenv/config";

const list = (value: string | undefined, fallback: string) =>
  (value ?? fallback)
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/**
 * Read once at startup. Nothing here throws on import — tests import modules
 * that read `env` without a real configuration — so `assertEnv()` is what
 * refuses to boot a server that's missing something it needs.
 */
export const env = {
  PORT: Number(process.env.PORT ?? 4000),
  DATABASE_URL: process.env.DATABASE_URL ?? "",
  /** Where this API is reachable from the browser; Better Auth's base URL. */
  BETTER_AUTH_URL: process.env.BETTER_AUTH_URL ?? "http://localhost:4000",
  /**
   * The web app origin(s) allowed to call this API with cookies, comma
   * separated. Also Better Auth's trusted origins, so OAuth may redirect back
   * to them.
   */
  WEB_ORIGINS: list(process.env.WEB_ORIGIN, "http://localhost:3000"),
  /**
   * Set in production when web and API live on sibling subdomains
   * (app.example.com / api.example.com): the session cookie is then issued
   * for `.example.com` so the web app's server can read it too. Leave unset
   * on localhost, where cookies are already shared across ports.
   */
  COOKIE_DOMAIN: process.env.COOKIE_DOMAIN || undefined,
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID ?? "",
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET ?? "",
  SUPABASE_URL: process.env.SUPABASE_URL ?? "",
  SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY ?? "",
  SUPABASE_STORAGE_BUCKET: process.env.SUPABASE_STORAGE_BUCKET ?? "",
  /** The test-account seeder is off in production unless this is "true". */
  ENABLE_SEED:
    process.env.ENABLE_SEED === "true" || process.env.NODE_ENV !== "production",
};

const REQUIRED = [
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "SUPABASE_URL",
  "SUPABASE_SECRET_KEY",
  "SUPABASE_STORAGE_BUCKET",
] as const;

export function assertEnv(): void {
  const missing = REQUIRED.filter((name) => !process.env[name]);
  if (missing.length > 0) {
    throw new Error(
      `Missing environment variables: ${missing.join(", ")}. ` +
        "Copy apps/api/.env.example to apps/api/.env and fill them in.",
    );
  }
}
