import { it, expect } from "vitest";
import {
  generate,
  order,
  schema,
  sql,
  csv,
  types,
  Tables,
  Column,
} from "../src/engine";
const pk: Column = { name: "id", id: "id", kind: "Sequence" };
const table = (...cols: Column[]) => ({
  id: "a",
  name: "users",
  x: 0,
  y: 0,
  count: 3,
  columns: [pk, ...cols],
});
const ref: Column = { name: "user_id", id: "ref", kind: "Reference", ref: "a" };
const pair: Tables = [
  { ...table(ref), name: "orders", id: "b", count: 50 },
  table(),
];
const make = (kind: Column["kind"], extras: Partial<Column> = {}): Column => ({
  name: "value",
  id: "v",
  kind,
  ...extras,
});
it("resolves dependencies in reverse input order and maintains valid references", () => {
  expect(order(pair).map((x) => x.name)).toEqual(["users", "orders"]);
  const data = generate(pair, 42);
  expect(
    data.orders.every((row) => data.users.some((u) => u.id === row.user_id)),
  ).toBe(true);
  expect(sql(pair, data)).toContain('REFERENCES "users"("id")');
});
it("validates complete configs and rejects unsafe SQL identifiers", () => {
  expect(schema.parse(pair)).toEqual(pair);
  expect(() => schema.parse([{ ...table(), name: "hello;" }])).toThrow();
  expect(() => schema.parse([{ ...table(), count: 10001 }])).toThrow();
});
it("covers all scalar types and reproducibility", () => {
  const all = Object.keys(types)
    .filter((t) => t !== "Reference" && t !== "Computed")
    .map((kind, i) =>
      make(kind as Column["kind"], {
        name: "v" + i,
        id: "v" + i,
        values: "one,two",
      }),
    );
  const test = [table(...all)];
  const a = generate(test, 42);
  expect(a).toEqual(generate(test, 42));
  expect(a).not.toEqual(generate(test, 32));
  expect(Object.values(a.users[0])).not.toContain(undefined);
  expect(Object.values(a.users[0])).toContainEqual(
    expect.stringMatching(
      /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-8[a-f0-9]{3}-[a-f0-9]{12}$/,
    ),
  );
});
it("rejects cycles, missing parents, bad ranges, impossible domains and duplicates", () => {
  expect(() => order([table(ref)])).toThrow(/Circular/);
  expect(() => order([pair[0]])).toThrow(/referenced/);
  expect(() => order([table(make("Integer", { min: 25, max: 2 }))])).toThrow(
    /range/,
  );
  expect(() => order([table(make("Boolean", { unique: true }))])).toThrow(
    /distinct/,
  );
  expect(() => order([table(pk)])).toThrow(/duplicate/);
  expect(() => order([table(), table()])).toThrow(/distinct/);
  expect(() => order([{ ...table(), count: 10001 }])).toThrow(/10,000/);
  expect(() =>
    order([{ ...table(...Array(10).fill(pk)), count: 9000 }]),
  ).toThrow(/cells/);
  expect(() =>
    order([
      table({ ...ref, ref: "b", unique: true }),
      { ...table(), name: "other", id: "b", count: 1 },
    ]),
  ).toThrow(/parent rows/);
});
it("samples the whole integer range without duplicate draws", () => {
  const rows = generate(
    [
      {
        ...table(make("Integer", { unique: true, min: -300, max: 699 })),
        count: 1000,
      },
    ],
    17,
  ).users;
  const set = new Set(rows.map((r) => r.value));
  expect(set.size).toBe(1000);
  expect(set.has(-300) && set.has(699)).toBe(true);
});
it("escapes SQL literals, quotes CSV, handles booleans and nulls", () => {
  const config = [
    table(
      make("Constant", { values: 'a,"b" O\'Brien' }),
      make("Boolean", { id: "b", name: "b" }),
      make("Date", { id: "n", name: "n", nulls: 100 }),
    ),
  ];
  const data = generate(config, 12);
  expect(sql(config, data)).toContain("O''Brien");
  expect(sql(config, data)).toContain("NULL");
  expect(csv(data.users)).toContain('a,""b""');
  expect(data.users.every((x) => x.n === null)).toBe(true);
});
it("supports a valid SQL name shadowing an object property", () => {
  expect(
    generate([{ ...table(), name: "__proto__" }], 42)["__proto__"],
  ).toHaveLength(3);
});
