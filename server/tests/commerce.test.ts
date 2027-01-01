import { expect, test } from "vitest";
import { newDoc, storefront } from "../../client/app/model";
import { generate, schema } from "../src/engine";

test.each([42, 0, 999])(
  "commerce seed %i respects dates, coverage and exact line totals",
  (seed) => {
    const tables = schema.parse(newDoc(0).tables);
    const data = generate(tables, seed);
    expect(data).toEqual(generate(tables, seed));
    const { customers, orders, products, order_items } = data;
    expect(Object.values(data).flat()).toHaveLength(910);
    const cents = new Map();
    for (const item of order_items) {
      const product = products[Number(item.product_id) - 1];
      const amount =
        Math.round(Number(product.price) * 100) * Number(item.quantity);
      cents.set(item.order_id, (cents.get(item.order_id) ?? 0) + amount);
    }
    for (const o of orders) {
      const signup = customers[Number(o.customer_id) - 1].created_at;

      expect(String(o.placed_at) >= String(signup)).toBe(true);
      expect(o.total).toBe(cents.get(o.id) / 100);
    }
  },
);

test("UUID relationships and timestamp boundaries work in Storefront", () => {
  const { customers, orders, order_items } = generate(
    schema.parse(storefront.tables),
    4812,
  );
  const signup = new Map(customers.map((c) => [c.id, String(c.created_at)]));
  const linked = new Set(order_items.map((i) => i.order_id));
  expect(
    orders.every(
      (o) =>
        linked.has(o.id) &&
        String(o.placed_at) >= signup.get(o.customer_id)! &&
        String(o.placed_at) <= String(o.shipped_at),
    ),
  ).toBe(true);
});

test("minimums are configurable and reject insufficient rows", () => {
  const tables = schema.parse(newDoc(0).tables);
  const items = tables[3];
  items.columns[1].minPerParent = 2;
  const data = generate(tables, 42);
  expect(
    data.orders.every(
      (o) => data.order_items.filter((i) => i.order_id === o.id).length === 2,
    ),
  ).toBe(true);
  items.count--;
  expect(() => generate(tables, 42)).toThrow(/at least 500/);
  delete items.columns[1].minPerParent;
  expect(generate(tables, 42).order_items).toHaveLength(499);
});

test("rules use stable IDs, can be disabled, and reject impossible dates", () => {
  const tables = schema.parse(newDoc(0).tables);
  const [customers, orders, products] = tables;
  products.name = "catalog";
  products.columns[3].name = "cost";
  customers.columns[4].start = customers.columns[4].end = "2026-12-31";
  orders.columns[4].end = "2025-01-01";
  expect(() => generate(tables, 42)).toThrow(/date range/);
  orders.columns[4].ruleDisabled = true;
  expect(generate(tables, 42).orders).toHaveLength(250);
  orders.columns[3].ruleDisabled = true;
  orders.columns[3].min = orders.columns[3].max = 11;
  expect(generate(tables, 42).orders.every((o) => o.total === 11)).toBe(true);
});

test("assigns parents before dates even when the date column comes first", () => {
  const tables = schema.parse(newDoc(0).tables);
  const orders = tables[1];
  orders.columns[1].minPerParent = 1;
  [orders.columns[1], orders.columns[4]] = [
    orders.columns[4],
    orders.columns[1],
  ];
  const data = generate(tables, 42);
  expect(new Set(data.orders.map((o) => o.customer_id)).size).toBe(
    data.customers.length,
  );
  expect(
    data.orders.every(
      (o) =>
        String(o.placed_at) >=
        String(data.customers[Number(o.customer_id) - 1].created_at),
    ),
  ).toBe(true);
});
