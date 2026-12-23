import {
  constants,
  createCipheriv,
  createDecipheriv,
  generateKeyPairSync,
  privateDecrypt,
  publicEncrypt,
  randomBytes,
} from "node:crypto";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import { open, rename, rm } from "node:fs/promises";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { LOCAL } from "./config";

// Encrypted copies of the whole database: people, orders and photos. A copy is locked with a public key, so the
// server that makes copies can't open them; the private key is kept somewhere else.
// The file holds: MAGIC, the locked file key (384 bytes), an iv (12), the encrypted dump, and a seal (16) that shows
// any change to the file.

const MAGIC = Buffer.from("CEYLIVING-BACKUP-1\n");
const [LOCKED_KEY, IV, SEAL] = [384, 12, 16];
const HEAD = MAGIC.length + LOCKED_KEY + IV;
const PADDING = { padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" };

export function newBackupKeys(): { publicKey: string; privateKey: string } {
  const pair = generateKeyPairSync("rsa", { modulusLength: 3072 });
  return {
    publicKey: pair.publicKey.export({ type: "spki", format: "der" }).toString("base64"),
    privateKey: pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
  };
}

/** Starts a PostgreSQL program. For the database of this computer, the one inside its Docker container is used. */
function postgres(program: "pg_dump" | "pg_restore", args: string[], databaseUrl: string, stdio: "in" | "out") {
  const url = new URL(databaseUrl);
  const local = url.host === new URL(LOCAL.DATABASE_OWNER_URL).host;
  // The password goes through the environment: other programs can read the arguments of a command.
  const login = {
    PGHOST: local ? "127.0.0.1" : url.hostname,
    PGPORT: local ? "5432" : url.port || "5432",
    PGUSER: decodeURIComponent(url.username),
    PGPASSWORD: decodeURIComponent(url.password),
    PGDATABASE: url.pathname.slice(1),
    PGSSLMODE: local ? "disable" : (url.searchParams.get("sslmode") ?? "require"),
  };
  const compose = path.resolve(import.meta.dirname, "../docker-compose.yml");
  const inside = ["compose", "-f", compose, "exec", "-T", ...Object.keys(login).flatMap((name) => ["-e", name])];
  return spawn(local ? "docker" : program, local ? [...inside, "postgres", program, ...args] : args, {
    env: { ...process.env, ...login },
    stdio: [stdio === "in" ? "pipe" : "ignore", stdio === "out" ? "pipe" : "ignore", "inherit"],
  });
}

const finished = (child: ChildProcess, name: string) =>
  new Promise<void>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code) => (code === 0 ? resolve() : reject(new Error(`${name} stopped with code ${code}`))));
  });

/** Writes an encrypted copy. The file only gets its real name when it is complete. */
export async function makeBackup(databaseUrl: string, publicKey: string, file: string): Promise<void> {
  const key = randomBytes(32);
  const iv = randomBytes(IV);
  const spki = { key: Buffer.from(publicKey, "base64"), type: "spki", format: "der" } as const;
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const unfinished = `${file}.part`;
  const out = fs.createWriteStream(unfinished, { mode: 0o600 });
  try {
    out.write(Buffer.concat([MAGIC, publicEncrypt({ ...spki, ...PADDING }, key), iv]));
    const dump = postgres("pg_dump", ["--format=custom"], databaseUrl, "out");
    await Promise.all([finished(dump, "pg_dump"), pipeline(dump.stdout!, cipher, out, { end: false })]);
    await new Promise<void>((resolve, reject) =>
      out.end(cipher.getAuthTag(), (error?: Error | null) => (error ? reject(error) : resolve())),
    );
    await rename(unfinished, file);
  } catch (error) {
    out.destroy();
    await rm(unfinished, { force: true });
    throw error;
  }
}

async function openBackup(file: string, privateKey: string) {
  const handle = await open(file);
  try {
    const { size } = await handle.stat();
    const head = Buffer.alloc(HEAD);
    const seal = Buffer.alloc(SEAL);
    await handle.read(head, 0, HEAD, 0);
    await handle.read(seal, 0, SEAL, Math.max(0, size - SEAL));
    if (size <= HEAD + SEAL || !head.subarray(0, MAGIC.length).equals(MAGIC)) throw new Error("This is not a backup.");
    const locked = head.subarray(MAGIC.length, MAGIC.length + LOCKED_KEY);
    const key = privateDecrypt({ key: privateKey, ...PADDING }, locked);
    return () => ({
      encrypted: fs.createReadStream(file, { start: HEAD, end: size - SEAL - 1 }),
      cipher: createDecipheriv("aes-256-gcm", key, head.subarray(-IV), { authTagLength: SEAL }).setAuthTag(seal),
    });
  } finally {
    await handle.close();
  }
}

/** Puts a copy into an empty database. The whole file is checked first, so a damaged one changes nothing. */
export async function restoreBackup(file: string, privateKey: string, databaseUrl: string): Promise<void> {
  const read = await openBackup(file, privateKey);
  const check = read();
  await pipeline(check.encrypted, check.cipher, async (parts) => {
    for await (const part of parts) void part;
  }).catch(() => {
    throw new Error("The backup is damaged or was changed.");
  });
  const { encrypted, cipher } = read();
  const args = ["--exit-on-error", "--single-transaction", `--dbname=${new URL(databaseUrl).pathname.slice(1)}`];
  const restore = postgres("pg_restore", args, databaseUrl, "in");
  await Promise.all([finished(restore, "pg_restore"), pipeline(encrypted, cipher, restore.stdin!)]);
}
