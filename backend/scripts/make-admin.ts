import { changeRole } from "../src/accounts/people";
import { database, transaction } from "../src/database/client";
import { loadEnvFile } from "../src/env-file";

// Makes the first admin. The person signs up and confirms their email on the site first, then:
//   npm run make-admin -w backend -- someone@example.com

loadEnvFile();
const email = process.argv[2]?.trim().toLowerCase();
const person = email ? await database().user.findUnique({ where: { email } }) : null;
if (!person?.emailVerified) console.error("Give the email of someone who signed up and confirmed it.");
else if (await transaction((tx) => changeRole(person.id, "CUSTOMER", "ADMIN", tx)))
  console.log("Done. They sign in again and set up two-step sign-in.");
else console.error("Only a customer can be made an admin.");
await database().$disconnect();
