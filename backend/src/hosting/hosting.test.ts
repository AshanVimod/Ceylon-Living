import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { testDatabase } from "../../test/create-database";
import { useTestDatabase } from "../../test/helpers";
import { newBackupKeys } from "../backup";
import { connect } from "../database/client";
import { backupName, dailyBackup } from "./cloud-backup";
import { addressForPrisma, databaseIsReady, prepareDatabase } from "./prepare-database";

useTestDatabase();
const { owner } = testDatabase(process.env.VITEST_POOL_ID ?? "1");

describe("getting the database ready", () => {
  it("refuses a weak or unusual password for the website before it touches anything", async () => {
    for (const login of ["ceyliving_app:short", `ceyliving_app:${"a".repeat(40)}'--`, `someone:${"a".repeat(40)}`])
      await expect(prepareDatabase(owner, `postgresql://${login}@x/y`)).rejects.toThrow(/DATABASE_URL needs/);
  });

  it("checks that the server is the real one, also in Prisma's own program", () => {
    const address = addressForPrisma("postgresql://o:p@db.example/x?sslmode=verify-full");
    expect(address).toBe("postgresql://o:p@db.example/x?sslmode=require&sslaccept=strict");
    expect(addressForPrisma(owner)).toBe(owner);
  });

  it("is done only when every change is in", async () => {
    const db = connect(owner);
    expect(await databaseIsReady(db)).toBe(true);
    const [last] = await db.$queryRaw<{ id: string; finished_at: Date }[]>`
      SELECT id, finished_at FROM _prisma_migrations ORDER BY migration_name DESC LIMIT 1`;
    await db.$executeRaw`UPDATE _prisma_migrations SET finished_at = NULL WHERE id = ${last!.id}`;
    expect(await databaseIsReady(db)).toBe(false);
    await db.$executeRaw`UPDATE _prisma_migrations SET finished_at = ${last!.finished_at} WHERE id = ${last!.id}`;
    await db.$disconnect();
  });
});

const realFetch = globalThis.fetch;

describe("the daily backup", () => {
  const files = new Map<string, Buffer>();
  let refuse = false;
  // Stands in for Azure: gives the worker its identity, and keeps files without ever replacing one.
  const azure = createServer(async (request, response) => {
    const { pathname } = new URL(request.url!, "http://azure");
    if (pathname === "/identity")
      return void response
        .writeHead(request.headers["x-identity-header"] === "worker" ? 200 : 401)
        .end('{"access_token":"t"}');
    if (refuse || request.headers.authorization !== "Bearer t") return void response.writeHead(403).end();
    if (request.method === "HEAD") return void response.writeHead(files.has(pathname) ? 200 : 404).end();
    const parts: Buffer[] = [];
    for await (const part of request) parts.push(part);
    if (files.has(pathname)) return void response.writeHead(409).end();
    files.set(pathname, Buffer.concat(parts));
    response.writeHead(201).end();
  });
  let address = "";
  beforeAll(async () => {
    await new Promise<void>((resolve) => azure.listen(0, "127.0.0.1", resolve));
    address = `http://127.0.0.1:${(azure.address() as AddressInfo).port}`;
    vi.stubEnv("IDENTITY_ENDPOINT", `${address}/identity`);
    vi.stubEnv("IDENTITY_HEADER", "worker");
  });
  afterAll(() => {
    vi.unstubAllEnvs();
    azure.close();
  });

  it("belongs to the night before until 1:30 in Sri Lanka", () => {
    expect(backupName(new Date("2027-01-02T19:59:00Z"))).toBe("ceyliving-2027-01-01.backup");
    expect(backupName(new Date("2027-01-02T20:00:00Z"))).toBe("ceyliving-2027-01-02.backup");
  });

  it("is made once, encrypted, and says so when the storage refuses it", async () => {
    vi.stubGlobal("fetch", realFetch); // for the stand-in above
    const options = { ownerUrl: owner, publicKey: newBackupKeys().publicKey, storageUrl: `${address}/backups` };
    const night = new Date("2027-01-02T21:00:00Z");
    expect(await dailyBackup(options, night)).toBe("ceyliving-2027-01-02.backup");
    expect(await dailyBackup(options, night)).toBeUndefined();
    const saved = files.get("/backups/ceyliving-2027-01-02.backup")!;
    expect(saved.subarray(0, 16).toString()).toBe("CEYLIVING-BACKUP");
    expect(saved.length).toBeGreaterThan(10_000);
    refuse = true;
    await expect(dailyBackup(options, new Date("2027-01-03T21:00:00Z"))).rejects.toThrow("403");
  });
});
