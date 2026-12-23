import { LOCAL } from "../src/config";
import { connect } from "../src/database/client";
import { sampleAddresses, samplePeople } from "./sample-people";

// Adds the sample people to the local database. It always uses the local address, never the one in .env, so it can't
// touch a real site. People who are already there keep their changes.

const db = connect(LOCAL.DATABASE_OWNER_URL);
const people = await db.user.createMany({ data: samplePeople(new Date()), skipDuplicates: true });
await db.address.createMany({ data: sampleAddresses, skipDuplicates: true });
console.log(`Added ${people.count} sample people.`);
await db.$disconnect();
