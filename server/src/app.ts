import "dotenv/config";
import express, { Request, Response, ErrorRequestHandler } from "express";
import cookies from "cookie-parser";
import { accounts, uid } from "./accounts";
import { teams, access, membership, projectRole } from "./team";
import { gemini } from "./gemini";
import { randomBytes } from "node:crypto";

import { PrismaClient, Prisma } from "@prisma/client";
import { z } from "zod";
import {
  schema,
  order,
  types,
  generate,
  engine,
  Problem,
  sql,
  csv,
} from "./engine";
const secret = process.env.JWT_SECRET!;
if (!secret || secret.length < 32)
  throw new Error("Set JWT_SECRET to at least 32 characters.");
export const db = new PrismaClient();
export const app = express();
app.disable("x-powered-by");
app.use(express.json({ limit: "2mb" }), cookies(), (req, res, next) => {
  res.set("Cache-Control", "no-store");
  if (req.method !== "GET" && !req.is("application/json"))
    throw new Problem("Use application/json.", 415);
  if (req.headers["sec-fetch-site"] === "cross-site")
    throw new Problem("Cross-site request denied.", 403);
  next();
});
accounts(app, db, secret);
teams(app, db);
gemini(app, secret);
app.get("/api/types", (_, res) => {
  res.json(types);
});
const name = z.string().trim().min(1).max(80);
const details = z.object({
  name,
  description: z.string().trim().max(300).default(""),
});
const latest = {
  versions: { orderBy: { revision: "desc" as const }, take: 1 },
};
async function project(userId: string, id: string) {
  return db.project.findUniqueOrThrow({
    where: { id, userId },
    include: latest,
  });
}
app.get("/api/projects", async (req, res) => {
  const userId = uid(req);
  const projects = await db.project.findMany({
    where: access(userId),
    orderBy: { updatedAt: "desc" },
    include: {
      ...latest,
      user: { select: { name: true } },
      members: {
        where: { userId: { not: null } },
        select: { userId: true, role: true, user: { select: { name: true } } },
      },
    },
  });
  const totals = await db.generation.aggregate({
    where: { version: { project: access(userId) } },
    _sum: { rows: true },
    _count: true,
  });
  res.json({
    projects: projects.map(({ versions, members, user, ...p }) => ({
      people: [user.name, ...members.map((m) => m.user!.name)].map((name) =>
        name
          .trim()
          .split(/\s+/)
          .slice(0, 2)
          .map((word) => word[0])
          .join("")
          .toUpperCase(),
      ),
      role: projectRole(
        p.userId,
        userId,
        members.filter((m) => m.userId === userId),
      ),
      ...p,
      tables: (versions[0].config as unknown[]).length,
      summary: (versions[0].config as unknown as z.infer<typeof schema>).map(
        ({ id, name, count, x, y, columns }) => ({
          id,
          name,
          count,
          x,
          y,
          refs: columns.flatMap((c) => (c.ref ? [c.ref] : [])),
        }),
      ),
    })),
    rows: totals._sum.rows ?? 0,
    runs: totals._count,
  });
});
app.post("/api/projects", async (req, res) => {
  const userId = uid(req),
    meta = details.parse(req.body),
    config = schema.parse(req.body.tables);
  order(config);
  const project = await db.project.create({
    data: { userId, ...meta, versions: { create: { revision: 1, config } } },
    include: latest,
  });
  res.json({ ...project, role: "owner" });
});
app.get("/api/projects/:id", async (req, res) => {
  const userId = uid(req);
  const p = await db.project.findUniqueOrThrow({
    where: { id: req.params.id, ...access(userId) },
    include: { ...latest, ...membership(userId) },
  });
  res.json({ ...p, role: projectRole(p.userId, userId, p.members) });
});
app.patch("/api/projects/:id", async (req, res) => {
  res.json(
    await db.project.update({
      where: { id: req.params.id, userId: uid(req) },
      data: details.partial().parse(req.body),
    }),
  );
});
app.delete("/api/projects/:id", async (req, res) => {
  await db.project.delete({ where: { id: req.params.id, userId: uid(req) } });
  res.json(null);
});
app.post("/api/projects/:id/duplicate", async (req, res) => {
  const userId = uid(req),
    p = await project(userId, req.params.id);
  res.json(
    await db.project.create({
      data: {
        userId,
        name: p.name.slice(0, 73) + " (copy)",
        description: p.description,
        versions: {
          create: {
            revision: 1,
            config: p.versions[0].config as Prisma.InputJsonValue,
          },
        },
      },
    }),
  );
});
app.put("/api/projects/:id/schema", async (req, res) => {
  const userId = uid(req),
    id = req.params.id,
    revision = z.int().positive().parse(req.body.revision),
    config = schema.parse(req.body.tables);
  order(config);
  const p = await db.project.findUniqueOrThrow({
    where: { id, ...access(userId, true) },
  });
  if (p.revision !== revision)
    throw new Problem("Project changed elsewhere. Reload before saving.", 409);
  const updated = await db.project.update({
    where: { id, ...access(userId, true), revision },
    data: {
      revision: { increment: 1 },
      versions: { create: { revision: revision + 1, config } },
    },
    select: { userId: true, revision: true, ...membership(userId) },
  });
  res.json({
    revision: updated.revision,
    role: projectRole(updated.userId, userId, updated.members),
  });
});
app.get("/api/generations", async (req, res) => {
  res.json(
    await db.generation.findMany({
      where: {
        version: {
          project: {
            ...access(uid(req)),
            id: z.string().optional().parse(req.query.projectId),
          },
        },
      },
      orderBy: { createdAt: "desc" },
      take: 100,
      include: {
        version: {
          select: {
            project: { select: { id: true, name: true } },
            revision: true,
          },
        },
      },
    }),
  );
});
app.get("/api/generations/:id", async (req, res) => {
  const run = await db.generation.findUniqueOrThrow({
    where: { id: req.params.id, version: { project: access(uid(req)) } },
    include: { version: true },
  });
  if (run.engine !== engine)
    throw new Problem("This engine version is unavailable.");
  res.json({ tables: run.version.config, seed: run.seed });
});
import { createHash } from "node:crypto";
import { importSQL } from "./import";
import { importPrisma } from "./prisma-import";
app.post("/api/schema/import", (req, res) => {
  const source = z.string().trim().min(1).max(500000).parse(req.body.sql);
  const prisma = /^\s*(model|datasource|generator|view|enum)\s+\w+\s*\{/m.test(
    source,
  );
  res.json(prisma ? importPrisma(source) : importSQL(source));
});
const keyFields = {
  id: true,
  name: true,
  prefix: true,
  createdAt: true,
  lastUsedAt: true,
};
function digest(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
app.get("/api/projects/:id/keys", async (req, res) => {
  const p = await project(uid(req), req.params.id);
  res.json(
    await db.apiKey.findMany({
      where: { projectId: p.id },
      select: keyFields,
      orderBy: { createdAt: "desc" },
    }),
  );
});
app.post("/api/projects/:id/keys", async (req, res) => {
  const p = await project(uid(req), req.params.id);
  const token = "ff_" + randomBytes(32).toString("hex");
  const key = await db.apiKey.create({
    data: {
      projectId: p.id,
      name: name.parse(req.body.name),
      prefix: token.slice(0, 11),
      digest: digest(token),
    },
    select: keyFields,
  });
  res.status(201).json({ ...key, token });
});
app.delete("/api/projects/:id/keys/:key", async (req, res) => {
  const p = await project(uid(req), req.params.id);
  await db.apiKey.delete({ where: { id: req.params.key, projectId: p.id } });
  res.json(null);
});
async function fromKey(req: Request, id?: string) {
  const token = req
    .get("Authorization")
    ?.match(/^Bearer (ff_[a-f0-9]{64})$/i)?.[1];
  if (!token) throw new Problem("A project API key is required.", 401);
  const key = await db.apiKey.findUnique({
    where: { digest: digest(token) },
    include: { project: { include: latest } },
  });
  if (!key || (id !== undefined && id !== key.projectId))
    throw new Problem("Invalid key for this project.", 401);
  await db.apiKey.update({
    where: { id: key.id },
    data: { lastUsedAt: new Date() },
  });
  return key.project;
}
app.post("/api/schema/validate", (req, res) => {
  res.json({ order: order(schema.parse(req.body.tables)).map((t) => t.name) });
});
app.post(
  ["/api/generate", "/api/generate/preview", "/api/export", "/api/v1/generate"],
  async (req, res) => {
    const body = z
      .object({
        seed: z.int().min(0).max(2147483647),
        projectId: z.string().optional(),
        revision: z.int().optional(),
        format: z.enum(["json", "sql", "csv"]).default("json"),
        table: z.string().optional(),
      })
      .parse(req.body);
    const external = req.path === "/api/v1/generate";
    const p = external
      ? await fromKey(req, body.projectId)
      : body.projectId
        ? await db.project.findUniqueOrThrow({
            where: { id: body.projectId, ...access(uid(req)) },
            include: latest,
          })
        : null;
    if (
      p &&
      (!external || body.revision !== undefined) &&
      p.revision !== body.revision
    )
      throw new Problem("Refresh to load the latest saved version.", 409);
    const tables = schema.parse(p ? p.versions[0].config : req.body.tables);
    const start = performance.now(),
      data = generate(tables, body.seed);
    const duration = Math.round(performance.now() - start),
      rows = tables.reduce((sum, t) => sum + t.count, 0);
    const record = async () => {
      if (p)
        await db.generation.create({
          data: {
            versionId: p.versions[0].id,
            engine,
            rows,
            duration,
            seed: body.seed,
          },
        });
    };
    if (req.path === "/api/export" || (external && body.format !== "json")) {
      const { format, table } = body;
      if (format === "csv" && (!table || !data[table]))
        throw new Problem("Choose a table.");
      const output =
        format === "csv"
          ? csv(data[table!])
          : format === "sql"
            ? sql(tables, data)
            : JSON.stringify(data, null, 2);
      if (Buffer.byteLength(output) > 4000000)
        throw new Problem("Export exceeds 4 MB. Reduce the row count.");
      if (external) await record();
      return res
        .attachment((format === "csv" ? table : "fixtureforge") + "." + format)
        .send(output);
    }
    const preview = req.path.endsWith("/preview");
    // Walk from the most connected child to its parents before limiting the preview.
    // Each card shows one actual record, including parents outside the first 20.
    const linked: Record<
      string,
      { index: number; row: (typeof data)[string][number] }
    > = Object.create(null);
    if (preview && req.query.linked === "1") {
      const keys = (t: (typeof tables)[number]) =>
        t.columns.filter((c) => c.ref);
      const visit = (t: (typeof tables)[number], index: number) => {
        if (linked[t.name] || index < 0) return;
        const row = data[t.name][index];
        linked[t.name] = { index, row };
        for (const col of keys(t)) {
          const parent = tables.find((p) => p.id === col.ref);
          if (!parent || linked[parent.name] || row[col.name] == null) continue;
          const parts = col.group
            ? keys(t).filter(
                (c) => c.group === col.group && c.ref === parent.id,
              )
            : [col];
          const pairs = parts.map((c) => [
            c.name,
            c.target
              ? parent.columns.find((x) => x.id === c.target)!.name
              : parent.columns[0].name,
          ]);
          visit(
            parent,
            data[parent.name].findIndex((record) =>
              pairs.every(([a, b]) => row[a] === record[b]),
            ),
          );
        }
      };
      for (const t of [...tables].sort(
        (a, b) => keys(b).length - keys(a).length,
      ))
        visit(t, 0);
    }
    if (preview) for (const k in data) data[k] = data[k].slice(0, 20);
    if (Buffer.byteLength(JSON.stringify(data)) > 4000000)
      throw new Problem("Dataset exceeds 4 MB. Reduce the row count.");
    if (!preview) await record();
    res.json({
      data,
      rows,
      duration,
      preview,
      linked: preview && req.query.linked === "1" ? linked : undefined,
    });
  },
);
const errors: ErrorRequestHandler = (err, req, res, next) => {
  if (err instanceof z.ZodError) {
    const issue = err.issues[0];
    const [index, key, colIndex, field] = issue.path;
    if (typeof index === "number") {
      const table = req.body?.tables?.[index];
      const target = table?.name || "Table " + (index + 1);
      const column =
        typeof colIndex === "number"
          ? table?.columns?.[colIndex]?.name || "column " + (colIndex + 1)
          : "";
      const message =
        key === "count"
          ? "Enter a whole number from 1 to 10,000."
          : issue.message;
      return res.status(400).json({
        error:
          [target, column, field || key].filter(Boolean).join(" · ") +
          " — " +
          message,
      });
    }
    return res
      .status(400)
      .json({ error: issue.path.join(".") + " " + issue.message });
  }
  if (err instanceof Problem)
    return res.status(err.status).json({ error: err.message });
  if (err.code === "P2002")
    return res.status(409).json({ error: "Email or revision already exists." });
  if (err.code === "P2025")
    return res.status(404).json({ error: "Record unavailable." });
  if (err.status === 400 || err.status === 413)
    return res
      .status(err.status)
      .json({ error: "Invalid or oversized request." });
  console.error(err.message);
  res.status(500).json({ error: "Server error. Check the server log." });
};
app.use(errors);
