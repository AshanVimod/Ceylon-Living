import { PrismaPg } from "@prisma/adapter-pg";
import { config } from "../config";
import { PrismaClient } from "./generated/client";

export type Database = PrismaClient;

export function connect(url: string): Database {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
}

// One connection pool per process. Kept on globalThis, so saving a file in development doesn't open another.
const holder = globalThis as typeof globalThis & { ceylivingDatabase?: Database };

export function database(): Database {
  return (holder.ceylivingDatabase ??= connect(config().DATABASE_URL));
}

export const newId = (prefix: string) => `${prefix}_${crypto.randomUUID()}`;
