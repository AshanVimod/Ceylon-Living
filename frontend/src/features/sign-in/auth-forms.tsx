"use client";

import Link from "next/link";
import { useState } from "react";
import { ActionForm, FormInput } from "@/components/forms/action-form";
import { PasskeySignIn } from "@/components/forms/passkey-sign-in";
import { PersonCheck } from "@/components/forms/person-check";
import {
  forgotPasswordAction,
  registerAction,
  resetPasswordAction,
  signInAction,
  verifyTwoStepAction,
} from "@/services/session-actions";

// Messages never say whether an email has an account. The backend decides everything.

function AuthShell({ title, children, footer }: { title: string; children: React.ReactNode; footer: React.ReactNode }) {
  return (
    <div className="mx-auto max-w-md">
      <h1 className="text-[2.4rem]">{title}</h1>
      <div className="mt-8">{children}</div>
      <div className="mt-8 border-t border-line pt-6 text-ink-soft">{footer}</div>
    </div>
  );
}

const link = "font-semibold text-forest underline underline-offset-4";

export function SignInForm({
  next,
  signedInAs,
  notice,
  checkKey,
}: {
  next: string;
  signedInAs?: string;
  notice?: string;
  /** Missing only in the instant placeholder, before the page knows its settings. */
  checkKey?: string;
}) {
  return (
    <AuthShell
      title="Sign in"
      footer={
        <p>
          New to CeyLiving?{" "}
          <Link href={`/register?next=${encodeURIComponent(next)}`} className={link}>
            Create an account
          </Link>
        </p>
      }
    >
      {notice ? (
        <p role="status" className="-mt-4 mb-6 rounded-md bg-sage px-4 py-3 text-sm">
          {notice}
        </p>
      ) : null}
      {signedInAs ? (
        <p role="status" className="-mt-4 mb-6 rounded-md bg-sage px-4 py-3 text-sm">
          You’re signed in as {signedInAs}.{" "}
          <Link href={next} className={link}>
            Continue
          </Link>
        </p>
      ) : null}
      <ActionForm action={signInAction} submitLabel="Sign in" pendingLabel="Signing in…">
        <input type="hidden" name="next" value={next} />
        <FormInput label="Email" name="email" type="email" autoComplete="email" required />
        <FormInput label="Password" name="password" type="password" autoComplete="current-password" required />
        <p className="text-right text-sm">
          <Link href="/forgot-password" className={link}>
            Forgot your password?
          </Link>
        </p>
        {/* Appears after 3 failed attempts; the server decides. */}
        {checkKey ? <PersonCheck siteKey={checkKey} /> : null}
      </ActionForm>
      <PasskeySignIn next={next} />
    </AuthShell>
  );
}

export function RegisterForm({ seller, next, checkKey }: { seller: boolean; next: string; checkKey: string }) {
  const signInHref = `/signin?next=${encodeURIComponent(next)}`;
  return (
    <AuthShell
      title={seller ? "Create an account to open a shop" : "Create an account"}
      footer={
        <p>
          Already have an account?{" "}
          <Link href={signInHref} className={link}>
            Sign in{seller ? " and continue your application" : ""}
          </Link>
        </p>
      }
    >
      {seller ? (
        <p className="-mt-4 mb-6 text-ink-soft">
          Start with an account. After you confirm your email, you’ll tell us about your work on the application form,
          and we’ll review your shop, usually within five working days.
        </p>
      ) : null}
      <ActionForm
        action={registerAction}
        submitLabel={seller ? "Create account and continue" : "Create account"}
        pendingLabel="Creating…"
        resetOnSuccess
        needsScript
      >
        <input type="hidden" name="next" value={next} />
        <FormInput label="Full name" name="name" autoComplete="name" required maxLength={80} />
        <FormInput label="Email" name="email" type="email" autoComplete="email" required />
        <FormInput
          label="Password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          maxLength={128}
          required
          helper="At least 10 characters. We check it isn’t one that has leaked in a data breach."
        />
        <PersonCheck siteKey={checkKey} always />
      </ActionForm>
    </AuthShell>
  );
}

export function ForgotPasswordForm({ checkKey }: { checkKey: string }) {
  return (
    <AuthShell
      title="Forgot your password?"
      footer={
        <p>
          Remembered it?{" "}
          <Link href="/signin" className={link}>
            Sign in
          </Link>
        </p>
      }
    >
      <p className="-mt-4 mb-6 text-ink-soft">
        Enter the email you signed up with. If it has an account, we’ll send a link to choose a new password.
      </p>
      <ActionForm
        action={forgotPasswordAction}
        submitLabel="Send the link"
        pendingLabel="Sending…"
        resetOnSuccess
        needsScript
      >
        <FormInput label="Email" name="email" type="email" autoComplete="email" required />
        <PersonCheck siteKey={checkKey} always />
      </ActionForm>
    </AuthShell>
  );
}

export function ResetPasswordForm({ token }: { token: string }) {
  return (
    <AuthShell
      title="Choose a new password"
      footer={
        <p>
          Link not working?{" "}
          <Link href="/forgot-password" className={link}>
            Ask for a new one
          </Link>
        </p>
      }
    >
      <ActionForm action={resetPasswordAction} submitLabel="Save new password" pendingLabel="Saving…">
        <input type="hidden" name="token" value={token} />
        <FormInput
          label="New password"
          name="password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          maxLength={128}
          required
          helper="At least 10 characters. Saving it signs you out on every device."
        />
      </ActionForm>
    </AuthShell>
  );
}

/** The second step at sign-in, a code from the authenticator app or one of the recovery codes. */
export function TwoStepSignInForm({ next }: { next: string }) {
  const [method, setMethod] = useState<"app" | "recovery">("app");
  return (
    <AuthShell
      title="Enter your code"
      footer={
        <p>
          Not you, or took too long?{" "}
          <Link href={`/signin?next=${encodeURIComponent(next)}`} className={link}>
            Sign in again
          </Link>
        </p>
      }
    >
      <p className="-mt-4 mb-6 text-ink-soft">
        {method === "app"
          ? "Open your authenticator app and enter the 6-digit code for CeyLiving."
          : "Enter one of the recovery codes you saved when you set up two-step sign-in. Each one works once."}
      </p>
      <ActionForm key={method} action={verifyTwoStepAction} submitLabel="Continue" pendingLabel="Checking…">
        <input type="hidden" name="method" value={method} />
        <input type="hidden" name="next" value={next} />
        {method === "app" ? (
          <FormInput
            label="Code from your app"
            name="code"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9 ]*"
            maxLength={7}
            required
            autoFocus
          />
        ) : (
          <FormInput label="Recovery code" name="code" autoComplete="off" spellCheck={false} maxLength={11} required />
        )}
      </ActionForm>
      <button
        type="button"
        onClick={() => setMethod(method === "app" ? "recovery" : "app")}
        className={`mt-6 text-sm ${link}`}
      >
        {method === "app" ? "Lost your phone? Use a recovery code" : "Use the code from your app instead"}
      </button>
    </AuthShell>
  );
}
