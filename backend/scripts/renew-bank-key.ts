import { database } from "../src/database/client";
import { loadEnvFile } from "../src/env-file";
import { renewBankDetailsKey } from "../src/marketplace/payouts";

// After putting a new key first in BANK_DETAILS_KEY:  npm run renew-bank-key -w backend

loadEnvFile();
console.log(`Encrypted again with the new key: ${await renewBankDetailsKey()}`);
await database().$disconnect();
