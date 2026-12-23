import "server-only";
import type { UploadPurpose } from "@/lib/types";
import { buildSeed, type SeedData } from "./seed";

// The sample data, kept in memory while the site runs. Changes are lost when it restarts.
// Only files in services/ may import from mocks/ (checked by ESLint). The database replaces this folder in the next stage.

/** Photos added while the site runs, by photo id. */
type Photos = Map<string, { ownerId: string; purpose: UploadPurpose; bytes: Uint8Array<ArrayBuffer> }>;

const holder = globalThis as typeof globalThis & { ceylivingMockData?: SeedData; ceylivingPhotos?: Photos };

export function mockData(): SeedData {
  return (holder.ceylivingMockData ??= buildSeed(new Date()));
}

export function mockPhotos(): Photos {
  return (holder.ceylivingPhotos ??= new Map());
}
