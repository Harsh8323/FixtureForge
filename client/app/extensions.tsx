import { useLayoutEffect, useEffect, useState, useRef } from "react";
import { useQuery } from "@tanstack/react-query";
import { X, Copy, KeyRound, Trash2, FileCode2 } from "lucide-react";
import { api, Column, Table } from "./model";

type Snapshot = { tables: Table[]; seed: number };
export function useChanges(
  current: Snapshot,
  restore: (s: Snapshot) => void,
  locked: boolean,
) {
  const before = useRef<Snapshot[]>([]),
    after = useRef<Snapshot[]>([]);
  const prev = useRef(current),
    group = useRef<unknown>(null),
    drag = useRef<unknown>(null);
  const [, refresh] = useState(0);
  useLayoutEffect(() => {
    const old = prev.current;
    if (old.tables === current.tables && old.seed === current.seed) return;
    const input = document.activeElement;
    const key =
      drag.current ??
      (input instanceof HTMLInputElement &&
      ["text", "number", "date"].includes(input.type)
        ? input
        : null);
    if (!key || key !== group.current) {
      before.current = [...before.current.slice(-79), old];
    }
    group.current = key;
    after.current = [];
    prev.current = current;
    refresh((n) => n + 1);
  }, [current.tables, current.seed]);
  function move(back: boolean) {
    if (locked) return;
    const [src, dest] = back ? [before, after] : [after, before];
    const next = src.current.pop();
    if (!next) return;
    dest.current.push(prev.current);
    prev.current = next;
    group.current = null;
    restore(next);
  }
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (locked || !(e.metaKey || e.ctrlKey) || e.altKey) return;
      const k = e.key.toLowerCase();
      if (k === "z" || k === "y") {
        e.preventDefault();
        move(k === "z" && !e.shiftKey);
      }
    };
    const reset = () => {
      group.current = null;
    };
    window.addEventListener("keydown", key);
    window.addEventListener("focusout", reset);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("focusout", reset);
    };
  });
  return {
    undo: () => move(true),
    redo: () => move(false),
    past: before.current.length,
    future: after.current.length,
    drag,
  };
}
const example = `CREATE TABLE users (
  id SERIAL PRIMARY KEY,
  name VARCHAR(100) NOT NULL,
  email VARCHAR(255) UNIQUE NOT NULL
);

CREATE TABLE orders (
  id SERIAL PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id),
  quantity INTEGER NOT NULL,
  amount DECIMAL(10,2) NOT NULL
);`;
export function ImportDialog({
  close,
  apply,
}: {
  close: () => void;
  apply: (tables: Table[]) => void;
}) {
  const [sql, set] = useState(""),
    [problem, fail] = useState(""),
    [checking, wait] = useState(false);
  const [review, result] = useState<{
    tables: Table[];
    warnings: string[];
    summary?: { models: number; views: number; enums: number };
  }>();
  async function inspect() {
    wait(true);
    fail("");
    try {
      result(await api("schema/import", "POST", { sql }));
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="shade">
      <section
        className="dialog wide"
        role="dialog"
        aria-label="Import SQL or Prisma"
      >
        <button className="icon close" title="Close import" onClick={close}>
          <X />
        </button>
        <h2>Import SQL or Prisma</h2>
        <p>
          Paste a Prisma schema or SQL CREATE TABLE statements, or choose a
          file. Only schema definitions are read. No SQL or generators are run.
        </p>
        {!review ? (
          <>
            <input
              aria-label="Schema file"
              type="file"
              accept=".prisma,.sql,.txt"
              disabled={checking}
              onChange={async (e) => {
                const file = e.target.files?.[0];
                if (!file) return;
                fail("");
                try {
                  if (file.size > 2000000)
                    throw new Error(
                      "Choose a schema under 500,000 characters.",
                    );
                  const content = await file.text();
                  if (content.length > 500000)
                    throw new Error(
                      "Choose a schema under 500,000 characters.",
                    );
                  set(content);
                } catch (err) {
                  fail((err as Error).message);
                  set("");
                }
              }}
            />
            <textarea
              autoFocus
              aria-label="SQL schema"
              placeholder={example}
              value={sql}
              disabled={checking}
              maxLength={500000}
              spellCheck={false}
              onChange={(e) => set(e.target.value)}
            />
            <small>
              Prisma models, enums, views and relations are detected
              automatically. SQL imports require single-column keys.
            </small>
            {problem && (
              <p className="danger" role="alert">
                {problem}
              </p>
            )}
            <div className="row actions">
              <button
                className="link"
                disabled={checking}
                onClick={() => set(example)}
              >
                Use example
              </button>
              <div className="spacer" />
              <button
                className="primary"
                disabled={checking || !sql.trim()}
                onClick={inspect}
              >
                <FileCode2 />
                Review schema
              </button>
            </div>
          </>
        ) : (
          <>
            {review.summary && (
              <h3>
                {review.summary.models} models · {review.summary.enums} enums ·{" "}
                {review.summary.views} views
              </h3>
            )}
            <div style={{ maxHeight: "36vh", overflow: "auto" }}>
              {review.tables.map((t) => (
                <div className="entry" key={t.id}>
                  <div>
                    <b>{t.name}</b>
                    <small>
                      {t.columns
                        .map(
                          (c) =>
                            c.name +
                            " · " +
                            (c.target
                              ? "→ " + c.ref + "." + c.target
                              : c.json
                                ? "JSON"
                                : c.kind) +
                            (c.list ? "[]" : ""),
                        )
                        .join(" / ")}
                    </small>
                  </div>
                </div>
              ))}
            </div>
            <p>
              Importing replaces this canvas. Undo restores it. The initial
              dataset has{" "}
              {review.tables
                .reduce((total, t) => total + t.count, 0)
                .toLocaleString()}{" "}
              rows across {review.tables.length} tables. Nullable columns
              default to 10% nulls. Types are mapped to FixtureForge generators.
            </p>
            {review.warnings.map((w) => (
              <small key={w}>{w}</small>
            ))}
            <div className="row actions">
              <button className="btn" onClick={() => result(undefined)}>
                Edit schema
              </button>
              <div className="spacer" />
              <button className="primary" onClick={() => apply(review.tables)}>
                Import {review.tables.length}{" "}
                {review.tables.length === 1 ? "table" : "tables"}
              </button>
            </div>
          </>
        )}
      </section>
    </div>
  );
}
type Key = {
  id: string;
  name: string;
  prefix: string;
  lastUsedAt: string | null;
};
export function Keys({ id, close }: { id: string; close: () => void }) {
  const path = "projects/" + id + "/keys";
  const keys = useQuery<Key[]>({
    queryKey: ["keys", id],
    queryFn: () => api(path),
  });
  const [secret, set] = useState(""),
    [name, rename] = useState(""),
    [problem, fail] = useState(""),
    [copied, copy] = useState(false),
    [busy, wait] = useState(false);
  async function update(key?: Key) {
    if (key && !confirm("Revoke " + key.name + " immediately?")) return;
    wait(true);
    fail("");
    try {
      if (key) await api(path + "/" + key.id, "DELETE", {});
      else {
        const created = await api(path, "POST", { name });
        set(created.token);
        copy(false);
        rename("");
      }
      await keys.refetch();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="shade">
      <section
        role="dialog"
        className="dialog wide"
        aria-label="Project API keys"
      >
        <button className="icon close" title="Close keys" onClick={close}>
          <X />
        </button>
        <h2>Project API keys</h2>
        <p>
          Each key can generate data from this project's latest saved schema.
          Keep it on your server.
        </p>
        {secret ? (
          <>
            <label>
              Copy now. This key is shown only once.
              <div className="row">
                <input
                  aria-label="New API key"
                  readOnly
                  value={secret}
                  onFocus={(e) => e.target.select()}
                />
                <button
                  className="btn"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(secret);
                      copy(true);
                    } catch {
                      fail("Select the key and copy it manually.");
                    }
                  }}
                >
                  <Copy />
                  {copied ? "Copied" : "Copy"}
                </button>
              </div>
            </label>
            <button className="link" onClick={() => set("")}>
              Done
            </button>
          </>
        ) : (
          <form
            className="row actions"
            onSubmit={(e) => {
              e.preventDefault();
              update();
            }}
          >
            <input
              placeholder="Key name"
              aria-label="Key name"
              maxLength={80}
              value={name}
              onChange={(e) => rename(e.target.value)}
            />
            <button className="primary" disabled={busy || !name.trim()}>
              <KeyRound />
              Create key
            </button>
          </form>
        )}
        {keys.data?.map((k) => (
          <div className="entry" key={k.id}>
            <div className="grow">
              <b>{k.name}</b>
              <small>
                {k.prefix}… ·{" "}
                {k.lastUsedAt
                  ? "Used " + new Date(k.lastUsedAt).toLocaleString()
                  : "Never used"}
              </small>
            </div>
            <button
              disabled={busy || !!secret}
              className="btn danger"
              onClick={() => update(k)}
            >
              <Trash2 />
              Revoke
            </button>
          </div>
        ))}
        <p className="danger">{problem || keys.error?.message}</p>
        <h3>Generate with curl</h3>
        <pre>{`curl -X POST ${window.location.origin}/api/v1/generate \\
  -H "Authorization: Bearer $FIXTUREFORGE_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"seed":42,"format":"json"}'`}</pre>
        <small>
          Use sql for a PostgreSQL script or csv with a table name. Every
          successful call appears in generation history.
        </small>
      </section>
    </div>
  );
}
export function ExtraFields({
  c,
  t,
  edit,
}: {
  c: Column;
  t: Table;
  edit: (v: Partial<Column>) => void;
}) {
  if (c.kind === "Computed") {
    const options = t.columns.filter(
      (x) =>
        x.id !== c.id &&
        ["Integer", "Decimal", "Computed", "Sequence"].includes(x.kind),
    );
    return (
      <>
        {(["left", "op", "right"] as const).map((k) => (
          <label key={k}>
            {{ left: "Left column", right: "Right column", op: "Operation" }[k]}
            <select
              value={c[k] ?? ""}
              onChange={(e) => edit({ [k]: e.target.value || undefined })}
            >
              <option value="">Choose…</option>
              {k === "op"
                ? ["+", "-", "*", "/"].map((x, i) => (
                    <option value={x} key={x}>
                      {["Add +", "Subtract −", "Multiply ×", "Divide ÷"][i]}
                    </option>
                  ))
                : options.map((x) => (
                    <option key={x.id} value={x.id}>
                      {x.name}
                    </option>
                  ))}
            </select>
          </label>
        ))}
        <small>
          Missing values and division by zero return NULL. Formulas can refer to
          other computed columns.
        </small>
      </>
    );
  }
  if (c.kind !== "Enum") return null;
  const values = [
    ...new Set(
      (c.values ?? "")
        .split(",")
        .map((v) => v.trim())
        .filter(Boolean),
    ),
  ];
  const total = c.weights?.reduce((s, x) => s + x, 0) ?? 0;
  return (
    <>
      <label className="row">
        <input
          type="checkbox"
          checked={!!c.weights}
          disabled={!values.length}
          onChange={(e) =>
            edit({
              unique: false,
              weights: e.target.checked
                ? values.map(
                    (_, i) =>
                      Math.floor(100 / values.length) +
                      (i < 100 % values.length ? 1 : 0),
                  )
                : undefined,
            })
          }
        />
        Weighted distribution
      </label>
      {c.weights && (
        <>
          {values.map((v, i) => (
            <label className="weight" key={v}>
              <span>{v} (%)</span>
              <input
                type="number"
                min={0}
                max={100}
                step="any"
                value={c.weights![i]}
                onChange={(e) =>
                  edit({
                    weights: c.weights!.map((n, j) =>
                      j === i ? +e.target.value : n,
                    ),
                  })
                }
              />
            </label>
          ))}
          <small className={Math.abs(total - 100) > 1e-7 ? "danger" : ""}>
            Total {+total.toFixed(6)}% · Must equal 100%. Probabilities apply to
            each draw.
          </small>
        </>
      )}
    </>
  );
}
