/** Runs once when the server starts: it stops here, with a clear message, if a setting is missing. */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const { checkSettings } = await import("@ceyliving/backend/accounts");
  checkSettings();
}
