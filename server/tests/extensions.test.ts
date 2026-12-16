import { it, expect } from "vitest";
import { importSQL } from "../src/import";
import { generate, sql, order, schema } from "../src/engine";
const raw = `-- reverse order
CREATE TABLE orders (id SERIAL PRIMARY KEY, user_id INTEGER NOT NULL, amount DECIMAL(10,2) NOT NULL, quantity INT NOT NULL, status VARCHAR(40), CONSTRAINT fk FOREIGN KEY (user_id) REFERENCES users(id));
CREATE TABLE users (email varchar(255) NOT NULL UNIQUE, id serial, PRIMARY KEY (id));`;
it("imports in reverse dependency order, maps types and validates PG output", () => {
  const { tables } = importSQL(raw);
  expect(order(tables).map((t) => t.name)).toEqual(["users", "orders"]);
  expect(tables[1].columns[1]).toMatchObject({
    kind: "Email",
    unique: true,
    nulls: 0,
  });
  const data = generate(tables, 42);
  expect(
    data.orders.every((o) => data.users.some((u) => u.id === o.user_id)),
  ).toBe(true);
  expect(sql(tables, data)).toContain('REFERENCES "users"("id")');
});
it("supports UUID references, MySQL enums and ALTER TABLE keys", () => {
  const { tables } = importSQL(
    "CREATE TABLE users (id UUID PRIMARY KEY);CREATE TABLE `orders` (id INT AUTO_INCREMENT PRIMARY KEY, user_id UUID NOT NULL, status ENUM('ok','no') NOT NULL); ALTER TABLE orders ADD CONSTRAINT fk FOREIGN KEY(user_id) REFERENCES users(id);",
  );
  const data = generate(tables, 77);
  expect(sql(tables, data)).toContain('"user_id" UUID NOT NULL REFERENCES');
  expect(
    data.orders.every(
      (o) =>
        ["ok", "no"].includes(String(o.status)) &&
        data.users.some((u) => u.id === o.user_id),
    ),
  ).toBe(true);
});
it("rejects unsupported commands, composites and missing references", () => {
  for (const bad of [
    "DROP TABLE a;",
    raw + "SELECT 1;",
    "CREATE TABLE docs(id int, n int, PRIMARY KEY(id,n));",
    raw.replace("REFERENCES users", "REFERENCES nothing"),
  ])
    expect(() => importSQL(bad)).toThrow();
});
it("weights seeded draws and evaluates chained computed dependencies", () => {
  const { tables } = importSQL(raw);
  const cols = tables[0].columns;
  Object.assign(cols[4], {
    kind: "Enum",
    values: "sent,paid,none",
    weights: [75, 25, 0],
    nulls: 0,
  });
  tables[0].count = 4000;
  cols.push(
    {
      id: "tax",
      name: "double",
      kind: "Computed",
      op: "+",
      left: "sum",
      right: "sum",
    },
    {
      id: "sum",
      name: "total",
      kind: "Computed",
      op: "*",
      left: cols[2].id,
      right: cols[3].id,
    },
  );
  const a = generate(schema.parse(tables), 42);
  expect(a).toEqual(generate(tables, 42));
  const sent = a.orders.filter((x) => x.status === "sent").length;
  expect(sent).toBeGreaterThan(2750);
  expect(sent).toBeLessThan(3250);
  expect(
    a.orders.every(
      (r) =>
        r.status !== "none" &&
        r.total ===
          Number((Number(r.amount) * Number(r.quantity)).toFixed(2)) &&
        r.double === Number(r.total) * 2,
    ),
  ).toBe(true);
  cols[4].weights = [90, 11, 0];
  expect(() => order(tables)).toThrow(/100%/);
  cols[4].weights = undefined;
  cols[6].left = "tax";
  expect(() => order(tables)).toThrow(/circular/);
});
it("returns null for undefined division and rejects invalid inputs", () => {
  const { tables } = importSQL(raw);
  const cols = tables[0].columns;
  Object.assign(cols[3], { min: 0, max: 0 });
  cols.push({
    id: "div",
    kind: "Computed",
    left: "pk",
    right: cols[3].id,
    op: "/",
    name: "ratio",
  });
  const data = generate(tables, 1);
  expect(data.orders.every((x) => x.ratio === null)).toBe(true);
  expect(sql(tables, data)).toContain('"ratio" NUMERIC\n');
  cols.at(-1)!.right = "missing";
  expect(() => order(tables)).toThrow(/numeric/);
});
