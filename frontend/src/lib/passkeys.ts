"use client";

import { passkeyClient } from "@better-auth/passkey/client";
import { createAuthClient } from "better-auth/client";

/** Passkeys work between the browser and the device; the server checks every answer. */
export const passkeys = createAuthClient({ plugins: [passkeyClient()] });
