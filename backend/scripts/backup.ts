import fs from "node:fs";
import path from "node:path";
import { makeBackup, newBackupKeys, restoreBackup } from "../src/backup";
import { LOCAL } from "../src/config";
import { loadEnvFile } from "../src/env-file";

// npm run backup -w backend -- keys                 makes the two keys, once
// npm run backup -w backend                         makes a copy, and removes copies older than 30 days
// npm run backup -w backend -- restore <file> <private key file> <address of an empty database>

const KEEP_DAYS = 30;
const NAME = /^ceyliving-[\dTZ-]+\.backup$/;

loadEnvFile();
const [command = "make", ...args] = process.argv.slice(2);
const ownerUrl = process.env.DATABASE_OWNER_URL || LOCAL.DATABASE_OWNER_URL;
const root = path.resolve(import.meta.dirname, "../..");

if (command === "keys") {
  const { publicKey, privateKey } = newBackupKeys();
  const file = path.join(root, "backup-private-key.pem");
  fs.writeFileSync(file, privateKey, { mode: 0o600, flag: "wx" }); // never over an older key
  console.log(`Put this line in .env:\n\nBACKUP_PUBLIC_KEY=${publicKey}\n`);
  console.log(`Move ${file} to a safe place away from the server. Without it no backup can be opened.`);
} else if (command === "make") {
  const publicKey = process.env.BACKUP_PUBLIC_KEY;
  if (!publicKey) throw new Error("BACKUP_PUBLIC_KEY is missing. Run: npm run backup -w backend -- keys");
  const folder = path.resolve(root, process.env.BACKUP_FOLDER || "backups");
  fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, `ceyliving-${new Date().toISOString().slice(0, 19).replaceAll(":", "-")}Z.backup`);
  await makeBackup(ownerUrl, publicKey, file);
  console.log(`Saved ${file} (${Math.ceil(fs.statSync(file).size / 1024)} KB)`);
  for (const name of fs.readdirSync(folder).filter((n) => NAME.test(n))) {
    const old = path.join(folder, name);
    if (fs.statSync(old).mtimeMs < Date.now() - KEEP_DAYS * 86_400_000) fs.rmSync(old);
  }
} else if (command === "restore" && args.length === 3) {
  const [file, keyFile, target] = args as [string, string, string];
  await restoreBackup(path.resolve(root, file), fs.readFileSync(path.resolve(root, keyFile), "utf8"), target);
  console.log("Restored.");
} else {
  console.error("Use: backup [keys | restore <file> <private key file> <address of an empty database>]");
  process.exitCode = 1;
}
