import { LOCAL } from "../src/config";
import { connect } from "../src/database/client";
import { addSampleMarketplace } from "./sample/marketplace";
import { sampleAddresses, samplePeople } from "./sample/people";

// Adds the sample data to the local database. It always uses the local address, never the one in .env, so it can't
// touch a real site. What is already there keeps its changes.

const db = connect(LOCAL.DATABASE_OWNER_URL);
const now = new Date();
const people = await db.user.createMany({ data: samplePeople(now), skipDuplicates: true });
await db.address.createMany({ data: sampleAddresses, skipDuplicates: true });
const isEmpty = !(await db.shop.count());
if (isEmpty) await addSampleMarketplace(db, now);
console.log(`Added ${people.count} sample people${isEmpty ? " and the sample shops, items and orders" : ""}.`);
await db.$disconnect();
