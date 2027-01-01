import { z } from "zod";

export class Problem extends Error {
  constructor(
    message: string,
    public status = 400,
  ) {
    super(message);
  }
}
export const types = {
  Sequence: "INTEGER",
  UUID: "UUID",
  "First name": "TEXT",
  "Last name": "TEXT",
  "Full name": "TEXT",
  Username: "TEXT",
  Email: "TEXT",
  Phone: "TEXT",
  City: "TEXT",
  Country: "TEXT",
  Company: "TEXT",
  Product: "TEXT",
  Category: "TEXT",
  SKU: "TEXT",
  URL: "TEXT",
  String: "TEXT",
  Enum: "TEXT",
  Constant: "TEXT",
  Integer: "INTEGER",
  Decimal: "NUMERIC",
  Boolean: "BOOLEAN",
  Date: "DATE",
  Timestamp: "TIMESTAMP",
  Reference: "INTEGER",
  Computed: "NUMERIC",
} as const;
const identifier = z
  .string()
  .regex(
    /^[A-Za-z_][A-Za-z0-9_]{0,62}$/,
    "Use a SQL identifier (letters, digits, underscores)",
  );
const id = z.string().regex(/^[\w-]{1,64}$/);
const column = z.object({
  id,
  name: identifier,
  kind: z.enum(
    Object.keys(types) as [keyof typeof types, ...(keyof typeof types)[]],
  ),
  unique: z.boolean().optional(),
  nulls: z.int().min(0).max(100).optional(),
  ref: id.optional(),
  minPerParent: z.int().min(1).max(10000).optional(),
  after: z.object({ via: id, column: id }).optional(),
  sumOf: z
    .object({ table: id, via: id, quantity: id, lookup: id, price: id })
    .optional(),
  ruleDisabled: z.boolean().optional(),
  target: id.optional(),
  group: id.optional(),
  list: z.boolean().optional(),
  json: z.boolean().optional(),
  weights: z.array(z.number().min(0).max(100)).min(1).max(150).optional(),
  left: id.optional(),
  right: id.optional(),
  op: z.enum(["+", "-", "*", "/"]).optional(),
  min: z.int().min(-1000000).max(1000000).optional(),
  max: z.int().min(-1000000).max(1000000).optional(),
  precision: z.int().min(0).max(4).optional(),
  length: z.int().min(1).max(64).optional(),
  values: z
    .string()
    .max(4096)
    .regex(/^[^\x00-\x1F]*$/)
    .optional(),
  start: z.iso.date().optional(),
  end: z.iso.date().optional(),
});
export const schema = z
  .array(
    z.object({
      id,
      name: identifier,
      x: z.number().min(0).max(16000),
      y: z.number().min(0).max(60000),
      prisma: z
        .object({
          primary: z.array(id).max(128),
          unique: z.array(z.array(id).min(1).max(128)).max(128),
          view: z.boolean(),
          implicit: z
            .array(z.object({ field: id, ref: id, target: id }))
            .max(150)
            .optional(),
        })
        .optional(),
      count: z.int().min(1).max(10000),
      columns: z.array(column).min(1).max(128),
    }),
  )
  .min(1)
  .max(150);
