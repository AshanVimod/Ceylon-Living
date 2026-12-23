import fs from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { makeBackup } from "../backup";

// Once a day, an encrypted copy of the database goes to Azure Storage. The worker signs in as itself (a "managed
// identity"), so there is no storage password. Azure refuses to change or delete a copy for 30 days, whoever asks.

const HOUR_UTC = 20; // 1:30 at night in Sri Lanka
const API_VERSION = "2023-11-03";

/** The copy that should exist by now. */
export function backupName(now: Date): string {
  const due = new Date(now.getTime() - HOUR_UTC * 3_600_000);
  return `ceyliving-${due.toISOString().slice(0, 10)}.backup`;
}

async function storageToken(): Promise<string> {
  const { IDENTITY_ENDPOINT, IDENTITY_HEADER } = process.env;
  if (!IDENTITY_ENDPOINT || !IDENTITY_HEADER) throw new Error("This server has no managed identity");
  const url = `${IDENTITY_ENDPOINT}?resource=https://storage.azure.com/&api-version=2019-08-01`;
  const response = await fetch(url, { headers: { "X-IDENTITY-HEADER": IDENTITY_HEADER } });
  if (!response.ok) throw new Error(`No access to the storage: ${response.status}`);
  return ((await response.json()) as { access_token: string }).access_token;
}

/** Makes today's copy if it isn't there yet. Returns its name, or nothing when it was already there. */
export async function dailyBackup(
  { ownerUrl, publicKey, storageUrl }: { ownerUrl: string; publicKey: string; storageUrl: string },
  now = new Date(),
): Promise<string | undefined> {
  const name = backupName(now);
  const url = `${storageUrl.replace(/\/$/, "")}/${name}`;
  const headers = { Authorization: `Bearer ${await storageToken()}`, "x-ms-version": API_VERSION };
  const found = await fetch(url, { method: "HEAD", headers });
  if (found.ok) return undefined;
  if (found.status !== 404) throw new Error(`The storage answered ${found.status}`);

  const folder = await mkdtemp(path.join(os.tmpdir(), "backup-"));
  try {
    const file = path.join(folder, name);
    await makeBackup(ownerUrl, publicKey, file);
    const saved = await fetch(url, {
      method: "PUT",
      headers: { ...headers, "x-ms-blob-type": "BlockBlob", "If-None-Match": "*" },
      body: await fs.openAsBlob(file),
    });
    if (!saved.ok) throw new Error(`The storage refused the backup: ${saved.status}`);
    return name;
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
}
