import fs from "node:fs";
import path from "node:path";

/** For scripts and the worker: reads the .env file in the main folder, if there is one. Next.js does it itself. */
export function loadEnvFile(): void {
  const file = path.resolve(import.meta.dirname, "../../.env");
  if (fs.existsSync(file)) process.loadEnvFile(file);
}
