import { config } from "../config";
import { VISITOR_HEADER, visitorStandIn } from "../security/visitor-address";
import { cookieLines } from "./browser";
import { engine } from "./engine";

// The only account addresses a browser may call directly: the links in our emails, and passkeys, which need the
// browser. Everything else Better Auth offers is closed here; the site's forms use the functions in index.ts.

const OPEN = {
  GET: [/^\/verify-email$/, /^\/reset-password\/[^/]+$/, /^\/passkey\/generate-(register|authenticate)-options$/],
  POST: [/^\/passkey\/verify-(registration|authentication)$/],
};
const MAX_BODY = 100_000;

const refuse = (status: number) => new Response(null, { status });

export async function handleAuthRequest(request: Request): Promise<Response> {
  const { pathname, search, searchParams } = new URL(request.url);
  const path = pathname.replace(/^\/api\/auth/, "");
  if (!OPEN[request.method as keyof typeof OPEN]?.some((open) => open.test(path))) return refuse(404);

  // A link may only lead back to our own site.
  for (const [name, value] of searchParams)
    if (/url$/i.test(name) && URL.parse(value, config().SITE_URL)?.origin !== config().SITE_URL) return refuse(400);

  const headers = new Headers(request.headers);
  const visitor = visitorStandIn(headers);
  for (const name of ["x-forwarded-for", "x-forwarded-host", "x-forwarded-proto", VISITOR_HEADER]) headers.delete(name);
  if (visitor) headers.set(VISITOR_HEADER, visitor);

  let body: ArrayBuffer | undefined;
  if (request.method === "POST") {
    // Browsers always say which site a POST comes from. Only our own may.
    if (headers.get("origin") !== config().SITE_URL) return refuse(403);
    if (Number(headers.get("content-length") ?? Infinity) > MAX_BODY) return refuse(413);
    body = await request.arrayBuffer();
  }
  // The address is built from our own setting, never from the Host header a visitor sends.
  const answer = await engine().handler(
    new Request(`${config().SITE_URL}/api/auth${path}${search}`, { method: request.method, headers, body }),
  );
  const answerHeaders = new Headers(answer.headers);
  answerHeaders.delete("set-cookie");
  for (const line of cookieLines(answer.headers)) answerHeaders.append("set-cookie", line);
  answerHeaders.set("cache-control", "no-store");
  return new Response(answer.body, { status: answer.status, headers: answerHeaders });
}
