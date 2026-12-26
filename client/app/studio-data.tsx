import { useState, useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  History,
  Search,
  Table2,
  X,
} from "lucide-react";
import { api, colors, Doc, Table, Result, Run } from "./model";

export function cell(value: unknown) {
  return value === undefined
    ? "…"
    : value === null
      ? "NULL"
      : typeof value === "object"
        ? JSON.stringify(value)
        : String(value);
}

// Position changes are local UI edits and don't affect the generated records.
export function useSamples({ tables, seed }: Doc, full: boolean) {
  const payload = JSON.stringify({
    tables: tables.map((t) => ({ ...t, x: 0, y: 0 })),
    seed,
  });
  const [ready, schedule] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => schedule(payload), 280);
    return () => clearTimeout(timer);
  }, [payload]);
  const result = useQuery<
    Result & { linked?: Record<string, { index: number; row: Row }> }
  >({
    queryKey: ["samples", payload, full],
    enabled: ready === payload,
    queryFn: ({ signal }) =>
      api(
        full ? "generate" : "generate/preview?linked=1",
        "POST",
        JSON.parse(payload),
        signal,
      ),
    gcTime: 0,
    staleTime: Infinity,
  });
  return {
    linked: result.data?.linked,
    data: result.data?.data,
    error: result.error?.message,
  };
}

export function Badge({ index }: { index: number }) {
  return (
    <i
      className="tableBadge"
      style={{ backgroundColor: colors[index % colors.length] }}
    >
      <Table2 />
    </i>
  );
}

type Data = Result["data"];
type Row = Data[string][number];

