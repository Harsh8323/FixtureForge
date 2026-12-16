import { generate, schema, sql } from "../src/engine";
import { performance } from "node:perf_hooks";
import { strict as assert } from "node:assert";
import { spawnSync } from "node:child_process";
import "dotenv/config";
const tables = schema.parse([
  {
    id: "o",
    name: "fixture_orders",
    x: 20,
    y: 35,
    count: 9000,
    columns: [
      { id: "i", name: "id", kind: "Sequence" },
      { id: "p", name: "customer", kind: "Reference", ref: "c" },
      { id: "d", name: "amount", kind: "Decimal" },
      { id: "s", name: "state", kind: "Enum", values: "new,paid,sent" },
      { id: "t", name: "placed", kind: "Date" },
    ],
  },
  {
    id: "c",
    name: "fixture_customers",
    x: 200,
    y: 50,
    count: 1000,
    columns: [
      { id: "i", name: "id", kind: "Sequence" },
      { id: "e", name: "email", kind: "Email", unique: true },
      { id: "u", name: "code", kind: "UUID", unique: true },
      { id: "n", name: "notes", kind: "Constant", values: "O'Brien" },
    ],
  },
]);
const data = generate(tables, 42);
const times = Array.from({ length: 11 }, () => {
  const start = performance.now();
  const output = generate(tables, 42);
  const time = performance.now() - start;
  assert.deepEqual(output, data);
  return time;
}).sort((a, b) => a - b);
console.log(
  "11 runs, 10000 rows, 49000 cells. Median (ms)",
  times[5].toFixed(2),
  "min",
  times[0].toFixed(2),
  "max",
  times[10].toFixed(2),
);
const script = sql(tables, data);
console.log(
  "JSON bytes",
  Buffer.byteLength(JSON.stringify(data)),
  "SQL bytes",
  Buffer.byteLength(script),
);
if (process.argv.includes("--postgres")) {
  const db = new URL(process.env.DATABASE_URL!);
  const input = script.replace(
    "COMMIT;",
    "SELECT count(*) FROM fixture_orders o JOIN fixture_customers c ON o.customer=c.id; ROLLBACK;",
  );
  const result = spawnSync("psql", ["-X", "-qAt", "-v", "ON_ERROR_STOP=1"], {
    input,
    encoding: "utf8",
    env: {
      ...process.env,
      PGHOST: db.hostname,
      PGUSER: decodeURIComponent(db.username),
      PGPASSWORD: decodeURIComponent(db.password),
      PGPORT: db.port || "5432",
      PGDATABASE: db.pathname.slice(1),
    },
  });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout.trim(), "9000");
  console.log("PostgreSQL verified all 9000 references and rolled back.");
}
