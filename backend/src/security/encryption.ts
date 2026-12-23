import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { config } from "../config";

// Encrypts single values before they are saved (AES-256-GCM), so the database or a backup alone doesn't show them.
// A saved value is "key id.iv.text and seal". `place` says where it belongs, for example which shop: a value copied
// to another place can't be opened.

const ALGORITHM = "aes-256-gcm";
const SEAL_BYTES = 16;

const keys = () =>
  config().BANK_DETAILS_KEY.map((text) => {
    const bytes = Buffer.from(text, "base64");
    return { id: createHash("sha256").update("key-id:").update(bytes).digest("hex").slice(0, 12), bytes };
  });

export function encrypt(text: string, place: string): string {
  const key = keys()[0]!;
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, key.bytes, iv).setAAD(Buffer.from(place));
  const sealed = Buffer.concat([cipher.update(text, "utf8"), cipher.final(), cipher.getAuthTag()]);
  return [key.id, iv.toString("base64url"), sealed.toString("base64url")].join(".");
}

export function decrypt(saved: string, place: string): string {
  const [id, iv = "", text = ""] = saved.split(".");
  const key = keys().find((k) => k.id === id);
  if (!key) throw new Error("No key in BANK_DETAILS_KEY opens this value");
  const sealed = Buffer.from(text, "base64url");
  const cipher = createDecipheriv(ALGORITHM, key.bytes, Buffer.from(iv, "base64url"), { authTagLength: SEAL_BYTES })
    .setAAD(Buffer.from(place))
    .setAuthTag(sealed.subarray(-SEAL_BYTES));
  return Buffer.concat([cipher.update(sealed.subarray(0, -SEAL_BYTES)), cipher.final()]).toString("utf8");
}

/** True when the value was encrypted with an older key. */
export const usesOldKey = (saved: string) => saved.split(".")[0] !== keys()[0]!.id;