// For multi-column keys all parts of the same relation must match the same row.
function connected(tables: Table[], data: Data, table: Table, row: Row) {
  const links: { table: Table; indices: number[]; name: string }[] = [];
  for (const child of tables) {
    for (const col of child.columns) {
      if (!col.ref || (col.ref !== table.id && child !== table)) continue;
      const parent = tables.find((p) => p.id === col.ref);
      if (!parent) continue;
      const parts = col.group
        ? child.columns.filter(
            (c) => c.group === col.group && c.ref === col.ref,
          )
        : [col];
      if (parts[0] !== col) continue;
      const keys = parts.map((c) => [
        c.name,
        c.target
          ? parent.columns.find((p) => p.id === c.target)?.name
          : parent.columns[0].name,
      ]);
      for (const forward of [true, false]) {
        if ((forward ? child : parent) !== table) continue;
        const dest = forward ? parent : child;
        const indices: number[] = [];
        data[dest.name]?.forEach((other, i) => {
          if (
            keys.every(
              ([from, to]) =>
                from &&
                to &&
                (forward ? row : other)[from] != null &&
                (forward ? row : other)[from] === (forward ? other : row)[to],
            )
          )
            indices.push(i);
        });
        if (indices.length)
          links.push({ table: dest, indices, name: col.name });
      }
    }
  }
  return links;
}
export function DataView({
  doc,
  data,
  error,
  initial,
}: {
  doc: Doc;
  data?: Data;
  error?: string;
  initial: Table;
}) {
  const [id, setId] = useState(initial.id),
    [search, filter] = useState(""),
    [page, go] = useState(0),
    [selected, select] = useState<number>(),
    [copy, setCopy] = useState("");
  const table = doc.tables.find((t) => t.id === id) ?? doc.tables[0];
  const records = data?.[table.name] ?? [];
  const row = selected === undefined ? undefined : records[selected];
  const indices = records
    .map((_, i) => i)
    .filter(
      (i) =>
        !search ||
        Object.values(records[i]).some((v) =>
          cell(v).toLowerCase().includes(search.toLowerCase()),
        ),
    );
  const size = 50;
  function visit(tab: Table, index?: number) {
    setId(tab.id);
    filter("");
    go(Math.floor((index ?? 0) / size));
    select(index);
    setCopy("");
  }
  async function copyRows() {
    try {
      const csv = (values: unknown[]) =>
        values
          .map(
            (v) => '"' + (v == null ? "" : cell(v)).replaceAll('"', '""') + '"',
          )
          .join(",");
      const fields = Object.keys(records[0]);
      await navigator.clipboard.writeText(
        [
          csv(fields),
          ...indices.map((i) => csv(fields.map((f) => records[i][f]))),
        ].join("\r\n"),
      );
      setCopy("Copied");
    } catch {
      setCopy("Copy failed");
    }
    setTimeout(() => setCopy(""), 2000);
  }
  const related = row && data ? connected(doc.tables, data, table, row) : [];
  return (
    <div className="dataView">
      <div className="dataNav">
        {doc.tables.map((tab, i) => (
          <button
            className={"tablelink " + (tab === table ? "active" : "")}
            key={tab.id}
            onClick={() => visit(tab)}
          >
            <Badge index={i} />
            <span>{tab.name}</span>
            <small>{tab.count.toLocaleString()}</small>
          </button>
        ))}
      </div>
      <div className="records">
        <div className="dataBar">
          <label>
            <Search />
            <input
              type="search"
              placeholder={"Search " + table.name}
              aria-label="Search rows"
              value={search}
              onChange={(e) => {
                filter(e.target.value);
                go(0);
                select(undefined);
              }}
            />
          </label>
          <small>{indices.length.toLocaleString()} rows</small>
          <button className="btn" disabled={!indices.length} onClick={copyRows}>
            {copy === "Copied" ? <Check /> : <Copy />}
            {copy || "Copy as CSV"}
          </button>
        </div>
        {!data ? (
          <p className="studioMessage">{error || "Generating rows…"}</p>
        ) : !indices.length ? (
          <p className="studioMessage">No matching rows</p>
        ) : (
          <div className="recordScroll" key={id + page + search}>
            <table>
              <thead>
                <tr>
                  <th>#</th>
                  {Object.keys(records[0]).map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {indices.slice(page * size, (page + 1) * size).map((i) => (
                  <tr
                    key={i}
                    tabIndex={0}
                    aria-selected={selected === i}
                    onClick={() => select(i)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") select(i);
                    }}
                  >
                    <td>{i + 1}</td>
                    {Object.entries(records[i]).map(([k, v]) => (
                      <td key={k} title={cell(v)}>
                        {cell(v)}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="dataBar pages">
          <small>
            Page {page + 1} of {Math.max(1, Math.ceil(indices.length / size))}
          </small>
          <button
            className="icon"
            title="Previous page"
            disabled={!page}
            onClick={() => go(page - 1)}
          >
            <ChevronLeft />
          </button>
          <button
            className="icon"
            title="Next page"
            disabled={(page + 1) * size >= indices.length}
            onClick={() => go(page + 1)}
          >
            <ChevronRight />
          </button>
        </div>
      </div>
      {!row && (
        <div className="trace traceEmpty">
          <b>Pick a row to trace</b>
          <p>See the rows it belongs to and those that belong to it.</p>
        </div>
      )}
      {row && (
        <div className="trace">
          <div className="row">
            <Badge index={doc.tables.indexOf(table)} />
            <b>
              {cell(row.name ?? row.full_name ?? row.title ?? table.name)}
              <small>
                {table.name} #{selected! + 1}
              </small>
            </b>
            <button
              className="icon"
              title="Close record"
              onClick={() => select(undefined)}
            >
              <X />
            </button>
          </div>
          <details className="rowFields">
            <summary>All fields</summary>
            {Object.entries(row).map(([k, v]) => (
              <div className="pair" key={k}>
                <small>{k}</small>
                <code>{cell(v)}</code>
              </div>
            ))}
          </details>
          <h3>Connected rows</h3>
          {!related.length && <p>No matching records.</p>}
          {related.map(({ table: dest, indices: matches, name }, n) => (
            <details key={n} open>
              <summary>
                <Badge index={doc.tables.indexOf(dest)} />
                {dest.name} · {matches.length}
              </summary>
              {matches.map((index) => (
                <button key={index} onClick={() => visit(dest, index)}>
                  <span>
                    Row {index + 1}
                    <small>
                      {Object.values(data![dest.name][index])
                        .slice(1, 4)
                        .map(cell)
                        .join(" · ")}
                    </small>
                  </span>
                  <ChevronRight />
                </button>
              ))}
            </details>
          ))}
        </div>
      )}
    </div>
  );
}

export function Runs({ doc, save }: { doc: Doc; save: () => void }) {
  const runs = useQuery<Run[]>({
    queryKey: ["history", doc.id],
    enabled: !!doc.id,
    queryFn: () => api("generations?projectId=" + doc.id),
  });
  const [busy, setBusy] = useState(""),
    [error, fail] = useState("");
  async function download(id: string) {
    setBusy(id);
    fail("");
    try {
      const snapshot = await api("generations/" + id);
      const blob = await api("export", "POST", { ...snapshot, format: "sql" });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = doc.name + "-" + snapshot.seed + ".sql";
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setBusy("");
    }
  }
  return (
    <div className="runView">
      <h2 className="sr-only">Runs</h2>
      <p className="sr-only">
        Recent generations for {doc.name}. Each download uses the original
        schema and seed.
      </p>
      {!doc.id ? (
        <button className="btn" onClick={save}>
          Save project to keep runs
        </button>
      ) : runs.isPending ? (
        "Loading runs…"
      ) : (
        runs.error?.message ||
        (!runs.data?.length ? (
          <div className="studioMessage">
            <History />
            Generate data to see your first run here.
          </div>
        ) : (
          <table>
            <thead>
              <tr>
                {[
                  "Generated",
                  "Version",
                  "Rows",
                  "Seed",
                  "Duration",
                  "Download",
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {runs.data.map((r) => (
                <tr key={r.id}>
                  <td>{new Date(r.createdAt).toLocaleString()}</td>
                  <td>v{r.version.revision}</td>
                  <td>{r.rows.toLocaleString()}</td>
                  <td>{r.seed}</td>
                  <td>{r.duration} ms</td>
                  <td>
                    <button
                      className="btn"
                      onClick={() => download(r.id)}
                      disabled={!!busy}
                    >
                      <Download />
                      {busy === r.id ? "Preparing…" : "SQL"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        ))
      )}
      {error && <p role="alert">{error}</p>}
    </div>
  );
}
