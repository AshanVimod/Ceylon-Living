import "server-only";
import type { Address, User } from "@/lib/types";
import { mockData } from "@/mocks/db";

export async function findUserById(id: string): Promise<User | undefined> {
  return mockData().users.find((u) => u.id === id);
}

/** Everyone with an account, oldest first. For admin pages. */
export async function listUsers(): Promise<User[]> {
  return mockData().users.toSorted((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id));
}

export async function addressesOf(userId: string): Promise<Address[]> {
  return mockData().addresses.filter((a) => a.userId === userId);
}

/** Everything the site holds about one person, for "Download my data". */
export async function exportMyData(user: User) {
  const d = mockData();
  const orders = d.orders.filter((o) => o.customerId === user.id);
  const mine = d.sellerOrders.filter((so) => orders.some((o) => o.id === so.orderId));
  return {
    exportedAt: new Date().toISOString(),
    profile: user,
    addresses: await addressesOf(user.id),
    orders: orders.map((o) => ({
      ...o,
      deliveries: mine
        .filter((so) => so.orderId === o.id)
        .map((so) => ({
          shop: d.shops.find((s) => s.id === so.shopId)?.name,
          status: so.status,
          courier: so.courierName,
          tracking: so.trackingRef,
          items: d.orderItems.filter((i) => i.sellerOrderId === so.id),
        })),
    })),
    reviews: d.reviews.filter((r) => r.authorId === user.id),
    questions: d.questions.filter((q) => q.authorId === user.id),
    reportsMade: d.reports.filter((r) => r.reporterId === user.id),
    shopApplications: d.applications.filter((a) => a.userId === user.id),
    payoutAccounts: d.payoutAccounts.filter((a) => d.shops.some((s) => s.id === a.shopId && s.ownerId === user.id)),
    customRequests: d.customRequests.filter((r) => r.customerId === user.id),
    notifications: d.notifications.filter((n) => n.userId === user.id),
  };
}
