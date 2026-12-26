import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  X,
  Users,
  Trash2,
  Sparkles,
  KeyRound,
  MailCheck,
  Check,
} from "lucide-react";
import { api, Table } from "./model";

type Member = {
  id: string;
  role: "viewer" | "editor";
  email: string;
  userId?: string;
};
type Invite = Member & {
  project: { name: string; user: { name: string; email: string } };
};
function useAction() {
  const [busy, wait] = useState(false),
    [error, fail] = useState("");
  async function run(fn: () => Promise<void>) {
    wait(true);
    fail("");
    try {
      await fn();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return { busy, error, run };
}
export function Invitations({ refresh }: { refresh: () => void }) {
  const items = useQuery<Invite[]>({
    queryKey: ["invitations"],
    queryFn: () => api("invitations"),
    refetchInterval: 20000,
  });
  const { busy, error, run } = useAction();
  if (!items.data?.length) return null;
  return (
    <section className="invites">
      <h3>Project invitations</h3>
      {items.data.map((invite) => (
        <div key={invite.id} className="entry">
          <MailCheck />
          <div className="grow">
            <b>{invite.project.name}</b>
            <small>
              From {invite.project.user.email} · {invite.role}
            </small>
          </div>
          {[true, false].map((accept) => (
            <button
              key={String(accept)}
              disabled={busy}
              className={accept ? "primary" : "btn"}
              onClick={() =>
                run(async () => {
                  await api("invitations/" + invite.id, "POST", { accept });
                  await items.refetch();
                  refresh();
                })
              }
            >
              {accept ? "Accept" : "Decline"}
            </button>
          ))}
        </div>
      ))}
      {error && <p className="danger">{error}</p>}
    </section>
  );
}
export function Share({
  id,
  name,
  close,
}: {
  id: string;
  name: string;
  close: () => void;
}) {
  const path = "projects/" + id + "/members";
  const members = useQuery<Member[]>({
    queryKey: ["members", id],
    queryFn: () => api(path),
    refetchInterval: 15000,
  });
  const [email, set] = useState(""),
    [role, choose] = useState("viewer");
  const { busy, error, run } = useAction();
  const [notice, notify] = useState("");
  function invite(address: string, permission: string) {
    return run(async () => {
      const member = await api(path, "POST", {
        email: address,
        role: permission,
      });
      notify(
        member.delivery === "sent"
          ? "Invitation sent through Mailjet."
          : member.delivery === "updated"
            ? "Access updated."
            : member.delivery === "failed"
              ? "Available in Projects. Mailjet delivery failed."
              : "Local mode. Invitation available in Projects only.",
      );
      set("");
      await members.refetch();
    });
  }
  return (
    <div className="shade">
      <section
        role="dialog"
        className="dialog wide"
        aria-label="Add Collaborator"
      >
        <button
          className="icon close"
          title="Close collaborators"
          onClick={close}
        >
          <X />
        </button>
        <h2>Add Collaborator</h2>
        <strong>{name}</strong>
        <p>
          Invitations appear under Projects when the recipient signs in with
          this verified email. Viewers can generate and export. Editors can also
          change the saved schema.
        </p>
        <form
          className="row invite"
          onSubmit={(e) => {
            e.preventDefault();
            invite(email, role);
          }}
        >
          <input
            type="email"
            required
            placeholder="teammate@example.com"
            aria-label="Teammate email"
            value={email}
            onChange={(e) => set(e.target.value)}
          />
          <select
            aria-label="Access level"
            value={role}
            onChange={(e) => choose(e.target.value)}
          >
            <option value="viewer">Viewer</option>
            <option value="editor">Editor</option>
          </select>
          <button className="primary" disabled={busy}>
            <Users />
            Invite
          </button>
        </form>
        <p role="status">{notice}</p>
        <div className="entry">
          <b className="grow">You</b>
          <small>Owner</small>
        </div>
        {members.data?.map((m) => (
          <div key={m.id} className="entry invite">
            <div className="grow">
              <b>{m.email}</b>
              <small>{m.userId ? "Collaborator" : "Pending invitation"}</small>
            </div>
            <select
              aria-label={"Role for " + m.email}
              disabled={busy}
              value={m.role}
              onChange={(e) => invite(m.email, e.target.value)}
            >
              <option value="viewer">Viewer</option>
              <option value="editor">Editor</option>
            </select>
            <button
              title={"Remove " + m.email}
              className="icon danger"
              disabled={busy}
              onClick={() =>
                run(async () => {
                  if (confirm("Remove access for " + m.email + "?")) {
                    await api(path + "/" + m.id, "DELETE", {});
                    await members.refetch();
                  }
                })
              }
            >
              <Trash2 />
            </button>
          </div>
        ))}
        <p role="status" className="danger">
          {error || members.error?.message}
        </p>
      </section>
    </div>
  );
}
async function aiRequest(
  path: string,
  method: string,
  body?: unknown,
  signal?: AbortSignal,
) {
  const timeout = AbortSignal.timeout(method === "GET" ? 15000 : 45000);
  try {
    return await api(
      path,
      method,
      body,
      signal ? AbortSignal.any([signal, timeout]) : timeout,
    );
  } catch (e) {
    if (signal?.aborted)
      throw new Error(
        "Request cancelled. You can edit your description and try again.",
      );
    if (timeout.aborted)
      throw new Error("The AI request timed out. Please try again.");
    if (e instanceof TypeError)
      throw new Error(
        "Could not reach FixtureForge. Check your connection and retry.",
      );
    throw e;
  }
}

export function AiDialog({
  initialPrompt = "",
  close,
  apply,
}: {
  initialPrompt?: string;
  close: () => void;
  apply: (tables: Table[]) => void;
}) {
  const status = useQuery<{
    configured: boolean;
    managed?: boolean;
    model: string;
  }>({
    queryKey: ["gemini"],
    queryFn: ({ signal }) => aiRequest("ai/key", "GET", undefined, signal),
    retry: false,
    networkMode: "always",
    staleTime: 0,
  });
  const { busy, run, error } = useAction();
  const request = useRef<AbortController | null>(null);
  const [generating, setGenerating] = useState(false);
  useEffect(() => () => request.current?.abort(), []);
  const [prompt, set] = useState(initialPrompt),
    [result, preview] = useState<{ tables: Table[]; warnings: string[] }>();
  return (
    <div className="shade">
      <section
        role="dialog"
        className="dialog wide"
        aria-label="AI schema generator"
      >
        <button
          className="icon close"
          title="Close AI"
          onClick={close}
          disabled={busy}
        >
          <X />
        </button>
        <h2>Ask AI</h2>
        <small>
          Gemini 3.1 Flash-Lite · Use a free-tier project without billing
        </small>
        {status.isPending ? (
          <p>Checking connection…</p>
        ) : status.isError ? (
          <button
            className="btn"
            disabled={status.isFetching}
            onClick={() => status.refetch()}
          >
            Retry connection
          </button>
        ) : !status.data?.configured ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const input = e.currentTarget.elements.namedItem(
                "gemini",
              ) as HTMLInputElement;
              const key = input.value;
              input.value = "";
              run(async () => {
                await aiRequest("ai/key", "POST", { key });
                await status.refetch();
              });
            }}
          >
            <p>
              Connect your own{" "}
              <a
                target="_blank"
                rel="noreferrer"
                href="https://aistudio.google.com/apikey"
              >
                Google AI Studio key
              </a>
              . This browser keeps an encrypted cookie for the signed-in
              session. Signing out clears it. Teammates use their own keys.
            </p>
            <label>
              Gemini API key
              <input
                type="password"
                name="gemini"
                autoComplete="off"
                required
                minLength={20}
                maxLength={256}
                placeholder="Paste your key here"
              />
            </label>
            <button className="primary" disabled={busy}>
              <KeyRound />
              {busy ? "Checking key…" : "Connect Gemini"}
            </button>
          </form>
        ) : result ? (
          <>
            <p>
              Review the proposed tables. Applying replaces this canvas and
              autosaves if this is a saved project. You can undo the change.
            </p>
            {result.tables.map((t) => (
              <div className="entry" key={t.id}>
                <div>
                  <b>{t.name}</b> · {t.count.toLocaleString()}{" "}
                  {t.count === 1 ? "row" : "rows"}
                  <small>
                    {t.columns
                      .map(
                        (c) =>
                          c.name +
                          " · " +
                          c.kind +
                          (c.ref
                            ? " → " +
                              result.tables.find((x) => x.id === c.ref)?.name
                            : ""),
                      )
                      .join(" / ")}
                  </small>
                </div>
              </div>
            ))}
            {result.warnings.map((w) => (
              <small key={w}>{w}</small>
            ))}
            <div className="row actions">
              <button className="btn" onClick={() => preview(undefined)}>
                Edit prompt
              </button>
              <div className="spacer" />
              <button className="primary" onClick={() => apply(result.tables)}>
                <Check />
                Apply schema
              </button>
            </div>
          </>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (busy || prompt.trim().length < 8) return;
              run(async () => {
                const ctrl = new AbortController();
                request.current = ctrl;
                setGenerating(true);
                try {
                  const draft = await aiRequest(
                    "ai/generate",
                    "POST",
                    { prompt: prompt.trim() },
                    ctrl.signal,
                  );
                  if (!draft?.tables?.length)
                    throw new Error(
                      "No tables returned. Try describing the tables and their relationships.",
                    );
                  preview(draft);
                } finally {
                  request.current = null;
                  setGenerating(false);
                }
              });
            }}
          >
            <div className="promptIdeas">
              <p>
                Describe a schema to generate. Review it before replacing your
                tables.
              </p>
              {[
                "Build a shop with customers and orders",
                "Create a library with books and loans",
                "Model a team with projects and tasks",
              ].map((text) => (
                <button
                  type="button"
                  key={text}
                  disabled={busy}
                  onClick={() => set(text)}
                >
                  {text}
                </button>
              ))}
            </div>
            <label>
              Describe your app
              <textarea
                placeholder="A library with 7 members, 11 books and 13 loans. Track due dates and returns."
                required
                minLength={8}
                maxLength={2500}
                value={prompt}
                readOnly={generating}
                aria-describedby="ai-hint"
                onChange={(e) => set(e.target.value)}
              />
            </label>
            <small id="ai-hint" role="status">
              {generating
                ? "Waiting for Gemini. Your schema will appear here for review."
                : prompt.trim().length < 8
                  ? "Enter at least 8 characters to generate a schema."
                  : null}
            </small>
            <small>
              Only your description goes to Gemini for generation. Avoid
              confidential information. Google may use free-tier inputs to
              improve its products. Quotas and billing depend on your Google
              project.
            </small>
            <div className="row actions">
              {generating ? (
                <button
                  type="button"
                  className="btn"
                  onClick={() => request.current?.abort()}
                >
                  Cancel
                </button>
              ) : (
                !status.data?.managed && (
                  <button
                    disabled={busy}
                    type="button"
                    className="link"
                    onClick={() =>
                      run(async () => {
                        await aiRequest("ai/key", "DELETE", {});
                        await status.refetch();
                      })
                    }
                  >
                    Disconnect key
                  </button>
                )
              )}
              <div className="spacer" />
              <button
                className="primary"
                disabled={busy || prompt.trim().length < 8}
              >
                <Sparkles />
                {generating ? "Generating…" : "Generate schema"}
              </button>
            </div>
          </form>
        )}
        {(error || status.error) && (
          <p role="alert" className="danger">
            {error || status.error?.message}
          </p>
        )}
      </section>
    </div>
  );
}
