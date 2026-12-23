"use client";

import { useState } from "react";
import { passkeys } from "@/lib/passkeys";
import { useHydrated } from "@/lib/use-hydrated";

/** Signs in with a passkey in the browser (WebAuthn), then goes on to `next`, a path the server checked. */
export function PasskeySignIn({ next, label = "Sign in with a passkey" }: { next: string; label?: string }) {
  const hydrated = useHydrated();
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  async function signIn() {
    setBusy(true);
    setProblem(undefined);
    const { error } = await passkeys.signIn.passkey();
    if (error) {
      setBusy(false);
      // Closing the browser's passkey window isn't a problem worth a message.
      if (!("code" in error) || error.code !== "AUTH_CANCELLED") {
        setProblem("That passkey didn’t work. Try again, or sign in with your email and password.");
      }
      return;
    }
    window.location.assign(next); // a full load, so every page part sees the new session
  }
  return (
    <div className="mt-6">
      <button
        type="button"
        onClick={signIn}
        disabled={!hydrated || busy}
        className="inline-flex h-12 w-full items-center justify-center rounded-full border border-ink/25 px-7 font-semibold transition-colors hover:border-ink disabled:opacity-60"
      >
        {busy ? "Waiting for your passkey…" : label}
      </button>
      {problem ? (
        <p role="alert" className="mt-3 rounded-md bg-lacquer/10 px-4 py-3 text-sm text-lacquer">
          {problem}
        </p>
      ) : null}
    </div>
  );
}
