import { it, expect, afterAll } from "vitest";
import request from "supertest";
import { app, db } from "../src/app";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
const a = request.agent(app),
  b = request.agent(app);
const tables = [
  {
    id: "a",
    name: "users",
    count: 34,
    x: 0,
    y: 0,
    columns: [
      { id: "id", name: "id", kind: "Sequence" },
      { id: "name", name: "name", kind: "Full name" },
    ],
  },
];
const email = randomUUID() + "@example.com";
const creds = { name: "API Test", email, password: randomUUID() };
afterAll(async () => {
  await db.user.deleteMany({ where: { email: { in: [email, "b" + email] } } });
  await db.$disconnect();
});
it("previews without authentication and enforces row limits", async () => {
  const p = await a
    .post("/api/generate/preview")
    .send({ tables, seed: 0 })
    .expect(200);
  expect(p.body.data.users).toHaveLength(20);
  await a
    .post("/api/generate")
    .send({ seed: 1, tables: [{ ...tables[0], count: 10001 }] })
    .expect(400);
  await a.get("/api/projects").expect(401);
});
it("isolates accounts, versions, deletes and reproduces generation history", async () => {
  for (const agent of [a, b]) {
    const { challenge } = (
      await agent
        .post("/api/auth/register")
        .send({ ...creds, email: agent === a ? email : "b" + email })
        .expect(202)
    ).body;
    await agent.get("/api/projects").expect(401);
    const code = readFileSync(".mailbox/" + challenge + ".txt", "utf8");
    await agent
      .post("/api/auth/verify")
      .send({ challenge, code: "000000" })
      .expect(400);
    await agent.post("/api/auth/verify").send({ challenge, code }).expect(200);
    await agent.post("/api/auth/verify").send({ challenge, code }).expect(400);
  }
  await a.post("/api/auth/logout").send({}).expect(200);
  await a
    .post("/api/auth/login")
    .send({ ...creds, password: "incorrect" })
    .expect(401);
  await a.post("/api/auth/login").send(creds).expect(200);
  const { id } = (
    await a.post("/api/projects").send({ tables, name: "Test" }).expect(200)
  ).body;
  const path = "/api/projects/" + id;
  const keys = path + "/keys";
  await b.post(keys).send({ name: "unowned" }).expect(404);
  const key = (await a.post(keys).send({ name: "integration" }).expect(201))
    .body;
  const headers = "Bearer " + key.token;
  expect((await a.get(keys)).body[0]).not.toHaveProperty("token");
  const external = "/api/v1/generate";
  await a.post(external).send({ seed: 42 }).expect(401);
  await a
    .post(external)
    .set("Authorization", headers)
    .send({ projectId: "other", seed: 42 })
    .expect(401);
  const runWithKey = await request(app)
    .post(external)
    .set("Authorization", headers)
    .send({ seed: 42 })
    .expect(200);
  expect(runWithKey.body.data.users).toHaveLength(34);
  await request(app)
    .post(external)
    .set("Authorization", headers)
    .send({ seed: 42, format: "sql" })
    .expect(200);
  await b
    .delete(keys + "/" + key.id)
    .send({})
    .expect(404);
  await a
    .delete(keys + "/" + key.id)
    .send({})
    .expect(200);
  await request(app)
    .post(external)
    .set("Authorization", headers)
    .send({ seed: 42 })
    .expect(401);
  await b.get(path).expect(404);
  await b.delete(path).send({}).expect(404);
  await b
    .post("/api/generate")
    .send({ projectId: id, revision: 1, seed: 10 })
    .expect(404);
  const data = (
    await a
      .post("/api/generate")
      .send({ projectId: id, revision: 1, seed: 10 })
      .expect(200)
  ).body.data;
  await a
    .put(path + "/schema")
    .send({ tables: [{ ...tables[0], count: 100 }], revision: 1 })
    .expect(200);
  await a
    .put(path + "/schema")
    .send({ tables, revision: 1 })
    .expect(409);
  const run = (await a.get("/api/generations").expect(200)).body[0];
  await b.get("/api/generations/" + run.id).expect(404);
  const snapshot = (await a.get("/api/generations/" + run.id).expect(200)).body;
  expect((await a.post("/api/generate").send(snapshot)).body.data).toEqual(
    data,
  );
  await a
    .post(path + "/duplicate")
    .send({})
    .expect(200);
  await a.patch(path).send({ name: "Rename" }).expect(200);
  await a.delete(path).send({}).expect(200);
  expect((await a.get("/api/generations")).body).toEqual([]);
}, 30000);
