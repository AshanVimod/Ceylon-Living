import { defineConfig } from "prisma/config";
import { LOCAL } from "./src/config";
import { loadEnvFile } from "./src/env-file";

// Tables are changed by the owner of the database, never by the user the website connects as.
loadEnvFile();
export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  datasource: { url: process.env.DATABASE_OWNER_URL ?? LOCAL.DATABASE_OWNER_URL },
});
