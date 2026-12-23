import type { NextRequest } from "next/server";
import { SEARCH_SUGGESTION_LIMIT } from "@/lib/config";
import { lookupProducts, searchSuggestions } from "@/services/catalogue";
import { refuseTooManyReads } from "@/services/limits";
import { getFees } from "@/services/settings";

const MAX_SLUGS = 50;
const SLUG = /^[a-z0-9-]{1,80}$/;

/** Search suggestions (?q=) for the header, or short product summaries (?slugs=) for the cart and recently viewed. */
export async function GET(request: NextRequest) {
  const refused = refuseTooManyReads(request.headers);
  if (refused) return refused;
  const params = request.nextUrl.searchParams;
  const q = params.get("q");
  if (q !== null) {
    return Response.json({ suggestions: await searchSuggestions(q.slice(0, 100), SEARCH_SUGGESTION_LIMIT) });
  }
  const slugs = (params.get("slugs") ?? "")
    .split(",")
    .filter((s) => SLUG.test(s))
    .slice(0, MAX_SLUGS);
  const [products, fees] = await Promise.all([lookupProducts(slugs), getFees()]);
  return Response.json({ products, fees });
}
