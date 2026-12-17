import { Column, Tables, Problem, schema, order } from "./engine";
function requireSQL(ok: unknown, msg: string): asserts ok {
  if (!ok) throw new Problem(msg);
}
// Tokenize before splitting so comments, quoted strings and numeric precision
// cannot introduce spurious columns or statements.
function split(sql: string) {
  const statements: string[][] = [];
  let current: string[] = [];
  const re =
    /\s+|--[^\n]*|\/\*[\s\S]*?\*\/|'(?:''|[^'])*'|"(?:""|[^"])*"|`[^`]*`|[a-zA-Z_0-9$]+|[^\s]/gy;
  for (const match of sql.matchAll(re)) {
    const word = match[0];
    if (/^\s|^--|^\/\*/.test(word)) continue;
    requireSQL(!["'", '"', "`"].includes(word), "Unclosed SQL quote.");
    if (word === ";") {
      if (current.length) statements.push(current);
      current = [];
    } else current.push(word);
  }
  if (current.length) statements.push(current);
  return statements;
}
function parts(tokens: string[]) {
  let depth = 0,
    start = 0;
  const result: string[][] = [];
  for (const [i, token] of tokens.entries()) {
    if (token === "(") depth++;
    if (token === ")") depth--;
    requireSQL(depth >= 0, "Unexpected closing parenthesis.");
    if (!depth && token === ",") {
      result.push(tokens.slice(start, i));
      start = i + 1;
    }
  }
  requireSQL(!depth, "Unclosed parentheses in table definition.");
  result.push(tokens.slice(start));
  return result;
}
function identifier(token: string) {
  requireSQL(token, "Expected SQL identifier.");
  const name = /^["`]/.test(token) ? token.slice(1, -1) : token.toLowerCase();
  requireSQL(
    /^[a-z_]\w{0,62}$/i.test(name),
    "Unsupported identifier " +
      token +
      ". Use letters, digits and underscores.",
  );
  return name;
}
function field(name: string, tokens: string[]): Partial<Column> {
  const type = tokens[0]?.toUpperCase();
  const size = tokens[1] === "(" ? Number(tokens[2]) : undefined;
  if (
    [
      "SMALLSERIAL",
      "SERIAL",
      "BIGSERIAL",
      "SMALLINT",
      "INTEGER",
      "INT",
      "BIGINT",
      "INT4",
      "INT8",
      "TINYINT",
      "MEDIUMINT",
    ].includes(type)
  )
    return { kind: "Integer" };
  if (
    ["NUMERIC", "DECIMAL", "REAL", "DOUBLE", "FLOAT", "MONEY"].includes(type)
  ) {
    const precision = tokens[3] === "," ? Number(tokens[4]) : size ? 0 : 2;
    requireSQL(
      precision <= 4 && precision >= 0 && (!size || size > precision),
      name + ": unsupported decimal precision.",
    );
    return {
      kind: "Decimal",
      precision,
      min: 0,
      max: size ? Math.min(500, 10 ** (size - precision) - 1) : 500,
    };
  }
  if (type === "UUID") return { kind: "UUID" };
  if (["BOOLEAN", "BOOL"].includes(type)) return { kind: "Boolean" };
  if (type === "DATE") return { kind: "Date" };
  if (["DATETIME", "TIMESTAMP", "TIMESTAMPTZ"].includes(type))
    return { kind: "Timestamp" };
  if (type === "ENUM") {
    const end = tokens.indexOf(")");
    const values = tokens
      .slice(2, end)
      .filter((x) => x !== ",")
      .map((x) => x.slice(1, -1).replaceAll("''", "'"));
    requireSQL(
      end > 1 && values.every((v) => v && !v.includes(",")),
      name + ": use simple enum strings.",
    );
    return { kind: "Enum", values: values.join(",") };
  }
  requireSQL(
    [
      "TEXT",
      "VARCHAR",
      "CHAR",
      "CHARACTER",
      "LONGTEXT",
      "MEDIUMTEXT",
      "NVARCHAR",
    ].includes(type),
    name + ": unsupported SQL type " + type,
  );
  const hint: Record<string, string> = {
    email: "Email",
    email_address: "Email",
    username: "Username",
    name: "Full name",
    full_name: "Full name",
    first_name: "First name",
    last_name: "Last name",
    phone: "Phone",
    city: "City",
    country: "Country",
    company: "Company",
    sku: "SKU",
    url: "URL",
  };
  const kind = Object.hasOwn(hint, name.toLowerCase())
    ? (hint[name.toLowerCase()] as Column["kind"])
    : undefined;
  return kind && (!size || size >= 32)
    ? { kind }
    : { kind: "String", length: Math.min(size || 12, 64) };
}
type Link = { from: string; parent: string; target?: string };
export function importSQL(sql: string, rowCounts?: ReadonlyMap<string, number>) {
  const warnings = new Set<string>();
  const tables: Tables = [];
  const links = new Map<string, Link[]>();
  const alterations: string[][] = [];
  for (const statement of split(sql)) {
    const upper = statement.map((t) => t.toUpperCase());
    if (upper[0] === "ALTER" && upper[1] === "TABLE") {
      alterations.push(statement);
      continue;
    }
    requireSQL(
      upper[0] === "CREATE" && upper[1] === "TABLE",
      "Paste CREATE TABLE statements and optional ALTER TABLE ADD FOREIGN KEY constraints only.",
    );
    let i = upper.slice(2, 5).join(" ") === "IF NOT EXISTS" ? 5 : 2;
    if (statement[i + 1] === ".") {
      i += 2;
      warnings.add(
        "Schema qualifiers are dropped. Table names must be distinct.",
      );
    }
    const name = identifier(statement[i++]);
    requireSQL(
      statement[i] === "(" && statement.at(-1) === ")",
      name + ": expected a parenthesized column list.",
    );
    const columns: Column[] = [],
      primary: string[] = [],
      unique: string[] = [],
      refs: Link[] = [];
    function reference(from: string, tail: string[]) {
      const idx = tail.findIndex((t) => t.toUpperCase() === "REFERENCES");
      requireSQL(idx >= 0, "Missing REFERENCES for " + from);
      const j = idx + (tail[idx + 2] === "." ? 3 : 1);
      requireSQL(
        tail[j + 1] !== "(" || tail[j + 3] === ")",
        "Composite references are unsupported.",
      );
      refs.push({
        from,
        parent: identifier(tail[j]),
        target: tail[j + 1] === "(" ? identifier(tail[j + 2]) : undefined,
      });
    }
    const definitions = parts(statement.slice(i + 1, -1));
    for (let d of definitions) {
      if (d[0]?.toUpperCase() === "CONSTRAINT") d = d.slice(2);
      const u = d.map((t) => t.toUpperCase());
      if (["PRIMARY", "FOREIGN", "UNIQUE"].includes(u[0])) {
        const bracket = d.indexOf("(");
        requireSQL(
          bracket > 0 && d[bracket + 2] === ")",
          name + ": only single-column keys are supported.",
        );
        const key = identifier(d[bracket + 1]);
        if (u[0] === "PRIMARY") primary.push(key);
        else if (u[0] === "UNIQUE") unique.push(key);
        else reference(key, d);
        continue;
      }
      if (["CHECK", "INDEX", "KEY"].includes(u[0])) {
        warnings.add("Indexes and CHECK expressions are not reproduced.");
        continue;
      }
      const n = identifier(d[0]),
        spec = field(n, d.slice(1));
      const attrs = u.slice(2).join(" ");
      if (/\bPRIMARY KEY\b/.test(attrs)) primary.push(n);
      if (u.includes("UNIQUE")) unique.push(n);
      if (u.includes("REFERENCES")) reference(n, d);
      if (
        u.some((s) =>
          [
            "DEFAULT",
            "CHECK",
            "GENERATED",
            "COLLATE",
            "UNSIGNED",
            "UPDATE",
            "DELETE",
          ].includes(s),
        )
      )
        warnings.add(
          "Defaults, checks, collations, unsigned ranges and referential actions use generator settings instead.",
        );
      columns.push({
        id: "c" + columns.length,
        name: n,
        kind: "String",
        ...spec,
        nulls: attrs.includes("NOT NULL") ? 0 : 10,
      });
    }
    requireSQL(
      primary.length === 1,
      name + ": provide a single integer or UUID primary key.",
    );
    const key = columns.find((c) => c.name === primary[0]);
    requireSQL(
      key && ["Integer", "UUID"].includes(key.kind),
      name + ": expected an integer or UUID primary key.",
    );
    for (const key of unique) {
      const c = columns.find((c) => c.name === key);
      requireSQL(c, "Unknown UNIQUE column " + key);
      c.unique = true;
    }
    const index = tables.length;
    requireSQL(index < 10, "Import up to ten tables.");
    const t = {
      id: "table" + index,
      name,
      x: 35 + (index % 3) * 330,
      y:
        35 +
        Math.floor(index / 3) *
          Math.max(340, ...tables.map((t) => t.columns.length * 32 + 125)),
      count: rowCounts?.get(name) ?? 100,
      columns: [
        {
          id: "pk",
          name: key.name,
          kind: key.kind === "UUID" ? ("UUID" as const) : ("Sequence" as const),
        },
        ...columns.filter((c) => c !== key),
      ],
    };
    tables.push(t);
    links.set(name, refs);
  }
  requireSQL(tables.length, "No CREATE TABLE statements found.");
  for (const a of alterations) {
    const u = a.map((t) => t.toUpperCase());
    const i = u.indexOf("FOREIGN"),
      j = u.indexOf("REFERENCES");
    const refs = links.get(identifier(a[a[3] === "." ? 4 : 2]));
    requireSQL(
      refs &&
        u.includes("ADD") &&
        i >= 0 &&
        u[i + 2] === "(" &&
        u[i + 4] === ")" &&
        j === i + 5 &&
        u[j + 2] === "(" &&
        u[j + 4] === ")" &&
        !u.includes(","),
      "Only single-column ALTER TABLE ADD FOREIGN KEY is supported.",
    );
    refs.push({
      from: identifier(a[i + 3]),
      parent: identifier(a[j + 1]),
      target: identifier(a[j + 3]),
    });
  }
  const stride = Math.max(
    340,
    ...tables.map((t) => t.columns.length * 32 + 125),
  );
  for (const [i, t] of tables.entries()) {
    t.y = 35 + Math.floor(i / 3) * stride;
    for (const link of links.get(t.name)!) {
      const c = t.columns.find((x) => x.name === link.from);
      const parent = tables.find((x) => x.name === link.parent);
      requireSQL(
        c &&
          c.id !== "pk" &&
          parent &&
          (!link.target || link.target === parent.columns[0].name),
        t.name +
          "." +
          link.from +
          ": reference must point to a supplied primary key.",
      );
      requireSQL(
        (parent.columns[0].kind === "UUID" ? "UUID" : "Integer") === c.kind,
        "Incompatible reference type for " + c.name,
      );
      c.kind = "Reference";
      c.ref = parent.id;
    }
  }
  const config = schema.parse(tables);
  order(config);
  return { tables: config, warnings: [...warnings] };
}
