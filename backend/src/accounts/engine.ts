import { createHmac } from "node:crypto";
import { passkey } from "@better-auth/passkey";
import { betterAuth } from "better-auth";
import { prismaAdapter } from "better-auth/adapters/prisma";
import { APIError, createAuthEndpoint, createAuthMiddleware, getSessionFromCtx, isAPIError } from "better-auth/api";
import { setSessionCookie } from "better-auth/cookies";
import { haveIBeenPwned } from "better-auth/plugins/haveibeenpwned";
import { twoFactor } from "better-auth/plugins/two-factor";
import { z } from "zod";
import { config, demoSignInAllowed } from "../config";
import { database, newId, type Database } from "../database/client";
import { queueEmail } from "../email/outbox";
import { VISITOR_HEADER } from "../security/visitor-address";

// Better Auth, set up for CeyLiving. It keeps passwords, sessions, email links, authenticator apps and passkeys.
// Nothing outside src/accounts uses it: the rest of the site calls the functions in index.ts.

const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** In seconds. A session ends after `idle` without use, and `total` after signing in, however often it is used. */
export const SESSION = {
  idle: 7 * DAY,
  total: 30 * DAY,
  adminIdle: 2 * HOUR,
  adminTotal: 12 * HOUR,
  /** Use is written down at most this often. */
  refresh: 15 * MINUTE,
};

const ID_PREFIX: Record<string, string> = {
  user: "user",
  session: "sess",
  account: "acct",
  verification: "verif",
  rateLimit: "rl",
  twoFactor: "tfa",
  passkey: "pkey",
};

/** Ways of signing in that count as two steps. A passkey does by itself: the device checks its owner. */
const TWO_STEP_PATHS = new Set([
  "/two-factor/verify-totp",
  "/two-factor/verify-backup-code",
  "/passkey/verify-authentication",
  "/sample/sign-in",
]);

/** Once an account has a second step, changing it needs a session opened with two steps. Otherwise someone who only
 *  knows the password could add their own passkey and get past it. */
const SECOND_STEP_SETTINGS = new Set([
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/generate-backup-codes",
  "/passkey/generate-register-options",
  "/passkey/verify-registration",
  "/passkey/delete-passkey",
  "/passkey/update-passkey",
]);

/** Recovery codes are stored as keyed hashes, never as the codes. What someone types is hashed and compared. */
const RECOVERY_HASH = /^rc1:[0-9a-f]{64}$/;
const hashRecoveryCode = (code: string, secret: string) =>
  `rc1:${createHmac("sha256", secret)
    .update(`recovery-code:${code.replace(/[\s-]/g, "")}`)
    .digest("hex")}`;

const recoveryCodeStore = (secret: string) => ({
  // Better Auth also calls this with the hashes that are left after a code was used.
  encrypt: async (list: string) =>
    JSON.stringify(
      (JSON.parse(list) as string[]).map((c) => (RECOVERY_HASH.test(c) ? c : hashRecoveryCode(c, secret))),
    ),
  decrypt: async (stored: string) => stored,
});

/** Signing in as a sample person, with a real session. Left out of a published site. */
const sampleSignIn = () => ({
  id: "ceyliving-sample-sign-in",
  endpoints: {
    signInAsSample: createAuthEndpoint(
      "/sample/sign-in",
      { method: "POST", body: z.object({ userId: z.string() }) },
      async (ctx) => {
        if (!demoSignInAllowed()) throw new APIError("NOT_FOUND");
        const user = await ctx.context.internalAdapter.findUserById(ctx.body.userId);
        if (!user) throw new APIError("NOT_FOUND");
        await setSessionCookie(ctx, { session: await ctx.context.internalAdapter.createSession(user.id), user });
        return ctx.json({ ok: true });
      },
    ),
  },
});

export async function hasSecondStep(userId: string): Promise<boolean> {
  const [app, key] = await Promise.all([
    database().twoFactor.findFirst({ where: { userId, verified: true }, select: { id: true } }),
    database().passkey.findFirst({ where: { userId }, select: { id: true } }),
  ]);
  return Boolean(app || key);
}

