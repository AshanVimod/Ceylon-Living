import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { testDatabase } from "../test/create-database";
import { useTestDatabase } from "../test/helpers";
import { makeBackup, newBackupKeys, restoreBackup } from "./backup";
import { database } from "./database/client";

useTestDatabase({ marketplace: true });

const group = process.env.VITEST_POOL_ID ?? "1";
const source = testDatabase(group).owner;
const target = Object.assign(new URL(source), { pathname: `/ceyliving_restore_${group}` }).toString();
const folder = fs.mkdtempSync(path.join(os.tmpdir(), "ceyliving-backup-"));
const file = path.join(folder, "test.backup");
const keys = newBackupKeys();

async function as<T>(url: string, work: (client: Client) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString: url });
  await client.connect();
  return work(client).finally(() => client.end());
}
const name = new URL(target).pathname.slice(1);
const dropTarget = () => as(source, (c) => c.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`));

beforeAll(async () => {
  await dropTarget();
  await as(source, (c) => c.query(`CREATE DATABASE ${name}`));
});
afterAll(async () => {
  await dropTarget();
  fs.rmSync(folder, { recursive: true });
});

/** Every table with a fingerprint of all its rows. */
const contents = (url: string) =>
  as(url, async (client) => {
    const { rows } = await client.query<{ name: string }>(
      "SELECT tablename AS name FROM pg_tables WHERE schemaname = 'public' ORDER BY 1",
    );
    const result: Record<string, unknown> = {};
    for (const table of rows)
      result[table.name] = (
        await client.query(
          `SELECT count(*), md5(coalesce(string_agg(t::text, '|' ORDER BY t::text), '')) FROM "${table.name}" t`,
        )
      ).rows[0];
    return result;
  });

describe("a backup", () => {
  it("brings everything back into an empty database, and shows nothing to someone without the key", async () => {
    await makeBackup(source, keys.publicKey, file);
    expect(fs.readdirSync(folder)).toEqual(["test.backup"]);
    const bytes = fs.readFileSync(file);
    for (const secret of ["PGDMP", "users", "@example"]) expect(bytes.includes(secret)).toBe(false);
    await expect(restoreBackup(file, newBackupKeys().privateKey, target)).rejects.toThrow();

    const before = await contents(source);
    await restoreBackup(file, keys.privateKey, target);
    expect(await contents(target)).toEqual(before);
    expect(Object.keys(before).length).toBeGreaterThan(20);
    expect(await database().order.count()).toBeGreaterThan(0);

    // The website's user still can't change the tables or the audit log there.
    const website = Object.assign(new URL(testDatabase(group).website), { pathname: `/${name}` }).toString();
    await expect(as(website, (c) => c.query("DELETE FROM audit_log"))).rejects.toThrow(/permission denied/);
    expect((await as(website, (c) => c.query("SELECT id FROM orders"))).rowCount).toBeGreaterThan(0);
  });

  it("is refused when anything in it was changed, before the database is touched", async () => {
    await makeBackup(source, keys.publicKey, file);
    const bytes = fs.readFileSync(file);
    bytes[Math.floor(bytes.length / 2)]! ^= 1;
    fs.writeFileSync(file, bytes);
    await expect(restoreBackup(file, keys.privateKey, target)).rejects.toThrow("damaged");
  });

  it("leaves no file behind when the database can't be read", async () => {
    const wrong = Object.assign(new URL(source), { pathname: "/not_there" }).toString();
    const other = path.join(folder, "other.backup");
    await expect(makeBackup(wrong, keys.publicKey, other)).rejects.toThrow();
    expect(fs.readdirSync(folder)).not.toContain("other.backup.part");
    expect(fs.existsSync(other)).toBe(false);
  });
});
