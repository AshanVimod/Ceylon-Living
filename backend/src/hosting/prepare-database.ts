import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { connect, database } from "../database/client";

// On a server, the worker gets the database ready and the website waits for it. So the website never needs the
// owner's password.

const BACKEND = path.resolve(import.meta.dirname, "../..");
const WEBSITE_USER = "ceyliving_app";

/** Prisma's own program connects without checking who the server is, unless it is told to in its own words. */
export function addressForPrisma(address: string): string {
  const url = new URL(address);
  if (url.searchParams.get("sslmode") === "verify-full") {
    url.searchParams.set("sslmode", "require");
    url.searchParams.set("sslaccept", "strict");
  }
  return url.toString();
}

/** Makes the website's database user, and brings the tables up to date. */
export async function prepareDatabase(ownerUrl: string, websiteUrl: string): Promise<void> {
  const { username, password } = new URL(websiteUrl);
  // PostgreSQL takes no parameters here, so only plain letters and numbers are allowed.
  if (username !== WEBSITE_USER || !/^[A-Za-z0-9]{32,}$/.test(password))
    throw new Error(`DATABASE_URL needs the user ${WEBSITE_USER} and a password of 32 or more letters and numbers`);
  const owner = connect(ownerUrl);
  try {
    const exists = await owner.$queryRaw<unknown[]>`SELECT 1 FROM pg_roles WHERE rolname = ${WEBSITE_USER}`;
    await owner.$executeRawUnsafe(
      `${exists.length ? "ALTER" : "CREATE"} ROLE ${WEBSITE_USER} LOGIN PASSWORD '${password}'`,
    );
    const prisma = path.resolve(BACKEND, "../node_modules/prisma/build/index.js");
    const env = { ...process.env, DATABASE_OWNER_URL: addressForPrisma(ownerUrl) };
    const { status } = spawnSync(process.execPath, [prisma, "migrate", "deploy"], {
      cwd: BACKEND,
      env,
      stdio: "inherit",
    });
    if (status !== 0) throw new Error("The tables couldn't be brought up to date");
    // Lets the website see that the tables are ready, and nothing else of that list.
    await owner.$executeRawUnsafe(
      `GRANT SELECT (migration_name, finished_at) ON "_prisma_migrations" TO ${WEBSITE_USER}`,
    );
  } finally {
    await owner.$disconnect();
  }
}

/** True when the database has every change this version of the code knows. */
export async function databaseIsReady(db = database()): Promise<boolean> {
  const folders = fs.readdirSync(path.join(BACKEND, "prisma/migrations"), { withFileTypes: true });
  const wanted = folders.filter((f) => f.isDirectory()).map((f) => f.name);
  const done = await db.$queryRaw<{ name: string }[]>`
    SELECT migration_name AS name FROM _prisma_migrations WHERE finished_at IS NOT NULL`;
  return wanted.every((name) => done.some((d) => d.name === name));
}
