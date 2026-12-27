// Empties the browser-test database, so every run starts from the same state.
import pg from "pg";

const connectionString = process.env.DATABASE_URL ?? "";
if (!new URL(connectionString).pathname.endsWith("_e2e")) throw new Error("Refusing: the database name must end in _e2e.");
const client = new pg.Client({ connectionString });
await client.connect();
await client.query("DROP SCHEMA public CASCADE; CREATE SCHEMA public;");
await client.end();
