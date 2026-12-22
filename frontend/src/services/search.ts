import type { CatalogueProduct, Suggestion } from "@/lib/catalogue";

/** Asks for header search suggestions from the browser. Rejects when `signal` cancels the request. */
export async function fetchSuggestions(q: string, signal: AbortSignal): Promise<Suggestion[]> {
  const res = await fetch(`/api/catalogue?q=${encodeURIComponent(q)}`, { signal });
  if (!res.ok) return [];
  return ((await res.json()) as { suggestions: Suggestion[] }).suggestions;
}

/** Asks for the next page of a listing. `query` holds the listing's filters and the `after` value. */
export async function fetchCataloguePage(query: string): Promise<{ items: CatalogueProduct[]; next: string | null }> {
  const res = await fetch(`/api/catalogue/page?${query}`);
  if (!res.ok) throw new Error(String(res.status));
  return res.json();
}
