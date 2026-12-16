import { get_dmmf } from "@prisma/prisma-schema-wasm";
import {
  Column,
  Tables,
  Problem,
  schema,
  order,
  uniqueCapacity,
} from "./engine";
type Field = {
  name: string;
  dbName?: string;
  type: string;
  kind: string;
  isId: boolean;
  isList: boolean;
  isRequired: boolean;
  isUnique: boolean;
  default?: { name?: string };
  nativeType?: string[];
  relationName?: string;
  relationFromFields?: string[];
  relationToFields?: string[];
};
type Model = {
  name: string;
  dbName?: string;
  fields: Field[];
  primaryKey?: { fields: string[] };
  uniqueFields: string[][];
};
type ModelSet = {
  models: Model[];
  enums: { name: string; values: { name: string; dbName?: string }[] }[];
};
function metadataSchema(source: string) {
  // Prisma 7 moves connection URLs into config. The bundled metadata parser
  // still requires a URL declaration. Keep the input and any existing URL intact.
  const placeholder = 'url = env("FIXTUREFORGE_METADATA_URL")';
  const declaration = /^[ \t]*datasource\s+\w+\s*\{/m.exec(source);
  if (!declaration)
    return (
      'datasource db {\n provider = "postgresql"\n ' +
      placeholder +
      "\n}\n" +
      source
    );
  const start = declaration.index + declaration[0].length;
  const end = source.slice(start).search(/^[ \t]*\}/m);
  if (end < 0 || /^[ \t]*url\s*=/m.test(source.slice(start, start + end)))
    return source;
  return source.slice(0, start) + "\n  " + placeholder + source.slice(start);
}
function parse(source: string): ModelSet {
  try {
    return JSON.parse(
      get_dmmf(JSON.stringify({ prismaSchema: metadataSchema(source) })),
    ).datamodel;
  } catch (e) {
    let message = (e as Error).message;
    try {
      message = JSON.parse(message).message || message;
    } catch {}
    const detail = message
      .replace(/\x1b\[[0-9;]*m/g, "")
      .split("\n")
      .filter(
        (line: string) => line.startsWith("error:") || line.includes("-->"),
      )
      .slice(0, 4)
      .join(" ");
    throw new Problem(
      "Invalid Prisma schema. " +
        (detail || "Check the model definitions, field types and relations."),
    );
  }
}
export function importPrisma(source: string) {
  const { models, enums } = parse(source);
  if (!models.length || models.length > 150)
    throw new Problem("Import between 1 and 150 models and views.");
  const modelMap = new Map(models.map((m) => [m.name, m]));
  // Prisma stores implicit many-to-many relations on two virtual list fields.
  // Keep one diagram edge without manufacturing a physical column or join table.
  const pairs = new Map<string, { model: string; field: string }>();
  const implicit = new Map<
    string,
    { field: string; ref: string; target: string }[]
  >();
  for (const model of models)
    for (const field of model.fields) {
      if (
        field.kind !== "object" ||
        !field.isList ||
        !field.relationName ||
        field.relationFromFields?.length
      )
        continue;
      const other = pairs.get(field.relationName);
      if (!other) {
        pairs.set(field.relationName, { model: model.name, field: field.name });
        continue;
      }
      const edges = implicit.get(other.model) ?? [];
      edges.push({ field: other.field, ref: model.name, target: field.name });
      implicit.set(other.model, edges);
    }
  const choices = new Map(
    enums.map((e) => [
      e.name,
      e.values.map((v) => v.dbName ?? v.name).join(","),
    ]),
  );
  const views = new Set(
    Array.from(source.matchAll(/^\s*view\s+(\w+)/gm), (m) => m[1]),
  );
  const width = Math.ceil(Math.sqrt(models.length));
  const heights = Array<number>(width).fill(35);
  const total = models.reduce(
    (s, m) => s + m.fields.filter((f) => f.kind !== "object").length,
    0,
  );
  const count = Math.min(
    models.length > 20 ? 10 : 100,
    Math.floor(80000 / total),
    Math.floor(10000 / models.length),
  );
  const tables: Tables = models.map((m) => {
    const fields = m.fields.filter((f) => f.kind !== "object");
    const primary =
      m.primaryKey?.fields ?? fields.filter((f) => f.isId).map((f) => f.name);
    const unique = m.uniqueFields.filter((key) => key.length > 1);
    const columns = fields.map((f): Column => {
      const c: Column = {
        id: f.name,
        name: f.dbName ?? f.name,
        kind: "String",
      };
      if (!f.isRequired && !f.isList) c.nulls = 10;
      if (
        f.isUnique ||
        m.uniqueFields.some((k) => k.length === 1 && k[0] === f.name) ||
        (primary.length === 1 && primary[0] === f.name)
      )
        c.unique = true;
      if (f.isList) c.list = true;
      if (f.kind === "enum") {
        c.kind = "Enum";
        c.values = choices.get(f.type);
      } else
        switch (f.type) {
          case "Int":
          case "BigInt":
            c.kind =
              f.isId || f.default?.name === "autoincrement"
                ? "Sequence"
                : "Integer";
            c.max = 100000;
            break;
          case "Float":
          case "Decimal":
            c.kind = "Decimal";
            break;
          case "Boolean":
            c.kind = "Boolean";
            break;
          case "DateTime":
            c.kind = f.nativeType?.[0] === "Date" ? "Date" : "Timestamp";
            break;
          case "Json":
            c.json = true;
            break;
          case "String":
            if (f.nativeType?.[0] === "Uuid" || f.default?.name === "uuid")
              c.kind = "UUID";
            else if (/^email$/i.test(f.name)) c.kind = "Email";
            else if (/^username$/i.test(f.name)) c.kind = "Username";
            else if (/^name$/i.test(f.name) && !c.unique) c.kind = "Full name";
            else if (/url$/i.test(f.name)) c.kind = "URL";
            break;
          default:
            throw new Problem(
              "Unsupported field type " +
                m.name +
                "." +
                f.name +
                " (" +
                f.type +
                ").",
            );
        }
      return c;
    });
    for (const rel of m.fields.filter((f) => f.relationFromFields?.length)) {
      const parent = modelMap.get(rel.type);
      rel.relationFromFields!.forEach((name, j) => {
        const col = columns.find((c) => c.id === name),
          target = rel.relationToFields?.[j];
        if (!parent || !col || !target || col.ref)
          throw new Problem(
            "Unresolved or overlapping relation " + m.name + "." + rel.name,
          );
        col.ref = parent.name;
        col.target = target;
        col.group = rel.name;
      });
    }
    const lane = heights.indexOf(Math.min(...heights));
    const y = heights[lane];
    heights[lane] += columns.length * 32 + 145;
    return {
      id: m.name,
      name: m.dbName ?? m.name,
      count: Math.min(count, ...columns.map(uniqueCapacity)),
      x: 35 + lane * 340,
      y,
      columns,
      prisma: {
        primary,
        unique,
        view: views.has(m.name),
        implicit: implicit.get(m.name),
      },
    };
  });
  // A unique foreign key cannot consume more distinct values than its parent.
  const byId = new Map(tables.map((t) => [t.id, t]));
  for (let pass = 0; pass < tables.length; pass++) {
    let changed = false;
    for (const table of tables)
      for (const column of table.columns) {
        if (!column.unique || !column.ref) continue;
        const parent = byId.get(column.ref)!;
        if (parent.count < table.count) {
          table.count = parent.count;
          changed = true;
        }
      }
    if (!changed) break;
  }
  const config = schema.parse(tables);
  order(config);
  const warnings = [
    "Prisma models use mapped database names. Dashed lines show implicit many-to-many relations. Their join tables are not generated. Defaults, indexes and native types are approximated for fixtures.",
  ];
  for (const table of config)
    if (table.count < count)
      warnings.push(
        `${table.name} starts with ${table.count} rows to respect its unique keys.`,
      );
  if (views.size)
    warnings.push(
      "Views are generated as standalone sample tables, without executing view queries.",
    );
  return {
    tables: config,
    warnings,
    summary: {
      models: models.length - views.size,
      views: views.size,
      enums: enums.length,
    },
  };
}
