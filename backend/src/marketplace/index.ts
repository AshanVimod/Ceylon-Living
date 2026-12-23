// Everything the website may do with shops, items, orders and posts. The website checks who is asking and what they
// typed; the functions here check that the person may do it to this shop, order or post, and save it.

export * from "./applications";
export * from "./catalogue";
export { categoriesWithCounts, deleteCategory, listCategories, moveCategory, saveCategory } from "./categories";
export type { Category } from "./categories";
export { findPlacedOrder, limitOrders, placeOrder } from "./checkout";
export * from "./community";
export * from "./items";
export { auditLogOf, listAuditLog, markNotificationsRead, notificationsOf } from "./messages";
export * from "./moderation";
export * from "./my-data";
export {
  canCancelPaid,
  cancelPaidOrder,
  confirmDelivery,
  customerOrder,
  findOrderForAdmin,
  moveOrder,
  ordersOfCustomer,
  ordersOfShop,
  searchOrders,
} from "./orders";
export * from "./payments";
export * from "./payouts";
export { findPhoto, savePhoto } from "./photos";
export {
  createRequest,
  declineRequest,
  quoteRequest,
  requestsOfCustomer,
  requestsOfShop,
  respondToQuote,
} from "./requests";
export * from "./settings";
export {
  decideShop,
  findPayoutAccount,
  findShopById,
  findShopByOwner,
  listShops,
  savePayoutAccount,
  sellerCounts,
  shopChecklist,
  shopOverview,
  updateShop,
} from "./shops";
