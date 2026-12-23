import { demoSignInAllowed } from "../config";
import { database } from "../database/client";
import { keepCookies, type Browser } from "./browser";
import { engine, SESSION } from "./engine";
import { findPerson, type Person } from "./people";

/** Set for a seller or admin who signed in without a second step. Their areas stay closed until they use one. */
export type SignedInPerson = Person & { needsTwoStep?: boolean };

/** Who is signed in, with their role and restrictions as they are now, or null. */
export async function signedInPerson(browser: Browser): Promise<SignedInPerson | null> {
  const headers = await browser.headers();
  // Read without extending it, so the limits below see when the session was last used.
  const found = await engine().api.getSession({ headers, query: { disableRefresh: true } });
  if (!found) return null;
  const session = found.session as typeof found.session & { twoStep?: boolean | null };
  const person = await findPerson(found.user.id);
  if (!person || person.deletedAt) return null;

  const now = Date.now();
  const seconds = (since: Date) => (now - new Date(since).getTime()) / 1000;
  const admin = person.role === "ADMIN";
  const tooOld = seconds(session.createdAt) > (admin ? SESSION.adminTotal : SESSION.total);
  if (tooOld || seconds(session.updatedAt) > (admin ? SESSION.adminIdle : SESSION.idle)) {
    await database().session.deleteMany({ where: { token: session.token } });
    return null;
  }
  if (seconds(session.updatedAt) >= SESSION.refresh)
    await engine()
      .api.getSession({ headers })
      .catch(() => null); // it ended between the two reads: the next request notices

  return person.role !== "CUSTOMER" && !session.twoStep ? { ...person, needsTwoStep: true } : person;
}

export async function signOut(browser: Browser): Promise<void> {
  const result = await engine()
    .api.signOut({ headers: await browser.headers(), returnHeaders: true })
    .catch(() => undefined); // already signed out
  if (result) await keepCookies(browser, result.headers);
}

/** Ends every session of the person, this one included. */
export async function signOutEverywhere(browser: Browser): Promise<void> {
  await engine()
    .api.revokeSessions({ headers: await browser.headers() })
    .catch(() => undefined);
  await signOut(browser);
}

/** Development only: views the site as one of the sample people. False when it isn't allowed. */
export async function signInAsSample(browser: Browser, userId: string): Promise<boolean> {
  const api = engine().api as {
    signInAsSample?: (input: { body: { userId: string }; headers: Headers; returnHeaders: true }) => Promise<{
      headers: Headers;
    }>;
  };
  if (!demoSignInAllowed() || !api.signInAsSample) return false;
  try {
    const { headers } = await api.signInAsSample({
      body: { userId },
      headers: await browser.headers(),
      returnHeaders: true,
    });
    await keepCookies(browser, headers);
    return true;
  } catch {
    return false; // for example before `npm run setup`
  }
}
