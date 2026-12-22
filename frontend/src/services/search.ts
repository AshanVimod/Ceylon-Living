import type { Suggestion } from "@/lib/catalogue";

/** Asks for header search suggestions from the browser. Rejects when `signal` cancels the request. */
export async function fetchSuggestions(q: string, signal: AbortSignal): Promise<Suggestion[]> {
  const res = await fetch(`/api/catalogue?q=${encodeURIComponent(q)}`, { signal });
  if (!res.ok) return [];
  return ((await res.json()) as { suggestions: Suggestion[] }).suggestions;
}
