import { parseSetCookieHeader } from "better-auth/cookies";
import { SESSION } from "./engine";

// Account functions get the visitor's browser as this small object, so they don't depend on Next.js.

export interface BrowserCookie {
  name: string;
  value: string;
  maxAge?: number;
  path?: string;
  httpOnly?: boolean;
  secure?: boolean;
  sameSite?: "strict" | "lax" | "none";
}

export interface Browser {
  /** The request's headers. After a sign-in changed the cookies, they must include the new ones. */
  headers(): Promise<Headers>;
  setCookies(cookies: BrowserCookie[]): Promise<void>;
}

/** Better Auth lets the session cookie end after 7 days, also when it is in use. The server decides that instead. */
export const cookieLines = (response: Headers) =>
  response
    .getSetCookie()
    .map((line) =>
      line.includes("session_token=") ? line.replace(`Max-Age=${SESSION.idle}`, `Max-Age=${SESSION.total}`) : line,
    );

/** Passes on the cookies Better Auth answered with. */
export async function keepCookies(browser: Browser, response: Headers): Promise<void> {
  const cookies = cookieLines(response).flatMap((line) =>
    [...parseSetCookieHeader(line)].map(([name, c]) => ({
      name,
      value: decodeURIComponent(c.value),
      maxAge: c["max-age"] === undefined ? undefined : Number(c["max-age"]),
      path: c.path,
      httpOnly: c.httponly,
      secure: c.secure,
      sameSite: c.samesite,
    })),
  );
  if (cookies.length) await browser.setCookies(cookies);
}
