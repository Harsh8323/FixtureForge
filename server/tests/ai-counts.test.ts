import { expect, it } from "vitest";
import { parseDraft } from "../src/gemini";
import { generate } from "../src/engine";
import { importSQL } from "../src/import";

function table(name: string, rowCount: number | null, columns = "") {
  return {
    name,
    rowCount,
    sql: "CREATE TABLE " + name + " (id SERIAL PRIMARY KEY" + columns + ");",
  };
}
const draft = (...tables: ReturnType<typeof table>[]) =>
  parseDraft(JSON.stringify({ tables })).tables;

it("uses the requested counts even if a child table comes first", () => {
  const tables = draft(
    table(
      "orders",
      5,
      ", customer_id INTEGER NOT NULL REFERENCES customers(id)",
    ),
    table("customers", 3),
  );
  const data = generate(tables, 42);
  expect(data.customers).toHaveLength(3);
  expect(data.orders).toHaveLength(5);
  for (const row of data.orders)
    expect(data.customers.map((r) => r.id)).toContain(row.customer_id);
});
it("generates 31 rows across the three library tables", () => {
  const tables = draft(
    table("members", 7),
    table("books", 11),
    table(
      "loans",
      13,
      ", member_id INTEGER NOT NULL REFERENCES members(id), book_id INTEGER NOT NULL REFERENCES books(id)",
    ),
  );
  const data = generate(tables, 42);
  expect([data.members.length, data.books.length, data.loans.length]).toEqual([
    7, 11, 13,
  ]);
  for (const loan of data.loans) {
    expect(data.members.map((r) => r.id)).toContain(loan.member_id);
    expect(data.books.map((r) => r.id)).toContain(loan.book_id);
  }
});
it("defaults only unspecified counts and leaves manual SQL imports unchanged", () => {
  expect(
    draft(table("members", 1), table("books", null)).map((t) => t.count),
  ).toEqual([1, 100]);
  expect(importSQL(table("books", 2).sql).tables[0].count).toBe(100);
});
it("checks the requested counts before validating one-to-one foreign keys", () => {
  expect(() =>
    draft(
      table("users", 3),
      table(
        "profiles",
        5,
        ", user_id INTEGER NOT NULL UNIQUE REFERENCES users(id)",
      ),
    ),
  ).toThrow();
});
it("rejects mismatched metadata, invalid counts and excessive totals", () => {
  expect(() => draft({ ...table("books", 4), name: "authors" })).toThrow(
    /did not match/,
  );
  for (const n of [0, -1, 1.2, 10001])
    expect(() => draft(table("users", n))).toThrow();
  expect(() => draft(table("users", 6000), table("events", 5000))).toThrow(
    /10,000 rows/,
  );
});