export type Tables = z.infer<typeof schema>;
export type Column = z.infer<typeof column>;
type Scalar = string | number | boolean | null;
type Value = Scalar | Scalar[] | { value: Scalar };
export type Data = Record<string, Record<string, Value>[]>;
export const engine = "1.0";
function check(ok: unknown, message: string): asserts ok {
  if (!ok) throw new Problem(message);
}
const list = (s: string) => s.split("|");
const first = list(
  "Aarav|Mira|Aditya|Sofia|Priya|Rohan|Kai|Maya|Aisha|Lucas|Riya|Arjun|Ravi|Nora|Leo|Alex|Elena|Dev|Arya|Neha",
);
const last = list(
  "Das|Rao|Gupta|Singh|Patel|Chen|Kim|Smith|Nguyen|Reed|Kapoor|Khan|Roy|Park|Shah|Davis|Ali|Garcia|Martin|Sharma",
);
const pools: Partial<Record<Column["kind"], string[]>> = {
  "First name": first,
  "Last name": last,
  "Full name": first.flatMap((f) => last.map((l) => f + " " + l)),
  City: list(
    "Pune|Mumbai|Delhi|Jaipur|Bengaluru|London|Lisbon|Paris|Tokyo|Boston",
  ),
  Country: list("India|France|Japan|Canada|Spain|Germany|Brazil|Australia"),
  Company: list(
    "Vertex Labs|Northwind|Opal Studio|Ascent|Blue Peak|Kite Systems",
  ),
  Product: list(
    "Wireless Mouse|Travel Mug|Desk Lamp|Canvas Tote|USB Hub|Notebook|Keycap Set|Oak Stand|Trail Backpack|Cotton Tee|Headphones|Desk Mat",
  ),
  Category: list("Office|Electronics|Clothing|Home|Travel|Books"),
  Boolean: ["true", "false"],
};
function domain(c: Column) {
  const pool =
    c.kind === "Enum"
      ? [
          ...new Set(
            (c.values ?? "")
              .split(",")
              .map((s) => s.trim())
              .filter(Boolean),
          ),
        ]
      : c.kind === "Constant"
        ? [c.values || ""]
        : pools[c.kind];
  const scale = c.kind === "Decimal" ? 10 ** (c.precision ?? 2) : 1;
  const low = (c.min ?? 1) * scale;
  const start = Date.parse(c.start ?? "2024-01-01"),
    end = Date.parse(c.end ?? "2026-12-31");
  const step = c.kind === "Date" ? 86400000 : 1000;
  const size =
    pool?.length ??
    (["Decimal", "Integer"].includes(c.kind)
      ? (c.max ?? 100) * scale - low + 1
      : ["Date", "Timestamp"].includes(c.kind)
        ? (end - start) / step + 86400000 / step
        : c.kind === "String"
          ? Math.min(36 ** (c.length ?? 10), 2 ** 32)
          : 2 ** 32);
  return { pool, scale, low, start, step, size };
}
export function uniqueCapacity(column: Column) {
  return column.unique ? domain(column).size : Infinity;
}
function formulas(table: Tables[number]) {
  const columns = table.columns;
  const ordered: Column[] = [],
    active = new Set<string>();
  function visit(c: Column) {
    if (c.kind !== "Computed" || ordered.includes(c)) return;
    const label = table.name + "." + c.name;
    check(!active.has(c.id), label + ": circular calculation.");
    active.add(c.id);
    check(
      c.op && !c.unique && !c.nulls,
      label +
        ": choose an operation. Computed values inherit nulls and do not support uniqueness.",
    );
    for (const id of [c.left, c.right]) {
      const source = columns.find((x) => x.id === id);
      check(
        source &&
          ["Sequence", "Decimal", "Integer", "Computed"].includes(source.kind),
        label + ": select two numeric columns.",
      );
      visit(source);
    }
    active.delete(c.id);
    ordered.push(c);
  }
  columns.forEach(visit);
  return ordered;
}
export function order(tables: Tables) {
  const unique = (a: string[]) => new Set(a).size === a.length;
  check(
    unique(tables.map((t) => t.id)) &&
      unique(tables.map((t) => t.name.toLowerCase())),
    "Table names and IDs must be distinct.",
  );
  check(
    tables.reduce((s, t) => s + t.count, 0) <= 10000,
    "Limit the project to 10,000 rows.",
  );
  check(
    tables.reduce((s, t) => s + t.count * t.columns.length, 0) <= 80000,
    "Limit the project to 80,000 cells.",
  );
  const done = new Set<string>(),
    sorted: Tables = [];
  function visit(t: Tables[number], path: string[]) {
    if (done.has(t.id)) return;
    check(
      !path.includes(t.name),
      "Circular reference: " + [...path, t.name].join(" → "),
    );
    check(
      unique(t.columns.map((c) => c.id)) &&
        unique(t.columns.map((c) => c.name.toLowerCase())),
      t.name + ": duplicate column name or ID.",
    );
    if (t.prisma) {
      for (const field of [...t.prisma.primary, ...t.prisma.unique.flat()])
        check(
          t.columns.some((c) => c.id === field),
          t.name + ": missing key field " + field,
        );
    } else
      check(
        ["Sequence", "UUID"].includes(t.columns[0].kind) && !t.columns[0].nulls,
        t.name +
          ": the first column must be a non-null sequence or UUID primary key.",
      );
    for (const c of t.columns) {
      const label = t.name + "." + c.name;
      if (c.target) {
        const parent = tables.find((p) => p.id === c.ref);
        check(
          t.prisma &&
            c.group &&
            parent &&
            parent.columns.some((x) => x.id === c.target),
          label + ": missing referenced field.",
        );
        check(
          !c.unique || t.count <= parent.count,
          label + ": too few parent rows for unique references.",
        );
      }
      if (c.kind === "Date" || c.kind === "Timestamp")
        check(
          !c.start?.startsWith("0000") && !c.end?.startsWith("0000"),
          label + ": dates must be in year 1 or later.",
        );
      const { size, pool } = domain(c);
      if (c.weights) {
        check(
          c.kind === "Enum" &&
            !c.unique &&
            c.weights.length === pool?.length &&
            Math.abs(c.weights.reduce((a, b) => a + b, 0) - 100) < 1e-7,
          label +
            ": enter one weight per distinct enum value totaling 100%, with uniqueness off.",
        );
      }
      check(size > 0, label + ": check the range or enter enum values.");
      if (c.kind === "Reference") {
        const parent = tables.find((p) => p.id === c.ref);
        check(parent, label + ": choose a referenced table.");
        visit(parent, [...path, t.name]);
        check(
          !c.unique || t.count <= parent.count,
          label + ": too few parent rows for unique references.",
        );
      }
      check(
        !c.unique || t.count <= size,
        label + ": only " + size + " distinct values available.",
      );
    }
    formulas(t);
    sorted.push(t);
    done.add(t.id);
  }
  for (const t of tables) visit(t, []);
  return sorted;
}
function random(seed: number) {
  return () => {
    let x = (seed = (seed + 0x6d2b79f5) | 0);
    x = Math.imul(x ^ (x >>> 15), x | 1);
    x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}
function generator(
  c: Column,
  r: () => number,
  parent?: Record<string, Value>[],
  pk?: string,
) {
  const { pool, scale, low, start, step, size } = domain(c);
  const remaining = new Map<number, number>();
  let count = parent?.length ?? size;
  // Sparse Fisher-Yates sampling avoids retries even near capacity.
  function sample() {
    if (c.weights) {
      let n = r() * 100;
      for (const [i, w] of c.weights.entries()) if ((n -= w) < 0) return i;
      return c.weights.length - 1;
    }
    const i = Math.floor(r() * count);
    if (!c.unique) return i;
    const chosen = remaining.get(i) ?? i;
    count--;
    remaining.set(i, remaining.get(count) ?? count);
    return chosen;
  }
  return (row: number): Value => {
    if (c.nulls && r() * 100 < c.nulls) return null;
    const n = sample(),
      suffix = n.toString(36);
    if (pool) return c.kind === "Boolean" ? pool[n] === "true" : pool[n];
    switch (c.kind) {
      case "Sequence":
        return row + 1;
      case "Reference":
        return parent![n][pk!];
      case "Integer":
      case "Decimal":
        return (low + n) / scale;
      case "Date":
      case "Timestamp":
        return new Date(start + n * step)
          .toISOString()
          .slice(0, c.kind === "Date" ? 10 : 19);
      case "Email":
        return (
          first[n % first.length].toLowerCase() + "." + suffix + "@example.com"
        );
      case "Username":
        return "user_" + suffix;
      case "Phone":
        return "+1-555-" + String(n).padStart(10, "0");
      case "SKU":
        return "SKU-" + suffix.toUpperCase().padStart(6, "0");
      case "URL":
        return "https://example.com/" + suffix;
      case "UUID":
        return (
          Array.from({ length: 24 }, (_, i) =>
            i === 12 ? "4" : i === 16 ? "8" : Math.floor(r() * 16).toString(16),
          )
            .join("")
            .replace(/(.{8})(.{4})(.{4})(.{4})(.{4})/, "$1-$2-$3-$4-$5") +
          n.toString(16).padStart(8, "0")
        );
      default:
        return suffix.padStart(c.length ?? 10, "0");
    }
  };
}
type Table = Tables[number];
function field(table: Table, id: string, kinds: string[], label: string) {
  const c = table.columns.find((x) => x.id === id);
  check(
    c &&
      kinds.includes(c.kind) &&
      !c.list &&
      !c.json &&
      !c.target &&
      !c.nulls &&
      !table.prisma,
    label +
      ": expected a required " +
      kinds.join(" or ") +
      " field for " +
      table.name +
      "." +
      id +
      ".",
  );
  return c;
}
function related(tables: Tables, table: Table, id: string, label: string) {
  const key = field(table, id, ["Reference"], label);
  const parent = tables.find((t) => t.id === key.ref);
  check(parent && !parent.prisma, label + ": select a referenced table.");
  return { key, parent };
}
function indexRows(table: Table, data: Data) {
  const pk = table.columns[0].name;
  return new Map(data[table.name].map((row) => [row[pk], row]));
}

// Plan each constraint once, using stable IDs even when a user renames fields.
function relationalRules(
  tables: Tables,
  t: Table,
  data: Data,
  r: () => number,
) {
  const references: Array<() => void> = [];
  const dates: Array<() => void> = [];
  const totals: Array<() => void> = [];
  for (const c of t.columns) {
    const label = t.name + "." + c.name;
    if (c.minPerParent) {
      const { parent } = related(tables, t, c.id, label);
      const required = c.minPerParent * parent.count;
      check(
        t.count >= required,
        label +
          ": need at least " +
          required +
          " rows to provide " +
          c.minPerParent +
          " per " +
          parent.name +
          " row.",
      );
      if (!c.unique)
        references.push(() => {
          // Reserve shuffled slots for mandatory links. Remaining links stay random.
          const slots = data[t.name].slice();
          for (let i = 0; i < required; i++) {
            const j = i + Math.floor(r() * (slots.length - i));
            [slots[i], slots[j]] = [slots[j], slots[i]];
            slots[i][c.name] =
              data[parent.name][i % parent.count][parent.columns[0].name];
          }
        });
    }
    if (c.ruleDisabled) continue;
    if (c.after) {
      const dateKinds = ["Date", "Timestamp"];
      field(t, c.id, dateKinds, label);
      check(!c.unique, label + ": date constraints require uniqueness off.");
      const { parent, key } = related(tables, t, c.after.via, label);
      const source = field(parent, c.after.column, dateKinds, label);
      const { start, step, size } = domain(c);
      const end = start + size * step;
      dates.push(() => {
        const parents = indexRows(parent, data);
        for (const row of data[t.name]) {
          const value = parents.get(row[key.name])![source.name] as string;
          const instant = Date.parse(
            value + (source.kind === "Timestamp" ? "Z" : ""),
          );
          const earliest = Math.max(start, Math.ceil(instant / step) * step);
          check(
            earliest < end,
            label +
              ": date range ends before " +
              parent.name +
              "." +
              source.name +
              ".",
          );
          const time =
            earliest + Math.floor(r() * ((end - earliest) / step)) * step;
          row[c.name] = new Date(time)
            .toISOString()
            .slice(0, c.kind === "Date" ? 10 : 19);
        }
      });
    }
    if (c.sumOf) {
      field(t, c.id, ["Decimal"], label);
      check(!c.unique, label + ": derived totals require uniqueness off.");
      const rule = c.sumOf;
      const child = tables.find((x) => x.id === rule.table);
      check(child, label + ": missing detail table.");
      const { key, parent } = related(tables, child, rule.via, label);
      check(
        parent === t,
        label + ": detail rows must reference " + t.name + ".",
      );
      const qty = field(child, rule.quantity, ["Integer"], label);
      const lookup = related(tables, child, rule.lookup, label);
      const price = field(
        lookup.parent,
        rule.price,
        ["Decimal", "Integer"],
        label,
      );
      check(
        !price.sumOf || price.ruleDisabled,
        label + ": price cannot itself be a derived total.",
      );
      const scale =
        10 ** (price.kind === "Integer" ? 0 : (price.precision ?? 2));
      totals.push(() => {
        const prices = indexRows(lookup.parent, data);
        const sums = new Map<Value, number>();
        for (const line of data[child.name]) {
          const unit = prices.get(line[lookup.key.name])![price.name] as number;
          const id = line[key.name];
          const amount = Math.round(unit * scale) * (line[qty.name] as number);
          const sum = (sums.get(id) ?? 0) + amount;
          check(
            Number.isSafeInteger(amount) && Number.isSafeInteger(sum),
            label + ": total exceeds safe precision.",
          );
          sums.set(id, sum);
        }
        for (const row of data[t.name]) {
          const amount = sums.get(row[t.columns[0].name]) ?? 0;
          // Round in minor units before converting back to decimal.
          const precision = 10 ** (c.precision ?? 2);
          const divisor = scale / precision;
          row[c.name] =
            divisor > 1
              ? (Math.sign(amount) * Math.round(Math.abs(amount) / divisor)) /
                precision
              : amount / scale;
        }
      });
    }
  }
  return { references, dates, totals };
}
export function generate(tables: Tables, seed: number) {
  const data: Data = Object.create(null),
    r = random(seed);
  const totals: Array<() => void> = [];
  for (const t of order(tables)) {
    const rules = relationalRules(tables, t, data, r);
    totals.push(...rules.totals);
    const gens = t.columns.map((c, i) => {
      const p = tables.find((p) => p.id === c.ref && c.kind === "Reference");
      return generator(
        !t.prisma && !i && c.kind === "UUID" ? { ...c, unique: true } : c,
        r,
        p && data[p.name],
        p?.columns[0].name,
      );
    });
    data[t.name] = Array.from({ length: t.count }, (_, i) => {
      const row: Record<string, Value> = Object.fromEntries(
        t.columns.map((c, j) => [
          c.name,
          c.kind === "Computed" || c.target ? null : shape(c, gens[j](i)),
        ]),
      );
      return row;
    });
    // Dates depend on the final parent assignment, regardless of column order.
    for (const apply of rules.references) apply();
    for (const apply of rules.dates) apply();
  }
  for (const apply of totals) apply();
  for (const t of tables) {
    const calculations = formulas(t);
    const names = new Map(t.columns.map((c) => [c.id, c.name]));
    if (!calculations.length) continue;
    for (const row of data[t.name]) {
      for (const c of calculations) {
        const a = row[names.get(c.left!)!],
          b = row[names.get(c.right!)!];
        if (
          typeof a !== "number" ||
          typeof b !== "number" ||
          (c.op === "/" && b === 0)
        )
          continue;
        const n =
          c.op === "+"
            ? a + b
            : c.op === "-"
              ? a - b
              : c.op === "*"
                ? a * b
                : a / b;
        check(
          Number.isFinite(n) &&
            Math.abs(n) * 10 ** (c.precision ?? 2) <= Number.MAX_SAFE_INTEGER,
          t.name + "." + c.name + ": computed value exceeds safe precision.",
        );
        row[c.name] = Number(n.toFixed(c.precision ?? 2));
      }
    }
  }
  resolveRelations(tables, data, r);
  return data;
}
// Resolve physical columns after generating scalar keys. A cycle between
// models is fine unless the key values themselves depend on one another.
function resolveRelations(tables: Tables, data: Data, r: () => number) {
  const models = new Map(tables.map((t) => [t.id, t]));
  const done = new Set<Column>(),
    active = new Set<Column>();
  function fill(t: Tables[number], column: Column) {
    if (!column.target || done.has(column)) return;
    check(
      !active.has(column),
      t.name + "." + column.name + ": circular key dependency.",
    );
    active.add(column);
    const cols = t.columns.filter((x) => x.group === column.group && x.target);
    const parent = models.get(column.ref!)!;
    const targets = cols.map((c) => {
      const key = parent.columns.find((x) => x.id === c.target);
      check(key && c.ref === parent.id, "Invalid relation on " + t.name);
      fill(parent, key);
      return key;
    });
    const candidates = data[parent.name].filter((row) =>
      targets.every((k) => row[k.name] !== null),
    );
    const nullable = cols.every((c) => c.nulls);
    const skip = nullable ? Math.min(...cols.map((c) => c.nulls!)) : 0;
    const offset = Math.floor(r() * candidates.length);
    for (const [i, row] of data[t.name].entries()) {
      const source = candidates[(i + offset) % candidates.length];
      if (nullable && (!source || r() * 100 < skip)) continue;
      check(source, t.name + "." + column.name + ": no parent key available.");
      cols.forEach((c, j) => (row[c.name] = source[targets[j].name]));
    }
    active.delete(column);
    cols.forEach((c) => done.add(c));
  }
  for (const t of tables)
    if (t.prisma) {
      for (const c of t.columns) fill(t, c);
      const keys = [
        t.prisma.primary,
        ...t.prisma.unique,
        ...t.columns.filter((c) => c.unique).map((c) => [c.id]),
      ];
      for (const key of keys) {
        if (!key.length) continue;
        const names = key.map((id) => t.columns.find((c) => c.id === id)!.name);
        const seen = new Set<string>();
        for (const row of data[t.name]) {
          const values = names.map((n) => row[n]);
          if (values.includes(null)) {
            check(
              key !== t.prisma.primary,
              t.name + ": primary keys cannot be null.",
            );
            continue;
          }
          const token = JSON.stringify(values);
          check(
            !seen.has(token),
            t.name +
              ": duplicate key (" +
              names.join(", ") +
              "). Increase parent rows or adjust generators.",
          );
          seen.add(token);
        }
      }
    }
}
function shape(c: Column, v: Value): Value {
  if (v === null) return null;
  if (c.list) return [v as Scalar];
  if (c.json) return { value: v as Scalar };
  return v;
}
const quote = (s: string) => '"' + s + '"';
function sqlValue(v: Value): string {
  if (Array.isArray(v)) return "ARRAY[" + v.map(sqlValue).join(", ") + "]";
  if (v !== null && typeof v === "object") return sqlValue(JSON.stringify(v));
  return v === null
    ? "NULL"
    : typeof v === "string"
      ? "'" + v.replaceAll("'", "''") + "'"
      : String(v);
}
export function sql(tables: Tables, data: Data) {
  const deferred: string[] = [];
  return (
    "BEGIN;\nSET LOCAL standard_conforming_strings = on;\n" +
    order(tables)
      .map((t) => {
        const cols = t.columns.map((c, i) => {
          const p = tables.find((x) => x.id === c.ref);
          const fk =
            c.kind === "Reference" && p
              ? " REFERENCES " +
                quote(p.name) +
                "(" +
                quote(p.columns[0].name) +
                ")"
              : "";
          if (t.prisma) {
            let source = c;
            while (source.target)
              source = tables
                .find((x) => x.id === source.ref)!
                .columns.find((x) => x.id === source.target)!;
            return (
              quote(c.name) +
              " " +
              (source.json ? "JSONB" : types[source.kind]) +
              (source.list ? "[]" : "") +
              (c.unique && !t.prisma.primary.includes(c.id) ? " UNIQUE" : "") +
              (!c.nulls && c.kind !== "Computed" ? " NOT NULL" : "") +
              fk
            );
          }
          return (
            quote(c.name) +
            " " +
            (c.kind === "Reference" && p
              ? types[p.columns[0].kind]
              : types[c.kind]) +
            (!i
              ? " PRIMARY KEY"
              : (c.unique ? " UNIQUE" : "") +
                (!c.nulls && c.kind !== "Computed" ? " NOT NULL" : "")) +
            fk
          );
        });
        const name = quote(t.name);
        if (t.prisma) {
          const names = (table: Tables[number], ids: string[]) =>
            ids
              .map((id) => quote(table.columns.find((c) => c.id === id)!.name))
              .join(", ");
          const { primary, unique } = t.prisma;
          if (primary.length)
            cols.push("PRIMARY KEY (" + names(t, primary) + ")");
          for (const key of unique) cols.push("UNIQUE (" + names(t, key) + ")");
          for (const group of new Set(
            t.columns.filter((c) => c.target).map((c) => c.group),
          )) {
            const refs = t.columns.filter((c) => c.group === group && c.target);
            const parent = tables.find((p) => p.id === refs[0].ref)!;
            deferred.push(
              "ALTER TABLE " +
                name +
                " ADD FOREIGN KEY (" +
                names(
                  t,
                  refs.map((c) => c.id),
                ) +
                ") REFERENCES " +
                quote(parent.name) +
                " (" +
                names(
                  parent,
                  refs.map((c) => c.target!),
                ) +
                ");",
            );
          }
        }
        return (
          "CREATE TABLE " +
          name +
          " (\n  " +
          cols.join(",\n  ") +
          "\n);\nINSERT INTO " +
          name +
          " (" +
          t.columns.map((c) => quote(c.name)).join(", ") +
          ") VALUES\n" +
          data[t.name]
            .map(
              (row) =>
                "(" +
                t.columns.map((c) => sqlValue(row[c.name])).join(", ") +
                ")",
            )
            .join(",\n") +
          ";"
        );
      })
      .join("\n") +
    "\n" +
    deferred.join("\n") +
    "\nCOMMIT;"
  );
}
export function csv(rows: Data[string]) {
  const cell = (v: Value) =>
    v === null
      ? ""
      : '"' +
        (typeof v === "object" ? JSON.stringify(v) : String(v)).replaceAll(
          '"',
          '""',
        ) +
        '"';
  return [Object.keys(rows[0]), ...rows.map(Object.values)]
    .map((row) => row.map(cell).join(","))
    .join("\r\n");
}
