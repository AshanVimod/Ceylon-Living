import { PrismaPg } from "@prisma/adapter-pg";
import { databaseUrl } from "../config";
import { PrismaClient, type Prisma } from "./generated/client";

export type { Prisma };
export type Database = PrismaClient;
/** The database, or one transaction in it: either everything in a transaction is saved, or nothing. */
export type Tx = Prisma.TransactionClient;

export function connect(url: string): Database {
  return new PrismaClient({ adapter: new PrismaPg({ connectionString: url }) });
}

// One connection pool per process. Kept on globalThis, so saving a file in development doesn't open another.
const holder = globalThis as typeof globalThis & { ceylivingDatabase?: Database };

export function database(): Database {
  return (holder.ceylivingDatabase ??= connect(databaseUrl()));
}

export const transaction = <T>(work: (tx: Tx) => Promise<T>): Promise<T> => database().$transaction(work);

export const newId = (prefix: string) => `${prefix}_${crypto.randomUUID()}`;
