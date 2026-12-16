import { expect, it } from "vitest";
import { importPrisma } from "../src/prisma-import";
import { generate, sql } from "../src/engine";
it.each(['// url = env("NOT_IN_SCHEMA")', 'url = env("DATABASE_URL")'])(
  "imports a datasource with %s and respects a mapped enum key",
  (setting) => {
    const input = `generator client {
  provider = "prisma-client"
  output = "../src/generated/prisma"
}
datasource db {
  provider = "postgresql"
  ${setting}
}
enum Source {
  BOOKING @map("booking")
  PAYMENTS @map("payments")
  SECURITY @map("security")
  GROWTH @map("growth")
  OPS @map("ops")
  @@map("source")
}
model SourceControl {
  source Source @id
  paused Boolean @default(false)
  audit Audit?
  @@map("source_controls")
}
model Audit {
  id String @id
  source Source @unique
  control SourceControl @relation(fields: [source], references: [source])
}
model Log {
  id String @id
  source Source
}`;
    const { tables } = importPrisma(input);
    const data = generate(tables, 42);
    expect(data.source_controls.map((row) => row.source).sort()).toEqual([
      "booking",
      "growth",
      "ops",
      "payments",
      "security",
    ]);
    expect(data.Audit).toHaveLength(5);
    expect(data.Log).toHaveLength(100);
    expect(() =>
      generate(
        tables.map((t) =>
          t.name === "source_controls" ? { ...t, count: 6 } : t,
        ),
        42,
      ),
    ).toThrow(/5 distinct/);
  },
);
const fixture = `
enum Status {
 OPEN @map("available")
 CLOSED @map("unavailable")
}
model Parent {
 id String @id @default(uuid())
 slug String @unique
 status Status
 tags String[]
 settings Json?
 children Child[]
 @@map("parents")
}
model Child {
 parentSlug String
 parent Parent @relation(fields: [parentSlug], references: [slug])
 number Int
 @@id([parentSlug,number])
}
model Directory {
 id Int @id
 parentId Int?
 parent Directory? @relation("tree", fields: [parentId], references: [id])
 children Directory[] @relation("tree")
}
`;
it("handles mapped names, enums, lists, composite keys, alternate targets and recursive models", () => {
  const { tables } = importPrisma(fixture);
  const data = generate(tables, 42);
  expect(data).toEqual(generate(tables, 42));
  expect(
    data.parents.every(
      (r) =>
        ["available", "unavailable"].includes(String(r.status)) &&
        Array.isArray(r.tags),
    ),
  ).toBe(true);
  expect(
    data.Child.every((c) => data.parents.some((p) => p.slug === c.parentSlug)),
  ).toBe(true);
  expect(
    data.Directory.every(
      (d) =>
        d.parentId === null || data.Directory.some((p) => p.id === d.parentId),
    ),
  ).toBe(true);
  expect(sql(tables, data)).toContain('PRIMARY KEY ("parentSlug", "number")');
});
it("rejects incomplete models without executing generator directives", () => {
  expect(() => importPrisma("model User {\n id MissingType @id\n}")).toThrow(
    /Invalid Prisma/,
  );
});
it.skipIf(!process.env.FIXTURE_SCHEMA)(
  "accepts the full local schema when the test file is supplied",
  () => {
    if (!process.env.FIXTURE_SCHEMA) return;
    const { readFileSync } = require("node:fs");
    const { tables, summary } = importPrisma(
      readFileSync(process.env.FIXTURE_SCHEMA, "utf8"),
    );
    expect(summary).toEqual({ models: 100, enums: 46, views: 2 });
    expect(tables.flatMap((t) => t.prisma?.implicit ?? [])).toHaveLength(2);
    expect(tables.find((t) => t.id === "EventType")?.columns.length).toBe(85);
    const data = generate(tables, 42);
    for (const t of tables) {
      for (const c of t.columns.filter((c) => c.target)) {
        const parent = tables.find((p) => p.id === c.ref)!;
        const key = parent.columns.find((k) => k.id === c.target)!;
        const ids = new Set(data[parent.name].map((r) => r[key.name]));
        if (
          !data[t.name].every((r) => r[c.name] === null || ids.has(r[c.name]))
        )
          throw new Error(t.name + "." + c.name);
      }
    }
    expect(Object.keys(data)).toHaveLength(102);
  },
);
