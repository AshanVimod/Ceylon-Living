import "@testing-library/jest-dom/vitest";
import { cleanup } from "@testing-library/react";
import { afterEach, vi } from "vitest";

afterEach(() => cleanup());

// next/cache works only inside a Next.js server.
vi.mock("next/cache", () => ({ cacheLife: vi.fn(), cacheTag: vi.fn(), refresh: vi.fn(), updateTag: vi.fn() }));
