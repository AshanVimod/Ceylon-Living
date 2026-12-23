import { z } from "zod";

// Every setting of the backend. On this computer nothing has to be set: the values in LOCAL are used. A published
// site refuses to start with them, so a forgotten secret is noticed at once. See .env.example.

/** For this computer only. They match docker-compose.yml and protect nothing. */
export const LOCAL = {
  DATABASE_URL: "postgresql://ceyliving_app:local_app@127.0.0.1:15433/ceyliving",
  DATABASE_OWNER_URL: "postgresql://ceyliving_owner:local_owner@127.0.0.1:15433/ceyliving",
  SITE_URL: "http://localhost:3000",
  AUTH_SECRET: "local-development-only-sign-in-secret",
  VISITOR_HASH_KEY: "local-development-only-visitor-hash-key",
  BANK_DETAILS_KEY: "bG9jYWwtZGV2ZWxvcG1lbnQtb25seS1iYW5rLWtleSE=",
  // Cloudflare's published test keys: the check always passes.
  TURNSTILE_SITE_KEY: "1x00000000000000000000AA",
  TURNSTILE_SECRET_KEY: "1x0000000000000000000000000000000AA",
  SMTP_URL: "smtp://127.0.0.1:1026",
  EMAIL_FROM: "CeyLiving <hello@ceyliving.example>",
} as const;

const secret = z.string().min(32, "must be at least 32 characters");

const schema = z.object({
  /** The site's own address. Links in emails start with it. */
  SITE_URL: z.url({ protocol: /^https?$/ }).transform((url) => new URL(url).origin),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  /** Signs session cookies and protects authenticator keys. Changing it signs everyone out. */
  AUTH_SECRET: secret,
  /** Turns visitors' network addresses into codes, so the real ones are never stored. */
  VISITOR_HASH_KEY: secret,
  /** Encrypts sellers' account numbers. To change it, put the new key first and the old one behind it with a comma. */
  BANK_DETAILS_KEY: z
    .string()
    .transform((keys) => keys.split(",").map((key) => key.trim()))
    .refine((keys) => keys.every((key) => /^[A-Za-z0-9+/]{43}=$/.test(key)), "make it with: openssl rand -base64 32"),
  TURNSTILE_SITE_KEY: z.string().min(1),
  TURNSTILE_SECRET_KEY: z.string().min(1),
  SMTP_URL: z.url({ protocol: /^smtps?$/ }),
  EMAIL_FROM: z.string().regex(/^[^<>\r\n]*<[^<>\s]+@[^<>\s]+>$/, "must look like: CeyLiving <hello@example.com>"),
  /** How many proxies (load balancer, CDN) stand between visitors and the site. Each adds one address. */
  TRUSTED_PROXIES: z.coerce.number().int().min(1).max(5).default(1),
});

export type Config = z.infer<typeof schema>;

const isLocalSite = (url: string) => ["localhost", "127.0.0.1"].includes(new URL(url).hostname);

export function readConfig(env: Record<string, string | undefined>): Config {
  const given = Object.fromEntries(Object.keys(schema.shape).map((key) => [key, env[key] || undefined]));
  const production = env.NODE_ENV === "production";
  const result = schema.safeParse(production ? given : { ...LOCAL, ...withoutEmpty(given) });
  if (!result.success) {
    const problems = result.error.issues.map((i) => `  ${i.path.join(".")}: ${i.message}`);
    throw new Error(`Some settings are missing or wrong (see .env.example):\n${problems.join("\n")}`);
  }
  const config = result.data;
  // A production build may run on this computer with the local values. Anywhere else they are refused.
  if (!isLocalSite(config.SITE_URL)) {
    const reused = Object.entries(LOCAL).filter(([key, value]) =>
      String(config[key as keyof Config])
        .split(",")
        .includes(value),
    );
    if (reused.length) throw new Error(`Set your own values for: ${reused.map(([key]) => key).join(", ")}`);
    if (!config.SITE_URL.startsWith("https://")) throw new Error("SITE_URL must start with https://");
  }
  return config;
}

const withoutEmpty = (values: Record<string, string | undefined>) =>
  Object.fromEntries(Object.entries(values).filter(([, value]) => value !== undefined));

let cached: Config | undefined;

export function config(): Config {
  return (cached ??= readConfig(process.env));
}

/** Building the site reads its shops and items, but needs no secrets: only then may the other settings be missing. */
export function databaseUrl(): string {
  if (process.env.NEXT_PHASE === "phase-production-build") return process.env.DATABASE_URL || LOCAL.DATABASE_URL;
  return config().DATABASE_URL;
}

/** Choosing a sample person instead of signing in: only in development, on this computer. */
export function demoSignInAllowed(): boolean {
  return process.env.NODE_ENV !== "production" && isLocalSite(config().SITE_URL);
}
