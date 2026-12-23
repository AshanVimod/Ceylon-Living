import "server-only";
import { readsTooMuch } from "@ceyliving/backend/limits";

/** Stops programs that copy the catalogue at high speed. People never come near this limit. */
export function refuseTooManyReads(headers: Headers): Response | undefined {
  if (!readsTooMuch(headers)) return undefined;
  return Response.json(
    { error: "Too many requests. Try again in a minute." },
    { status: 429, headers: { "Retry-After": "60" } },
  );
}
