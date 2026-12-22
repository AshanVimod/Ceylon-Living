import "server-only";
import { buildSeed, type SeedData } from "./seed";

// The sample data, kept in memory while the site runs. Changes are lost when it restarts.
// Only files in services/ may import from mocks/ (checked by ESLint). The backend replaces this folder.

const holder = globalThis as typeof globalThis & { ceylivingMockData?: SeedData };

export function mockData(): SeedData {
  return (holder.ceylivingMockData ??= buildSeed(new Date()));
}
