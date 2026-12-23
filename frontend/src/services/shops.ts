import "server-only";
import { findShopByOwner } from "@ceyliving/backend/marketplace";
import { notFound } from "next/navigation";
import { requireRole } from "./session";

// Shops and items of every status, for seller and admin pages. Public pages use catalogue.ts.
export {
  approvedCount,
  canAdminEdit,
  findPayoutAccount,
  findProductById,
  findShopById,
  findShopByOwner,
  listProducts,
  listShops,
  productsOfShop,
  sellerCounts,
  shopChecklist,
  shopOverview,
} from "@ceyliving/backend/marketplace";

/** The signed-in seller and their own shop, for seller pages. The shop never comes from the address. */
export async function sellerContext(path: string) {
  const user = await requireRole(["SELLER"], path);
  const shop = await findShopByOwner(user.id);
  if (!shop) notFound();
  return { user, shop };
}
