// Idempotent GTFS seed: creates the tables if missing and loads db_migration/db_data
// when the stops table is empty. Safe to run on every start.
const fs = require("fs");
const path = require("path");
const { Client } = require("pg");

const root = path.join(__dirname, "..", "db_migration");

async function main() {
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    const exists = await client.query("SELECT to_regclass('public.stops') AS t");
    if (!exists.rows[0].t) {
      console.log("[seed] creating tables");
      await client.query(fs.readFileSync(path.join(root, "db_table"), "utf8"));
    }
    const count = await client.query("SELECT count(*)::int AS n FROM stops");
    if (count.rows[0].n > 0) {
      console.log(`[seed] stops already has ${count.rows[0].n} rows, skipping`);
      return;
    }
    for (const name of ["stops", "routes", "trips", "stopTimes"]) {
      const started = Date.now();
      const sql = fs.readFileSync(path.join(root, "db_data", `${name}.sql`), "utf8");
      await client.query("BEGIN");
      try {
        await client.query(sql);
        await client.query("COMMIT");
      } catch (error) {
        await client.query("ROLLBACK");
        throw error;
      }
      console.log(`[seed] ${name} loaded in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    }
  } finally {
    await client.end();
  }
}

main().catch((error) => {
  // Never block the API from starting because of a seed problem.
  console.error("[seed] failed:", error.message);
});
