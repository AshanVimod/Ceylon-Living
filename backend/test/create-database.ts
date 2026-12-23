import { execFileSync } from "node:child_process";
import path from "node:path";
import { Client } from "pg";
import { LOCAL } from "../src/config";

// Makes empty test databases with the real migrations, one for each group of tests that runs at the same time.
// The development data isn't touched.

const NAME = "ceyliving_test";
/** How many test files run at the same time (maxWorkers in vitest.config.mts). */
const GROUPS = 3;
const inDatabase = (name: string, url: string) => Object.assign(new URL(url), { pathname: `/${name}` }).toString();

/** The addresses of a group's own test database, for the website's user and for the owner. */
export const testDatabase = (group: string) => ({
  website: inDatabase(`${NAME}_${group}`, LOCAL.DATABASE_URL),
  owner: inDatabase(`${NAME}_${group}`, LOCAL.DATABASE_OWNER_URL),
});

export default async function setup() {
  const owner = new Client({ connectionString: LOCAL.DATABASE_OWNER_URL });
  await owner.connect().catch(() => {
    throw new Error("The tests need the local database. Start Docker Desktop, then run: npm run setup");
  });
  await owner.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
  await owner.query(`CREATE DATABASE ${NAME}`);
  const prisma = path.resolve(import.meta.dirname, "../../node_modules/prisma/build/index.js");
  execFileSync(process.execPath, [prisma, "migrate", "deploy"], {
    cwd: path.resolve(import.meta.dirname, ".."),
    env: { ...process.env, DATABASE_OWNER_URL: inDatabase(NAME, LOCAL.DATABASE_OWNER_URL) },
    stdio: "pipe",
  });
  for (let group = 1; group <= GROUPS; group++) {
    await owner.query(`DROP DATABASE IF EXISTS ${NAME}_${group} WITH (FORCE)`);
    await owner.query(`CREATE DATABASE ${NAME}_${group} TEMPLATE ${NAME}`);
  }
  await owner.end();
}
