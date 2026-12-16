import type { Express, Request, Response } from "express";
import { PrismaClient } from "@prisma/client";
import {
  randomBytes,
  randomInt,
  scrypt,
  timingSafeEqual,
  createHmac,
} from "node:crypto";
import { mkdir, writeFile, rm } from "node:fs/promises";
import jwt from "jsonwebtoken";
import { promisify } from "node:util";
import { z } from "zod";
import { Problem } from "./engine";
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254)
  .email("Enter a valid email address.");
const creds = z.object({
  email: emailSchema,
  password: z.string().min(8).max(128),
});
const fields = { id: true, name: true, email: true };
const cookie = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  secure:
    process.env.NODE_ENV === "production" && process.env.LOCAL_HTTP !== "1",
};
const ttl = 7 * 86400000;
const hash = async (p: string, salt: string) =>
  (await promisify(scrypt)(p, salt, 64)) as Buffer;
import { local, sendMail } from "./mail";
const inbox = (id: string) => ".mailbox/" + id + ".txt";
async function deliver(id: string, email: string, code: string) {
  if (local()) {
    await mkdir(".mailbox", { recursive: true, mode: 0o700 });
    await writeFile(inbox(id), code, { mode: 0o600 });
    return;
  }
  await sendMail(
    email,
    "Verify your FixtureForge email",
    "Enter " +
      code +
      " in FixtureForge within 10 minutes. If you did not request this code, ignore this message.",
  );
}
const attempts = new Map<string, { count: number; until: number }>();
export function limit(key: string, max: number, window = 60000) {
  const now = Date.now();
  if (attempts.size > 1000)
    for (const [k, v] of attempts) if (v.until <= now) attempts.delete(k);
  let entry = attempts.get(key);
  if (!entry || entry.until <= now) {
    entry = { count: 0, until: now + window };
    attempts.set(key, entry);
  }
  if (++entry.count > max)
    throw new Problem("Too many attempts. Please wait and try again.", 429);
}
export function uid(req: Request): string {
  const userId = req.res?.locals.account?.id;
  if (!userId) throw new Problem("Sign in to continue.", 401);
  return userId;
}
export function clearAI(res: Response) {
  res.clearCookie("ff_ai", { ...cookie, path: "/api/ai" });
}
export function accounts(app: Express, db: PrismaClient, secret: string) {
  const digest = (email: string, code: string) =>
    createHmac("sha256", secret)
      .update("verify:" + email + ":" + code)
      .digest("hex");
  app.use(async (req, res, next) => {
    if (req.cookies.ff) {
      let token: jwt.JwtPayload | undefined;
      try {
        token = jwt.verify(req.cookies.ff, secret, {
          algorithms: ["HS256"],
        }) as jwt.JwtPayload;
      } catch {}
      if (token?.jti && token.sub) {
        const session = await db.session.findFirst({
          where: {
            id: token.jti,
            userId: token.sub,
            expiresAt: { gt: new Date() },
            ...(local() ? {} : { user: { verifiedAt: { not: null } } }),
          },
          include: { user: { select: fields } },
        });
        if (session) {
          res.locals.account = session.user;
          res.locals.sid = session.id;
        }
      }
    }
    next();
  });
  async function login(
    res: Response,
    user: { id: string; name: string; email: string },
  ) {
    const id = randomBytes(24).toString("hex");
    await db.session.create({
      data: { id, userId: user.id, expiresAt: new Date(Date.now() + ttl) },
    });
    if (res.locals.sid)
      await db.session.deleteMany({ where: { id: res.locals.sid } });
    clearAI(res);
    res
      .cookie(
        "ff",
        jwt.sign({}, secret, { subject: user.id, jwtid: id, expiresIn: "7d" }),
        { ...cookie, maxAge: ttl },
      )
      .json(user);
  }
  async function challenge(
    res: Response,
    email: string,
    name: string,
    passwordHash: string,
    existingId: string | null,
  ) {
    const previous = await db.emailChallenge.findUnique({ where: { email } });
    if (previous && Date.now() - previous.sentAt.getTime() < 30000)
      throw new Problem("Wait 30 seconds before requesting another code.", 429);
    limit("mail:" + email, 5, 3600000);
    const code = String(randomInt(100000, 1000000));
    const payload = {
      name,
      email,
      passwordHash,
      existingId,
      digest: digest(email, code),
      attempts: 0,
      expiresAt: new Date(Date.now() + 600000),
      sentAt: new Date(),
    };
    const issued = await db.emailChallenge.upsert({
      where: { email },
      create: payload,
      update: payload,
    });
    try {
      await deliver(issued.id, email, code);
    } catch (e) {
      await db.emailChallenge.deleteMany({
        where: { id: issued.id, digest: payload.digest },
      });
      throw e instanceof Problem
        ? e
        : new Problem("Email delivery failed. Please retry.", 503);
    }
    res.status(202).json({ challenge: issued.id, email, local: local() });
  }
  app.post("/api/auth/register", async (req, res) => {
    const { name, email, password } = creds
      .extend({ name: z.string().trim().min(1).max(60) })
      .parse(req.body);
    limit("register:" + req.ip, 25);
    const salt = randomBytes(16).toString("hex");
    const passwordHash =
      salt + ":" + (await hash(password, salt)).toString("hex");
    if (await db.user.findUnique({ where: { email } }))
      throw new Problem("Unable to create account. Try signing in.", 409);
    await challenge(res, email, name, passwordHash, null);
  });
  app.post("/api/auth/login", async (req, res) => {
    const { email, password } = creds.parse(req.body);
    limit("login:" + email, 10);
    limit("loginip:" + req.ip, 80);
    const user = await db.user.findUnique({ where: { email } });
    const [salt, key] = (
      user?.passwordHash ?? "missing:" + "00".repeat(64)
    ).split(":");
    const result = await hash(password, salt);
    const keyBuf = Buffer.from(key, "hex");
    if (
      !user ||
      keyBuf.length !== result.length ||
      !timingSafeEqual(result, keyBuf)
    )
      throw new Problem("Incorrect email or password.", 401);
    if (!user.verifiedAt && !local())
      return challenge(res, email, user.name, user.passwordHash, user.id);
    await login(res, { id: user.id, email, name: user.name });
  });
  app.post("/api/auth/resend", async (req, res) => {
    const id = z.string().max(64).parse(req.body.challenge);
    const pending = await db.emailChallenge.findUnique({ where: { id } });
    if (!pending || pending.expiresAt.getTime() < Date.now())
      throw new Problem("Request expired. Start again.");
    await challenge(
      res,
      pending.email,
      pending.name,
      pending.passwordHash,
      pending.existingId,
    );
  });
  app.post("/api/auth/verify", async (req, res) => {
    const { challenge: id, code } = z
      .object({
        challenge: z.string().max(64),
        code: z.string().regex(/^\d{6}$/),
      })
      .parse(req.body);
    const invalid = new Problem(
      "Invalid or expired code. Request a new code if needed.",
      400,
    );
    const pending = await db.emailChallenge.findUnique({ where: { id } });
    if (
      !pending ||
      pending.expiresAt.getTime() < Date.now() ||
      pending.attempts >= 5
    )
      throw invalid;
    const { email, name, passwordHash, existingId } = pending;
    if (pending.digest !== digest(email, code)) {
      await db.emailChallenge.updateMany({
        where: { id, digest: pending.digest },
        data: { attempts: { increment: 1 } },
      });
      throw invalid;
    }
    const user = await db.$transaction(async (tx) => {
      const used = await tx.emailChallenge.deleteMany({
        where: {
          id,
          digest: pending.digest,
          attempts: { lt: 5 },
          expiresAt: { gt: new Date() },
        },
      });
      if (!used.count) throw invalid;
      const verifiedAt = local() ? null : new Date();
      return existingId
        ? tx.user.update({
            where: { id: existingId, email, passwordHash },
            data: { verifiedAt },
            select: fields,
          })
        : tx.user.create({
            data: { name, email, passwordHash, verifiedAt },
            select: fields,
          });
    });
    if (local()) await rm(inbox(id), { force: true });
    await login(res, user);
  });
  app.post("/api/auth/logout", async (_, res) => {
    if (res.locals.sid)
      await db.session.deleteMany({ where: { id: res.locals.sid } });
    clearAI(res);
    res.clearCookie("ff", cookie).json(null);
  });
  app.get("/api/auth/me", (_, res) => res.json(res.locals.account ?? null));
}
export const aiCookie = { ...cookie, path: "/api/ai", maxAge: ttl };
