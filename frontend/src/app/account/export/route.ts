import { exportMyData } from "@/services/accounts";
import { currentUser } from "@/services/session";

/** Downloads everything the site holds about the signed-in person, and nobody else. */
export async function GET() {
  const user = await currentUser();
  if (!user) return new Response("Sign in to download your data.", { status: 401 });
  const date = new Date().toISOString().slice(0, 10);
  return new Response(JSON.stringify(await exportMyData(user.id), null, 2), {
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Content-Disposition": `attachment; filename="ceyliving-my-data-${date}.json"`,
      "Cache-Control": "no-store, private",
    },
  });
}
