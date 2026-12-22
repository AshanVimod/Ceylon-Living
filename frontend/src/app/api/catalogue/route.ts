import type { NextRequest } from "next/server";
import { SEARCH_SUGGESTION_LIMIT } from "@/lib/config";
import { searchSuggestions } from "@/services/catalogue";

/** Search suggestions for the header, asked for by services/search.ts. */
export async function GET(request: NextRequest) {
  const q = (request.nextUrl.searchParams.get("q") ?? "").slice(0, 100);
  return Response.json({ suggestions: await searchSuggestions(q, SEARCH_SUGGESTION_LIMIT) });
}
