import { createHmac } from "node:crypto";
import { isIPv4, isIPv6 } from "node:net";
import { config } from "../config";

// Limits on repeated attempts need to tell visitors apart. Their network address is only used as a keyed hash:
// the same visitor gives the same value, and the address itself is never stored.

/** The header Better Auth reads. Only handleAuthRequest sets it; a visitor's own copy is removed. */
export const VISITOR_HEADER = "x-ceyliving-visitor";

/**
 * The visitor's address. Every proxy adds the address it saw to the end of X-Forwarded-For, and a visitor can write
 * anything at the start, so it is read from the end: with one proxy, the last entry.
 */
export function visitorAddress(headers: Headers, proxies = config().TRUSTED_PROXIES): string | null {
  const entries = (headers.get("x-forwarded-for") ?? "").split(",").map((entry) => entry.trim());
  return normalAddress(entries.at(-proxies) ?? "");
}

/** Without a port (Azure adds one). IPv6 is cut to its network: one home or phone has billions of addresses. */
export function normalAddress(entry: string): string | null {
  const address = entry.replace(/^\[(.+)\](:\d+)?$/, "$1").replace(/^(\d+\.\d+\.\d+\.\d+):\d+$/, "$1");
  const mapped = address.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/i)?.[1];
  if (isIPv4(mapped ?? address)) return mapped ?? address;
  if (!isIPv6(address)) return null;
  const [start = "", end] = new URL(`http://[${address}]`).hostname.slice(1, -1).split("::");
  const left = start ? start.split(":") : [];
  const right = end ? end.split(":") : [];
  const all = [...left, ...Array<string>(8 - left.length - right.length).fill("0"), ...right];
  return `${all.slice(0, 4).join(":")}::`;
}

function hash(label: string, headers: Headers): string | null {
  const address = visitorAddress(headers);
  return address && createHmac("sha256", config().VISITOR_HASH_KEY).update(`${label}:${address}`).digest("hex");
}

/** For our own limits. Visitors without a readable address share one key. */
export const visitorKey = (headers: Headers) => hash("visitor", headers)?.slice(0, 32) ?? "unknown";

/** Better Auth only accepts an address, so it gets the hash in the shape of a private IPv6 address. */
export function visitorStandIn(headers: Headers): string | null {
  const hex = hash("stand-in", headers);
  return hex && `fd${hex.slice(0, 2)}:${hex.slice(2, 6)}:${hex.slice(6, 10)}:${hex.slice(10, 14)}::`;
}
