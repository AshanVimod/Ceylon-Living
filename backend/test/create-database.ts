import { execFileSync } from "node:child_process";
import path from "node:path";
import { Client } from "pg";
import { LOCAL } from "../src/config";

// Makes an empty test database with the real migrations. The development data isn't touched.

const NAME = "ceyliving_test";
const urlFor = (url: string) => Object.assign(new URL(url), { pathname: `/${NAME}` }).toString();

export const TEST_DATABASE_URL = urlFor(LOCAL.DATABASE_URL);
export const TEST_OWNER_URL = urlFor(LOCAL.DATABASE_OWNER_URL);

export default async function setup() {
  const owner = new Client({ connectionString: LOCAL.DATABASE_OWNER_URL });
  await owner.connect().catch(() => {
    throw new Error("The tests need the local database. Start Docker Desktop, then run: npm run setup");
  });
  await owner.query(`DROP DATABASE IF EXISTS ${NAME} WITH (FORCE)`);
  await owner.query(`CREATE DATABASE ${NAME}`);
  await owner.end();
  const prisma = path.resolve(import.meta.dirname, "../../node_modules/prisma/build/index.js");
  execFileSync(process.execPath, [prisma, "migrate", "deploy"], {
    cwd: path.resolve(import.meta.dirname, ".."),
    env: { ...process.env, DATABASE_OWNER_URL: TEST_OWNER_URL },
    stdio: "pipe",
  });
}
