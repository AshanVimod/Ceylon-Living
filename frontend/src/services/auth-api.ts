import "server-only";

// Answers the links in our emails, and the browser's passkey steps. backend/src/accounts/http.ts decides what is open.
export { handleAuthRequest as GET, handleAuthRequest as POST } from "@ceyliving/backend/accounts";
