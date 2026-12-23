import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { config } from "../src/config";
import { database } from "../src/database/client";
import { databaseIsReady } from "../src/hosting/prepare-database";

// Runs on a server, just before the website opens (scripts/website.sh).

config(); // stops here, with a clear message, when a setting is missing

// 1. Wait until the worker has brought the tables up to date.
for (let tries = 0; !(await databaseIsReady().catch(() => false)); tries++) {
  if (tries === 150) throw new Error("The database isn't ready. Look at the messages of the worker.");
  if (tries % 15 === 0) console.log("Waiting for the database…");
  await wait(2_000);
}
await database().$disconnect();

// 2. The pages in the package were prepared without shops. Open each one where nobody else can see it, so visitors
//    start with real pages: a visit to an old page makes a new version of it.
const PORT = 8099;
const address = `http://127.0.0.1:${PORT}`;
const frontend = path.resolve(import.meta.dirname, "../../frontend");
const { routes } = JSON.parse(fs.readFileSync(path.join(frontend, ".next/prerender-manifest.json"), "utf8")) as {
  routes: Record<string, unknown>;
};
const next = path.resolve(frontend, "../node_modules/next/dist/bin/next");
const site = spawn(process.execPath, [next, "start", "-H", "127.0.0.1", "-p", String(PORT)], {
  cwd: frontend,
  stdio: ["ignore", "ignore", "inherit"],
});
const open = (route: string) => fetch(address + route, { redirect: "manual" }).then((r) => r.arrayBuffer());
for (let tries = 0; tries < 60; tries++) {
  if (await open("/robots.txt").then(Boolean, () => false)) break;
  await wait(500);
}
const pages = Object.keys(routes).filter((route) => !route.startsWith("/_"));
for (const page of pages) await open(page).catch(() => undefined);
await wait(3_000); // the new versions are saved in the background
site.kill();
await new Promise((resolve) => (site.exitCode === null ? site.once("exit", resolve) : resolve(null)));
console.log(`Prepared ${pages.length} pages.`);
