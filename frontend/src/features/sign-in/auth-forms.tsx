"use client";

import Link from "next/link";
import { ActionForm, FormInput } from "@/components/forms/action-form";
import { accountsComeLaterAction } from "@/services/session-actions";

// The design of the sign-in forms. They answer that email accounts come later: the backend adds real sign-in.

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

export function SignInForm({ next, signedInAs }: { next: string; signedInAs?: string }) {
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
      {signedInAs ? (
        <p role="status" className="-mt-4 mb-6 rounded-md bg-sage px-4 py-3 text-sm">
          You’re signed in as {signedInAs}.{" "}
          <Link href={next} className={link}>
            Continue
          </Link>
        </p>
      ) : null}
      <ActionForm action={accountsComeLaterAction} submitLabel="Sign in" pendingLabel="Signing in…">
        <FormInput label="Email" name="email" type="email" autoComplete="email" required />
        <FormInput label="Password" name="password" type="password" autoComplete="current-password" required />
        <p className="text-right text-sm">
          <Link href="/forgot-password" className={link}>
            Forgot your password?
          </Link>
        </p>
      </ActionForm>
    </AuthShell>
  );
}

export function RegisterForm({ seller, next }: { seller: boolean; next: string }) {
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
        action={accountsComeLaterAction}
        submitLabel={seller ? "Create account and continue" : "Create account"}
        pendingLabel="Creating…"
        resetOnSuccess
        needsScript
      >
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
          helper="At least 10 characters."
        />
      </ActionForm>
    </AuthShell>
  );
}

export function ForgotPasswordForm() {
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
        action={accountsComeLaterAction}
        submitLabel="Send the link"
        pendingLabel="Sending…"
        resetOnSuccess
        needsScript
      >
        <FormInput label="Email" name="email" type="email" autoComplete="email" required />
      </ActionForm>
    </AuthShell>
  );
}

export function ResetPasswordForm() {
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
      <ActionForm action={accountsComeLaterAction} submitLabel="Save new password" pendingLabel="Saving…">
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
