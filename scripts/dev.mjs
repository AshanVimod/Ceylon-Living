// `npm run dev`: the website and the worker that sends emails, together. Ctrl+C stops both.
import { spawn } from "node:child_process";

const start = (workspace, script) =>
  spawn(`npm run ${script} -w ${workspace}`, { stdio: "inherit", shell: true }).on("exit", (code) => {
    if (code) console.error(`${workspace} stopped (code ${code}).`);
  });

start("frontend", "dev");
start("backend", "worker");
