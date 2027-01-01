import { configureStore, createSlice, PayloadAction } from "@reduxjs/toolkit";
export type Column = {
  id: string;
  name: string;
  kind: string;
  unique?: boolean;
  nulls?: number;
  ref?: string;
  minPerParent?: number;
  after?: { via: string; column: string };
  sumOf?: {
    table: string;
    via: string;
    quantity: string;
    lookup: string;
    price: string;
  };
  ruleDisabled?: boolean;
  target?: string;
  group?: string;
  list?: boolean;
  json?: boolean;
  min?: number;
  max?: number;
  precision?: number;
  length?: number;
  values?: string;
  weights?: number[];
  left?: string;
  right?: string;
  op?: string;
  start?: string;
  end?: string;
};
export type Table = {
  prisma?: {
    primary: string[];
    unique: string[][];
    view: boolean;
    implicit?: { field: string; ref: string; target: string }[];
  };
  id: string;
  name: string;
  x: number;
  y: number;
  count: number;
  columns: Column[];
};
export type Result = {
  data: Record<string, Record<string, string | number | boolean | null>[]>;
  rows: number;
  duration: number;
  preview: boolean;
};
export function roleLabel(role: Project["role"]) {
  if (role === "owner") return "Owner";
  return role === "editor" ? "Collaborator (Editor)" : "Collaborator (Viewer)";
}
export type Project = {
  role: "owner" | "editor" | "viewer";
  id: string;
  name: string;
  description: string;
  revision: number;
  updatedAt: string;
  tables: number;
  people?: string[];
  summary?: {
    id: string;
    name: string;
    count: number;
    x: number;
    y: number;
    refs: string[];
  }[];
};
export type Run = {
  id: string;
  seed: number;
  rows: number;
  duration: number;
  createdAt: string;
  version: { project: Project; revision: number };
};
export type Doc = {
  role?: Project["role"];
  id?: string;
  name: string;
  revision: number;
  tables: Table[];
  seed: number;
};
export const pk = { id: "pk", name: "id", kind: "Sequence" };
export const colors = ["#885ff8", "#1498fa", "#f08b24", "#fa5294", "#10b693"];
function table(
  name: string,
  x: number,
  y: number,
  count: number,
  ...fields: string[]
): Table {
  return {
    name,
    id: name,
    x,
    y,
    count,
    columns: [
      pk,
      ...fields.map((f) => {
        const [name, kind, arg] = f.split(":");
        return {
          id: name,
          name,
          kind,
          ...(kind === "Reference"
            ? { ref: arg }
            : kind === "Enum"
              ? { values: arg }
              : kind === "Email"
                ? { unique: true }
                : kind === "Decimal"
                  ? { min: 5, max: 500 }
                  : {}),
        };
      }),
    ],
  };
}
function commerceRules(t: Table): Table {
  return {
    ...t,
    columns: t.columns.map((c) => {
      if (t.id === "customers" && c.id === "created_at")
        return { ...c, end: "2026-11-30" };
      if (t.id === "orders" && c.id === "placed_at")
        return { ...c, after: { via: "customer_id", column: "created_at" } };
      if (t.id === "orders" && c.id === "total")
        return {
          ...c,
          sumOf: {
            table: "order_items",
            via: "order_id",
            quantity: "quantity",
            lookup: "product_id",
            price: "price",
          },
        };
      if (t.id === "order_items" && c.id === "order_id")
        return { ...c, minPerParent: 1 };
      if (t.id === "order_items" && c.id === "quantity")
        return { ...c, min: 1, max: 5 };
      return c;
    }),
  };
}
export const templates = [
  {
    name: "E-commerce",
    info: "Customers, orders and product purchases",
    tables: [
      table(
        "customers",
        36,
        60,
        100,
        "full_name:Full name",
        "email:Email",
        "city:City",
        "created_at:Timestamp",
      ),
      table(
        "orders",
        352,
        130,
        250,
        "customer_id:Reference:customers",
        "status:Enum:pending,paid,shipped",
        "total:Decimal",
        "placed_at:Date",
      ),
      table(
        "products",
        36,
        392,
        60,
        "name:Product",
        "sku:SKU",
        "price:Decimal",
      ),
      table(
        "order_items",
        352,
        462,
        500,
        "order_id:Reference:orders",
        "product_id:Reference:products",
        "quantity:Integer",
      ),
    ].map(commerceRules),
  },
  {
    name: "SaaS workspace",
    info: "Companies, members and subscriptions",
    tables: [
      table("companies", 36, 130, 25, "name:Company", "domain:URL"),
      table(
        "members",
        360,
        45,
        150,
        "company_id:Reference:companies",
        "name:Full name",
        "email:Email",
      ),
      table(
        "subscriptions",
        360,
        342,
        25,
        "company_id:Reference:companies",
        "plan:Enum:starter,pro,business",
        "active:Boolean",
      ),
    ],
  },
  {
    name: "Blog platform",
    info: "Authors, published posts and comments",
    tables: [
      table("authors", 36, 60, 15, "username:Username", "email:Email"),
      table(
        "posts",
        360,
        90,
        120,
        "author_id:Reference:authors",
        "slug:String",
        "published:Date",
      ),
      table(
        "comments",
        36,
        365,
        300,
        "post_id:Reference:posts",
        "author_id:Reference:authors",
        "content:String",
      ),
    ],
  },
  {
    name: "Inventory",
    info: "Suppliers, products and warehouse stock",
    tables: [
      table("suppliers", 36, 110, 15, "name:Company", "city:City"),
      table(
        "products",
        360,
        50,
        100,
        "supplier_id:Reference:suppliers",
        "name:Product",
        "price:Decimal",
      ),
      table(
        "stock",
        36,
        390,
        200,
        "product_id:Reference:products",
        "quantity:Integer",
        "received:Date",
      ),
    ],
  },
];
export const newDoc = (i: number): Doc => ({
  name: templates[i]?.name ?? "Untitled project",
  tables: templates[i]?.tables ?? [
    table("users", 60, 60, 100, "name:Full name", "email:Email"),
  ],
  revision: 0,
  seed: 42,
});
const editor = createSlice({
  name: "editor",
  initialState: newDoc(0),
  reducers: {
    load: (_, a: PayloadAction<Doc>) => a.payload,
    patch: (s, a: PayloadAction<Partial<Doc>>) => {
      Object.assign(s, a.payload);
    },
    change: (s, a: PayloadAction<{ id: string; changes: Partial<Table> }>) => {
      Object.assign(
        s.tables.find((t) => t.id === a.payload.id)!,
        a.payload.changes,
      );
    },
  },
});
export const { load, patch, change } = editor.actions;
export function makeStore() {
  return configureStore({ reducer: editor.reducer });
}
export function rows(t: Table[]) {
  return t.reduce((sum, x) => sum + x.count, 0);
}
export async function api(
  path: string,
  method = "GET",
  body?: unknown,
  signal?: AbortSignal,
) {
  const res = await fetch("/api/" + path, {
    signal,
    method,
    headers: { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!res.ok)
    throw new Error(
      (await res.json().catch(() => ({})))?.error ||
        "Service unavailable. Check the API connection.",
    );
  return path === "export" ? res.blob() : res.json();
}

// A full checkout schema for exploring the sample, relationships and distribution controls.
export const storefront: Doc = {
  name: "Storefront checkout",
  revision: 0,
  seed: 4812,
  tables: [
    table(
      "customers",
      36,
      52,
      640,
      "full_name:Full name",
      "email:Email",
      "city:City",
      "created_at:Timestamp",
    ),
    table(
      "orders",
      352,
      52,
      1850,
      "customer_id:Reference:customers",
      "status:Enum:delivered, shipped, paid, refunded",
      "placed_at:Timestamp",
      "shipped_at:Timestamp",
    ),
    table(
      "products",
      36,
      302,
      180,
      "name:Product",
      "sku:SKU",
      "price:Decimal",
      "in_stock:Boolean",
    ),
    table(
      "order_items",
      668,
      177,
      4100,
      "order_id:Reference:orders",
      "product_id:Reference:products",
      "quantity:Integer",
      "unit_price:Decimal",
    ),
    table(
      "reviews",
      352,
      302,
      420,
      "product_id:Reference:products",
      "customer_id:Reference:customers",
      "rating:Integer",
      "body:Enum:Great quality, Fits perfectly, Second one I bought, Arrived on time",
    ),
  ]
    .map(commerceRules)
    .map((t, i) => ({
      ...t,
      columns: t.columns.map((c) => {
        if (c === pk && i < 3) return { ...c, kind: "UUID" };
        if (c.name === "status") return { ...c, weights: [71, 12, 9, 8] };
        if (c.name === "quantity" || c.name === "rating")
          return { ...c, min: 1, max: 5 };
        if (c.name === "placed_at")
          return { ...c, start: "2026-12-01", end: "2026-12-12" };
        if (c.name === "shipped_at")
          return { ...c, start: "2026-12-13", end: "2026-12-31" };
        return c;
      }),
    })),
};
