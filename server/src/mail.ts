import { Problem } from "./engine";
import { z } from "zod";
export function local() {
  return (
    process.env.NODE_ENV === "test" ||
    (process.env.LOCAL_MAILBOX === "1" &&
      process.env.NODE_ENV !== "production" &&
      !process.env.MJ_APIKEY_PUBLIC &&
      !process.env.MJ_APIKEY_PRIVATE)
  );
}
export async function sendMail(
  email: string,
  subject: string,
  text: string,
  sandbox = false,
) {
  const {
    MJ_APIKEY_PUBLIC: publicKey,
    MJ_APIKEY_PRIVATE: privateKey,
    MAIL_FROM: from,
  } = process.env;
  if (!publicKey || !privateKey || !z.string().email().safeParse(from).success)
    throw new Problem(
      "Mailjet is not configured. Check the server email settings.",
      503,
    );
  const auth = Buffer.from(publicKey + ":" + privateKey).toString("base64");
  try {
    const response = await fetch("https://api.mailjet.com/v3.1/send", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Basic " + auth,
      },
      body: JSON.stringify({
        SandboxMode: sandbox,
        Messages: [
          {
            From: { Email: from, Name: "FixtureForge" },
            To: [{ Email: email }],
            Subject: subject,
            TextPart: text,
          },
        ],
      }),
      signal: AbortSignal.timeout(12000),
    });
    if (response.status === 429)
      throw new Problem(
        "Mailjet's sending limit has been reached. Try again later.",
        429,
      );
    if (
      !response.ok ||
      (await response.json()).Messages?.[0]?.Status !== "success"
    )
      throw new Problem(
        "Mailjet did not accept the email. Check the verified sender and account limits.",
        503,
      );
  } catch (e) {
    throw e instanceof Problem
      ? e
      : new Problem("Cannot reach Mailjet. Try again later.", 503);
  }
}
export async function sendInvite(email: string, owner: string, role: string) {
  if (local()) return false;
  const origin = process.env.APP_URL || "http://localhost:3000";
  await sendMail(
    email,
    "Your FixtureForge project invitation",
    owner +
      " has invited you to collaborate as a " +
      role +
      " in FixtureForge. Sign in with this email and open Projects to review and accept the invitation.\n\n" +
      origin +
      "/#projects\n\nIf you do not recognize the sender, ignore this invitation.",
  );
  return true;
}
