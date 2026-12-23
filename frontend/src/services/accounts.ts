import "server-only";
import {
  addressesOf,
  findPerson,
  listPeople,
  personCheckSiteKey,
  twoStepStatus,
  type TwoStepStatus,
} from "@ceyliving/backend/accounts";
import { exportMyData } from "@ceyliving/backend/marketplace";
import { connection } from "next/server";

export {
  addressesOf,
  exportMyData,
  findPerson as findUserById,
  listPeople as listUsers,
  twoStepStatus,
  type TwoStepStatus,
};

/** Cloudflare's public key for the "are you a person" check on forms. */
export async function personCheckKey(): Promise<string> {
  await connection(); // read when someone visits, not when the site is built
  return personCheckSiteKey();
}