function create(db: Database) {
  const { SITE_URL, AUTH_SECRET: secret } = config();
  return betterAuth({
    appName: "CeyLiving",
    baseURL: SITE_URL,
    secret,
    database: prismaAdapter(db, { provider: "postgresql" }),
    telemetry: { enabled: false },
    user: {
      // `input: false`: nobody can choose their own role or restriction when signing up.
      additionalFields: {
        role: { type: "string", defaultValue: "CUSTOMER", input: false },
        postingRestriction: { type: "string", defaultValue: "NONE", input: false },
      },
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
      // No session until the email is confirmed. Signing up with a registered email looks the same as with a new one.
      requireEmailVerification: true,
      autoSignIn: false,
      revokeSessionsOnPasswordReset: true,
      resetPasswordTokenExpiresIn: HOUR,
      sendResetPassword: ({ user, url }) => queueEmail("auth.reset", user.id, { url }),
    },
    emailVerification: {
      sendOnSignUp: true,
      sendOnSignIn: true, // signing in before confirming sends a new link
      autoSignInAfterVerification: true,
      expiresIn: HOUR,
      sendVerificationEmail: ({ user, url }) => queueEmail("auth.verify", user.id, { url }),
    },
    session: {
      expiresIn: SESSION.idle,
      updateAge: SESSION.refresh,
      additionalFields: { twoStep: { type: "boolean", required: false, input: false } },
    },
    // For the few addresses open to browsers (see http.ts). The sign-in forms have their own limits (attempts.ts).
    rateLimit: {
      enabled: process.env.NODE_ENV !== "test",
      storage: "database",
      modelName: "rateLimit",
      window: MINUTE,
      max: 30,
    },
    advanced: {
      cookiePrefix: "ceyliving",
      useSecureCookies: SITE_URL.startsWith("https://"),
      ipAddress: { ipAddressHeaders: [VISITOR_HEADER] },
      database: { generateId: ({ model }) => newId(ID_PREFIX[model] ?? model) },
    },
    databaseHooks: {
      session: {
        create: {
          before: async (session, ctx) => {
            const user = await db.user.findUnique({ where: { id: session.userId } });
            if (!user || user.deletedAt) throw new APIError("FORBIDDEN", { message: "This account can’t sign in." });
            // Two steps just now, or a new session in place of one that had them (after a password change).
            const current = ctx?.context.session?.session as { userId?: string; twoStep?: boolean } | undefined;
            const twoStep =
              session.twoStep === true ||
              TWO_STEP_PATHS.has(ctx?.path ?? "") ||
              (current?.userId === session.userId && current.twoStep === true);
            return { data: { ...session, twoStep, ipAddress: null } };
          },
        },
      },
    },
    hooks: {
      before: createAuthMiddleware(async (ctx) => {
        // Every password sign-in asks for the second step: there is no "trust this device".
        if (ctx.path === "/two-factor/verify-backup-code" && typeof ctx.body?.code === "string")
          return { context: { body: { code: hashRecoveryCode(ctx.body.code, secret), trustDevice: false } } };
        if (ctx.path === "/two-factor/verify-totp") return { context: { body: { ...ctx.body, trustDevice: false } } };

        if (!SECOND_STEP_SETTINGS.has(ctx.path ?? "")) return;
        const signedIn = await getSessionFromCtx(ctx);
        if (!signedIn) return; // Better Auth refuses this itself
        const { twoStep } = signedIn.session as { twoStep?: boolean };
        if (!twoStep && (await hasSecondStep(signedIn.user.id)))
          throw new APIError("FORBIDDEN", {
            message: "Sign in with your passkey or authenticator code first, then try again.",
          });
        if (ctx.path === "/two-factor/disable" && (signedIn.user as { role?: string }).role !== "CUSTOMER")
          throw new APIError("FORBIDDEN", { message: "Sellers and admins can’t turn two-step sign-in off." });
      }),
      after: createAuthMiddleware(async (ctx) => {
        // A new second step signs the person out on their other devices.
        const before = ctx.context.session;
        if (!before?.session || ctx.context.returned instanceof Error) return;
        const appTurnedOn = ctx.path === "/two-factor/verify-totp" && ctx.context.newSession;
        if (!appTurnedOn && ctx.path !== "/passkey/verify-registration") return;
        const keep = ctx.context.newSession?.session.token ?? before.session.token;
        await db.session.deleteMany({ where: { userId: before.user.id, token: { not: keep } } });
      }),
    },
    plugins: [
      haveIBeenPwned({ customPasswordCompromisedMessage: "This password has appeared in a data breach." }),
      twoFactor({
        issuer: "CeyLiving",
        allowPasswordless: true, // the sample people have no password
        backupCodeOptions: { amount: 10, length: 10, storeBackupCodes: recoveryCodeStore(secret) },
      }),
      passkey({
        rpID: new URL(SITE_URL).hostname,
        rpName: "CeyLiving",
        origin: SITE_URL,
        authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
        authentication: {
          afterVerification: async ({ verification }) => {
            if (!verification.authenticationInfo.userVerified)
              throw new APIError("UNAUTHORIZED", { message: "Unlock the passkey with your PIN or fingerprint." });
          },
        },
      }),
      ...(process.env.NODE_ENV === "production" ? [] : [sampleSignIn()]),
    ],
  });
}

type Engine = ReturnType<typeof create>;
let made: { db: Database; engine: Engine } | undefined;

export function engine(): Engine {
  const db = database();
  if (made?.db !== db) made = { db, engine: create(db) };
  return made.engine;
}

/** Better Auth's name for what went wrong, for example INVALID_PASSWORD. */
export const errorCode = (error: unknown) => (isAPIError(error) ? (error.body?.code as string | undefined) : undefined);

export const isRefusal = isAPIError;
