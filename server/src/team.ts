import { Express } from "express";
import { PrismaClient, Prisma } from "@prisma/client";
import { z } from "zod";
import { uid, emailSchema, limit } from "./accounts";
import { Problem } from "./engine";
import { sendInvite } from "./mail";
export function access(
  userId: string,
  write = false,
): Pick<Prisma.ProjectWhereInput, "OR"> {
  return {
    OR: [
      { userId },
      {
        members: {
          some: { userId, ...(write ? { role: "editor" as const } : {}) },
        },
      },
    ],
  };
}
export const membership = (userId: string) => ({
  members: { where: { userId }, select: { role: true } },
});
// membership() filters this list to the signed-in account.
export function projectRole(
  ownerId: string,
  userId: string,
  members: { role: string }[],
) {
  if (ownerId === userId) return "owner";
  const role = members[0]?.role;
  if (role !== "editor" && role !== "viewer")
    throw new Problem("Project unavailable", 404);
  return role;
}
export function teams(app: Express, db: PrismaClient) {
  app.get("/api/projects/:id/revision", async (req, res) => {
    const userId = uid(req);
    const p = await db.project.findUniqueOrThrow({
      where: { id: req.params.id, ...access(userId) },
      select: { userId: true, revision: true, ...membership(userId) },
    });
    res.json({
      revision: p.revision,
      role: projectRole(p.userId, userId, p.members),
    });
  });
  const role = z.enum(["viewer", "editor"]);
  const route = "/api/projects/:id/members";
  const owner = (id: string, userId: string) =>
    db.project.findUniqueOrThrow({
      where: { id, userId },
      select: { id: true },
    });
  app.get(route, async (req, res) => {
    await owner(req.params.id, uid(req));
    res.json(
      await db.member.findMany({
        where: { projectId: req.params.id },
        orderBy: { email: "asc" },
      }),
    );
  });
  app.post(route, async (req, res) => {
    const userId = uid(req),
      projectId = req.params.id;
    const input = z.object({ email: emailSchema, role }).parse(req.body);
    limit("invite:" + userId, 30);
    await owner(projectId, userId);
    if (input.email === res.locals.account.email)
      throw new Problem("You already own this project.");
    const where = { projectId_email: { projectId, email: input.email } };
    const previous = await db.member.findUnique({ where });
    const member = await db.member.upsert({
      where,
      create: { projectId, ...input },
      update: { role: input.role },
    });
    let delivery = "updated";
    if (!previous) {
      try {
        delivery = (await sendInvite(
          input.email,
          res.locals.account.email,
          input.role,
        ))
          ? "sent"
          : "local";
      } catch {
        delivery = "failed";
      }
    }
    res.json({ ...member, delivery });
  });
  app.delete("/api/projects/:id/members/:member", async (req, res) => {
    await owner(req.params.id, uid(req));
    await db.member.delete({
      where: { id: req.params.member, projectId: req.params.id },
    });
    res.json(null);
  });
  app.get("/api/invitations", async (req, res) => {
    uid(req);
    res.json(
      await db.member.findMany({
        where: { userId: null, email: res.locals.account.email },
        include: {
          project: {
            select: {
              name: true,
              user: { select: { name: true, email: true } },
            },
          },
        },
      }),
    );
  });
  app.post("/api/invitations/:id", async (req, res) => {
    const userId = uid(req),
      accept = z.boolean().parse(req.body.accept);
    const where = {
      id: req.params.id,
      userId: null,
      email: res.locals.account.email,
    };
    const change = accept
      ? await db.member.updateMany({ where, data: { userId } })
      : await db.member.deleteMany({ where });
    if (!change.count) throw new Problem("Invitation unavailable.", 404);
    res.json(null);
  });
}
