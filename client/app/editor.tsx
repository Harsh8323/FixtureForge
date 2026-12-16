import { useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { SchemaViewport, type SchemaViewportHandle } from "./schema-viewport";
import { useDispatch, useSelector } from "react-redux";
import { useQuery } from "@tanstack/react-query";
import { ExtraFields, ImportDialog, Keys, useChanges } from "./extensions";
import { AiDialog, Share } from "./collaboration";
import {
  Sparkles,
  Users,
  Undo2,
  Redo2,
  FileCode2,
  KeySquare,
} from "lucide-react";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Eye,
  GripVertical,
  KeyRound,
  Link2,
  Play,
  Plus,
  Save,
  Settings2,
  Shuffle,
  Table2,
  Trash2,
  X,
} from "lucide-react";
import {
  api,
  change,
  colors,
  Column,
  Doc,
  patch,
  pk,
  roleLabel,
  rows,
  Table,
  Result,
} from "./model";

type Props = {
  logged: boolean;
  loginAI: () => void;
  openAI: boolean;
  consumed: () => void;
  reload: () => void;
  home: () => void;
  save: () => void;
  theme: React.ReactNode;
  dirty: React.MutableRefObject<boolean>;
  invalidate: () => void;
};
const clamp = (n: number, lo: number, hi: number) =>
  Math.min(hi, Math.max(lo, n));
const uid = () => crypto.randomUUID();
function freeName(base: string, list: { name: string }[]) {
  let i = 1;
  while (list.some((t) => t.name === base + i)) i++;
  return base + i;
}
export default function Editor({
  logged,
  loginAI,
  openAI,
  consumed,
  reload,
  home,
  save,
  theme,
  dirty,
  invalidate,
}: Props) {
  const dispatch = useDispatch(),
    doc = useSelector((s: Doc) => s),
    { tables, seed } = doc;
  const viewer = doc.role === "viewer",
    owner = doc.role === "owner";
  const [tid, select] = useState(tables[0].id),
    [cid, focus] = useState(tables[0].columns[1]?.id || "pk"),
    [drawer, panel] = useState("");
  const viewport = useRef<SchemaViewportHandle>(null);
  const cancelDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelDrag.current?.(), []);
  const [overlay, open] = useState("");
  useEffect(() => {
    if (openAI) {
      open("ai");
      consumed();
    }
  }, [openAI]);
  const changes = useQuery<{ role: string; revision: number }>({
    queryKey: ["revision", doc.id],
    queryFn: () => api("projects/" + doc.id + "/revision"),
    enabled: !!doc.id,
    refetchInterval: 12000,
  });
  const outdated =
    !!changes.data &&
    (changes.data.revision > doc.revision || changes.data.role !== doc.role);
  const SchemaDialog = overlay === "ai" ? AiDialog : ImportDialog;
  const [error, fail] = useState(""),
    [saving, saveState] = useState(false),
    [busy, wait] = useState(false),
    [result, show] = useState<{ output: Result; document: Doc }>();
  const saved = useRef(tables),
    revision = useRef(doc.revision),
    pending = useRef(false);
  const live = useRef(tables);
  const history = useChanges(
    { tables, seed },
    (s) => dispatch(patch(s)),
    !!result || !!overlay || busy || viewer,
  );
  live.current = tables;
  const types = useQuery<Record<string, string>>({
    queryKey: ["types"],
    queryFn: () => api("types"),
  });
  const t = tables.find((t) => t.id === tid) ?? tables[0],
    c = t.columns.find((c) => c.id === cid) ?? t.columns[0];
  const [search, filter] = useState("");
  const tableMap = new Map(tables.map((tab) => [tab.id, tab]));
  const canvasWidth = Math.max(4300, ...tables.map((tab) => tab.x + 500));
  const canvasHeight = Math.max(
    5150,
    ...tables.map((tab) => tab.y + tab.columns.length * 32 + 400),
  );
  const primary = (tab: Table, col: Column) =>
    tab.prisma ? tab.prisma.primary.includes(col.id) : col === tab.columns[0];
  const fixed =
    primary(t, c) ||
    !!c.target ||
    tables.some((tab) =>
      tab.columns.some((x) => x.ref === t.id && x.target === c.id),
    );
  const update = (changes: Partial<Table>) =>
    dispatch(change({ id: t.id, changes }));
  const edit = (changes: Partial<Column>, replace = false) =>
    update({
      columns: t.columns.map((x) =>
        x.id === c.id
          ? {
              ...(replace
                ? {
                    id: c.id,
                    name: c.name,
                    kind: c.kind,
                    list: c.list,
                    unique: c.unique,
                  }
                : x),
              ...changes,
            }
          : x,
      ),
    });
  function pick(table: Table, col = table.columns[0], settings = true) {
    select(table.id);
    focus(col.id);
    if (settings) panel("settings");
  }
  function center(table: Table, column?: Column) {
    pick(table, column || table.columns[1] || table.columns[0], false);
    panel("");
    const view = viewport.current!;
    const el = view.element()!;
    const targetZoom = Math.max(view.zoom(), 0.8);
    view.setView(targetZoom, {
      left: (table.x + 120) * targetZoom - el.clientWidth / 2,
      top:
        (table.y + (column ? 60 + 32 * table.columns.indexOf(column) : 90)) *
          targetZoom -
        el.clientHeight / 2,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  function fit(source = tables) {
    const view = viewport.current!;
    const el = view.element()!;
    const width = Math.max(...source.map((t) => t.x + 270)),
      height = Math.max(
        ...source.map((t) => t.y + 105 + t.columns.length * 32),
      );
    view.setView(
      Math.min(el.clientWidth / width, el.clientHeight / height, 1.25),
      { left: 0, top: 0 },
    );
  }
  useEffect(() => {
    if (tables.length > 15) viewport.current?.setView(0.8, { left: 0, top: 0 });
    else fit();
  }, []);
  async function persist() {
    if (viewer || !doc.id || tables === saved.current) return true;
    if (pending.current) return false;
    pending.current = true;
    saveState(true);
    try {
      const r = await api("projects/" + doc.id + "/schema", "PUT", {
        tables,
        revision: revision.current,
      });
      revision.current = r.revision;
      dispatch(patch({ revision: r.revision, role: r.role }));
      saved.current = tables;
      dirty.current = live.current !== tables;
      invalidate();
      return !dirty.current;
    } catch (e) {
      fail((e as Error).message);
      return false;
    } finally {
      saveState(false);
      pending.current = false;
    }
  }
  useEffect(() => {
    fail("");
    dirty.current = tables !== saved.current;
    if (!dirty.current || saving || !doc.id) return;
    const id = setTimeout(() => void persist(), 950);
    return () => clearTimeout(id);
  }, [tables, doc.revision]);
  async function generate(preview: boolean) {
    wait(true);
    fail("");
    try {
      if (!(await persist())) return;
      const args = doc.id
        ? { projectId: doc.id, revision: revision.current, seed }
        : { tables, seed };
      const output = await api(
        "generate" + (preview ? "/preview" : ""),
        "POST",
        args,
      );
      if (live.current !== tables)
        throw new Error(
          "The schema changed while generating. Run again to use the latest changes.",
        );
      show({ output, document: doc });
      invalidate();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  function addTable() {
    const view = viewport.current!;
    const el = view.element()!;
    const zoom = view.zoom();
    const next = {
      id: uid(),
      name: freeName("table_", tables),
      count: 100,
      x: Math.min(
        16000,
        Math.round(el.scrollLeft / zoom) + 70 + (tables.length % 10) * 12,
      ),
      y: Math.min(
        60000,
        Math.round(el.scrollTop / zoom) + 65 + (tables.length % 10) * 15,
      ),
      columns: [pk],
    };
    dispatch(patch({ tables: [...tables, next] }));
    pick(next);
  }
  function addColumn(table: Table) {
    const col = {
      id: uid(),
      name: freeName("field_", table.columns),
      kind: "String",
    };
    dispatch(
      change({ id: table.id, changes: { columns: [...table.columns, col] } }),
    );
    pick(table, col);
  }
  function remove() {
    if (tables.some((x) => x.columns.some((c) => c.ref === t.id)))
      return fail("Remove references to this table first.");
    if (!confirm("Remove " + t.name + " and its columns?")) return;
    const next = tables
      .filter((x) => x !== t)
      .map((x) =>
        x.prisma?.implicit?.some((edge) => edge.ref === t.id)
          ? {
              ...x,
              prisma: {
                ...x.prisma,
                implicit: x.prisma.implicit.filter((edge) => edge.ref !== t.id),
              },
            }
          : x,
      );
    dispatch(patch({ tables: next }));
    pick(next[0]);
  }
  function drag(e: React.PointerEvent, table?: Table) {
    const touch = e.pointerType === "touch";
    if (e.button !== 0 || (touch && (!table || viewer || !e.isPrimary))) return;
    if (viewer && table) {
      pick(table, table.columns[0], false);
      return;
    }
    e.preventDefault();
    cancelDrag.current?.();
    const view = viewport.current!,
      el = view.element()!,
      zoom = view.zoom(),
      left = el.scrollLeft,
      top = el.scrollTop,
      x = e.clientX,
      y = e.clientY,
      pointer = e.pointerId;
    let dx = 0,
      dy = 0,
      frame = 0;
    let lastX = table?.x,
      lastY = table?.y;
    if (table) {
      select(table.id);
      history.drag.current = {};
    }
    function render() {
      frame = 0;
      if (!table) {
        el.scrollTo({ left: left - dx, top: top - dy, behavior: "instant" });
        return;
      }
      const x = clamp(Math.round(table.x + dx / zoom), 0, 16000);
      const y = clamp(Math.round(table.y + dy / zoom), 0, 60000);
      if (x === lastX && y === lastY) return;
      lastX = x;
      lastY = y;
      dispatch(change({ id: table.id, changes: { x, y } }));
    }
    function move(event: PointerEvent) {
      if (event.pointerId !== pointer) return;
      const nextX = event.clientX - x;
      const nextY = event.clientY - y;
      if (touch && dx === 0 && dy === 0 && Math.hypot(nextX, nextY) <= 5)
        return;
      dx = nextX;
      dy = nextY;
      if (!frame) frame = requestAnimationFrame(render);
    }
    function disconnect() {
      cancelAnimationFrame(frame);
      frame = 0;
      history.drag.current = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", stop);
      window.removeEventListener("pointercancel", stop);
      window.removeEventListener("blur", disconnect);
      cancelDrag.current = null;
    }
    function stop(event: PointerEvent) {
      if (event.pointerId !== pointer) return;
      if (frame) {
        cancelAnimationFrame(frame);
        if (table) flushSync(render);
        else render();
      }
      disconnect();
    }
    cancelDrag.current = disconnect;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    window.addEventListener("blur", disconnect);
  }
  function sqlType(column: Column) {
    if (column.target) return "FK";
    if (column.json) return "JSONB";
    const kind =
      column.kind === "Reference"
        ? (tables.find((p) => p.id === column.ref)?.columns[0].kind ??
          column.kind)
        : column.kind;
    return (types.data?.[kind] ?? kind) + (column.list ? "[]" : "");
  }
  const [hovered, highlight] = useState("");
  const endpoints = new Set<Column>();
  const relations: {
    id: string;
    label: string;
    description: string;
    to: Table;
    column?: Column;
    active: boolean;
  }[] = [];
  const links: React.ReactNode[] = [],
    foreground: React.ReactNode[] = [];
  let total = 0;
  tables.forEach((tab, i) => {
    function connect(
      parent: Table,
      field: string,
      target: string,
      col?: Column,
      dest?: Column,
    ) {
      const id = tab.id + "." + field + "." + parent.id + "." + target;
      const adjacent = parent === t || tab === t;
      const focused = hovered ? hovered === id : col === c || dest === c;
      const active = hovered === id || (!hovered && col === c);
      const implicit = !col;
      total++;
      if (adjacent) {
        const forward = tab === t && (tab !== parent || dest !== c);
        const to = forward ? parent : tab;
        const label = to.name + "." + (forward ? target : field);
        const description = implicit
          ? "Many to many · " + (forward ? field : target)
          : forward
            ? field + " →"
            : target + " ←";
        relations.push({
          id,
          label,
          description,
          to,
          column: forward ? dest : col,
          active: focused,
        });
      }
      if (focused && col && dest) {
        endpoints.add(col);
        endpoints.add(dest);
      }
      const near = Math.abs(parent.x - tab.x) < 250;
      const a = tab.x + (near || tab.x < parent.x ? 240 : 0),
        b = parent.x + (near || tab.x > parent.x ? 240 : 0),
        y = tab.y + (col ? 60 + tab.columns.indexOf(col) * 32 : 22),
        v = parent.y + (dest ? 60 + parent.columns.indexOf(dest) * 32 : 22);
      const m = near ? Math.max(a, b) + 32 + (total % 4) * 7 : (a + b) / 2;
      const color = focused ? "var(--violet)" : colors[i % 5];
      const side = near || tab.x > parent.x ? 1 : -1;
      (active ? foreground : links).push(
        <g
          key={id}
          opacity={focused || adjacent ? 1 : tables.length > 15 ? 0.35 : 0.78}
          stroke={color}
          fill={color}
        >
          <title>
            {tab.name}.{field} {implicit ? "↔" : "→"} {parent.name}.{target}
          </title>
          <path
            vectorEffect="non-scaling-stroke"
            strokeLinejoin="round"
            strokeDasharray={implicit ? "6 5" : undefined}
            d={
              near
                ? "M" + a + " " + y + " H" + m + " V" + v + " H" + b
                : "M" +
                  a +
                  " " +
                  y +
                  " C" +
                  m +
                  " " +
                  y +
                  " " +
                  m +
                  " " +
                  v +
                  " " +
                  b +
                  " " +
                  v
            }
            fill="none"
            strokeWidth={focused ? 3 : adjacent ? 2.3 : 1.6}
          />
          <g transform={`translate(${a} ${y})`}>
            <circle className="wireTip" r={4} />
          </g>
          <g transform={`translate(${b} ${v})`}>
            {implicit ? (
              <circle className="wireTip" r={4} />
            ) : (
              <polygon
                className="wireTip"
                points={`0,0 ${side * 10},-5 ${side * 10},5`}
              />
            )}
          </g>
        </g>,
      );
    }
    for (const col of tab.columns) {
      const parent = col.ref && tableMap.get(col.ref);
      if (!parent) continue;
      const dest = col.target
        ? parent.columns.find((x) => x.id === col.target)
        : parent.columns[0];
      if (dest) connect(parent, col.name, dest.name, col, dest);
    }
    for (const edge of tab.prisma?.implicit ?? []) {
      const parent = tableMap.get(edge.ref);
      if (parent) connect(parent, edge.field, edge.target);
    }
  });
  return (
    <div className="editor">
      <div className="toolbar">
        <button
          title="Back"
          className="icon"
          onClick={async () => {
            if (
              (await persist()) ||
              confirm("Leave and discard unsaved changes?")
            )
              home();
          }}
        >
          <ArrowLeft />
        </button>
        <b>{doc.name}</b>
        <small>
          {doc.id
            ? saving
              ? "Saving…"
              : saved.current === tables
                ? "✓ Saved"
                : "Unsaved"
            : "Playground"}
        </small>
        <div className="spacer" />
        {theme}
        <button
          className="btn"
          disabled={saving || busy || viewer}
          onClick={() => (doc.id ? persist() : save())}
        >
          <Save />
          {viewer
            ? "View only"
            : doc.id
              ? "Save"
              : logged
                ? "Save project"
                : "Sign in to save"}
        </button>
        <button
          className="btn"
          disabled={busy || saving}
          onClick={() => generate(true)}
        >
          <Eye />
          Preview
        </button>
        <button
          className="primary"
          disabled={busy || saving}
          onClick={() => generate(false)}
        >
          <Play />
          {busy ? "Working…" : "Generate data"}
        </button>
      </div>
      {(outdated || changes.isError) && (
        <div className="syncBanner">
          {changes.isError
            ? "Access unavailable. Return to your projects."
            : "Project updated by a teammate."}
          <button className="link" onClick={reload}>
            Reload project
          </button>
          {dirty.current && (
            <button className="link" onClick={save}>
              Create personal copy
            </button>
          )}
        </div>
      )}
      <div className="editorActions">
        {doc.id && owner && (
          <button onClick={() => open("share")}>
            <Users />
            Add Collaborator
          </button>
        )}
        {doc.id && doc.role && <b>{roleLabel(doc.role)}</b>}
        {!viewer && (
          <>
            <button
              className="icon"
              aria-label="Undo"
              title="Undo (Ctrl+Z)"
              disabled={!history.past || busy}
              onClick={history.undo}
            >
              <Undo2 />
            </button>
            <button
              className="icon"
              aria-label="Redo"
              title="Redo (Ctrl+Shift+Z)"
              disabled={!history.future || busy}
              onClick={history.redo}
            >
              <Redo2 />
            </button>
            <button onClick={() => open("sql")} disabled={busy || saving}>
              <FileCode2 />
              Import SQL / Prisma
            </button>
            <button
              className="link"
              onClick={() => (logged ? open("ai") : loginAI())}
              disabled={busy || saving}
            >
              <Sparkles />
              Generate with AI
            </button>
          </>
        )}
        {(!doc.id || owner) && (
          <button
            title={doc.id ? "Manage API keys" : "Save a project to create keys"}
            onClick={() => (doc.id ? open("keys") : save())}
          >
            <KeySquare />
            API keys
          </button>
        )}
      </div>
      {overlay === "share" && doc.id && owner && (
        <Share name={doc.name} id={doc.id} close={() => open("")} />
      )}
      {(overlay === "sql" || overlay === "ai") && !viewer && (
        <SchemaDialog
          close={() => open("")}
          apply={(next) => {
            dispatch(patch({ tables: next }));
            pick(next[0], next[0].columns[1] ?? next[0].columns[0], false);
            panel("");
            open("");
            filter("");
            if (next.length > 15)
              viewport.current?.setView(0.8, { left: 0, top: 0 });
            else fit(next);
          }}
        />
      )}
      {overlay === "keys" && doc.id && (
        <Keys id={doc.id} close={() => open("")} />
      )}
      <div className="mobilebar">
        <button onClick={() => panel(drawer === "tables" ? "" : "tables")}>
          <Table2 /> Tables
        </button>
        <button onClick={() => panel(drawer === "settings" ? "" : "settings")}>
          <Settings2 /> Settings
        </button>
      </div>
      <div className="work">
        <aside className={drawer === "tables" ? "open" : ""}>
          <div className="row">
            <h3>Tables ({tables.length})</h3>
            <div className="spacer" />
            <button
              title="Add table"
              className="icon"
              disabled={viewer || tables.length >= 150}
              onClick={addTable}
            >
              <Plus />
            </button>
          </div>
          {tables.length > 10 && (
            <input
              placeholder="Find table"
              aria-label="Find table"
              value={search}
              onChange={(e) => filter(e.target.value)}
            />
          )}
          {tables.map(
            (tab, i) =>
              (tables.length <= 10 ||
                [tab.name, tab.id].some((x) =>
                  x.toLowerCase().includes(search.toLowerCase()),
                )) && (
                <button
                  title={tab.name}
                  key={tab.id}
                  className={"tablelink " + (tab.id === t.id ? "active" : "")}
                  onClick={() => center(tab)}
                >
                  <Table2 style={{ color: colors[i % 5] }} />
                  <span>{tab.name}</span>
                  <small>{tab.count}</small>
                </button>
              ),
          )}
          <div className="seed">
            <label>
              Generation seed
              <div className="row">
                <input
                  type="number"
                  min={0}
                  max={2147483647}
                  value={seed}
                  onChange={(e) => dispatch(patch({ seed: +e.target.value }))}
                />
                <button
                  className="icon"
                  title="Randomize seed"
                  onClick={() =>
                    dispatch(
                      patch({ seed: Math.floor(Math.random() * 2147483647) }),
                    )
                  }
                >
                  <Shuffle />
                </button>
              </div>
            </label>
            <small>Use the same seed to reproduce your dataset.</small>
          </div>
        </aside>
        <div className="stage">
          <SchemaViewport
            ref={viewport}
            width={canvasWidth}
            height={canvasHeight}
            onBackgroundPointerDown={(e) => drag(e)}
            onPinchStart={() => cancelDrag.current?.()}
            onFit={() => fit()}
          >
            <svg className="wires" width={canvasWidth} height={canvasHeight}>
              {links}
            </svg>
            {foreground.length > 0 && (
              <svg
                className="wires foreground"
                width={canvasWidth}
                height={canvasHeight}
              >
                {foreground}
              </svg>
            )}
            {tables.map((tab, i) => (
              <div
                className={"entity " + (tab === t ? "selected" : "")}
                key={tab.id}
                style={
                  {
                    left: tab.x,
                    top: tab.y,
                    "--accent": colors[i % 5],
                  } as React.CSSProperties
                }
                onPointerDown={(e) => e.stopPropagation()}
              >
                <div
                  className="handle"
                  data-draggable={viewer ? undefined : ""}
                  onPointerDown={(e) => drag(e, tab)}
                  onDoubleClick={() => pick(tab)}
                >
                  <Table2 />
                  <b>{tab.name}</b>
                  <small>{tab.count}</small>
                  <GripVertical />
                </div>
                {tab.columns.map((col, n) => (
                  <button
                    className={
                      col === c ? "picked" : endpoints.has(col) ? "related" : ""
                    }
                    key={col.id}
                    onClick={() => pick(tab, col)}
                  >
                    {primary(tab, col) ? (
                      <KeyRound color="#d59221" />
                    ) : col.ref ? (
                      <Link2 color={colors[i % 5]} />
                    ) : (
                      <span className="dot" />
                    )}
                    <span>{col.name}</span>
                    <code>{sqlType(col)}</code>
                  </button>
                ))}
                <button
                  className="addfield"
                  disabled={viewer || tab.columns.length >= 128}
                  onClick={() => addColumn(tab)}
                >
                  <Plus />
                  Add column
                </button>
              </div>
            ))}
          </SchemaViewport>
        </div>
        <aside className={"inspector " + (drawer === "settings" ? "open" : "")}>
          <div className="row">
            <h3>Table settings</h3>
            <div className="spacer" />
            <button
              className="icon danger"
              title="Delete table"
              disabled={viewer || tables.length === 1}
              onClick={remove}
            >
              <Trash2 />
            </button>
            <button
              className="icon mobile"
              title="Close settings"
              onClick={() => panel("")}
            >
              <X />
            </button>
          </div>
          <label>
            Table name
            <input
              disabled={viewer}
              value={t.name}
              onChange={(e) => update({ name: e.target.value })}
            />
          </label>
          <label>
            Rows
            <input
              disabled={viewer}
              type="number"
              min={1}
              max={10000}
              value={t.count || ""}
              onChange={(e) => update({ count: +e.target.value })}
            />
          </label>
          {relations.length > 0 && (
            <details className="relations" open key={t.id}>
              <summary>Connections ({relations.length})</summary>
              <div onMouseLeave={() => highlight("")}>
                {relations.map((edge) => (
                  <button
                    key={edge.id}
                    className={edge.active ? "focused" : ""}
                    onMouseEnter={() => highlight(edge.id)}
                    onFocus={() => highlight(edge.id)}
                    onBlur={() => highlight("")}
                    onClick={() => {
                      highlight("");
                      filter("");
                      center(edge.to, edge.column);
                    }}
                  >
                    <small>{edge.description}</small>
                    {edge.label}
                  </button>
                ))}
              </div>
            </details>
          )}
          <hr />
          <fieldset disabled={viewer}>
            <div className="row">
              <h3>Column settings</h3>
              <div className="spacer" />
              <button
                title="Delete column"
                className="icon danger"
                disabled={
                  fixed ||
                  t.columns.length === 1 ||
                  t.prisma?.unique.some((k) => k.includes(c.id))
                }
                onClick={() => {
                  update({ columns: t.columns.filter((x) => x.id !== c.id) });
                  focus("pk");
                }}
              >
                <Trash2 />
              </button>
            </div>
            <label>
              Column name
              <input
                value={c.name}
                onChange={(e) => edit({ name: e.target.value })}
              />
            </label>
            <label>
              Generator
              <select
                value={c.kind}
                disabled={fixed}
                onChange={(e) => edit({ kind: e.target.value }, true)}
              >
                {Object.keys(types.data ?? { [c.kind]: "" }).map((k) => (
                  <option key={k}>{k}</option>
                ))}
              </select>
            </label>
            {types.error && <p className="danger">{types.error.message}</p>}
            <small>
              {c.target
                ? "References " +
                  tableMap.get(c.ref!)?.name +
                  "." +
                  tableMap.get(c.ref!)?.columns.find((x) => x.id === c.target)
                    ?.name
                : "SQL type · " + sqlType(c)}{" "}
              {primary(t, c) ? " · Primary key" : ""}
            </small>
            {c.kind === "Reference" && (
              <label>
                References
                <select
                  value={c.ref ?? ""}
                  onChange={(e) => edit({ ref: e.target.value })}
                >
                  <option value="">Choose table</option>
                  {tables
                    .filter(
                      (x) =>
                        x !== t &&
                        (!x.prisma ||
                          (x.prisma.primary.length === 1 &&
                            primary(x, x.columns[0]) &&
                            !x.columns[0].target)),
                    )
                    .map((x) => (
                      <option key={x.id} value={x.id}>
                        {x.name}.{x.columns[0].name}
                      </option>
                    ))}
                </select>
              </label>
            )}
            {!c.target && ["Integer", "Decimal"].includes(c.kind) && (
              <div className="row">
                <label>
                  Min
                  <input
                    type="number"
                    value={c.min ?? 1}
                    onChange={(e) => edit({ min: +e.target.value })}
                  />
                </label>
                <label>
                  Max
                  <input
                    type="number"
                    value={c.max ?? 100}
                    onChange={(e) => edit({ max: +e.target.value })}
                  />
                </label>
              </div>
            )}
            <ExtraFields c={c} t={t} edit={edit} />
            {["Decimal", "Computed"].includes(c.kind) && (
              <label>
                Decimal places
                <input
                  type="number"
                  min={0}
                  max={4}
                  value={c.precision ?? 2}
                  onChange={(e) => edit({ precision: +e.target.value })}
                />
              </label>
            )}
            {c.kind === "String" && !c.target && (
              <label>
                Length
                <input
                  type="number"
                  min={1}
                  max={64}
                  value={c.length ?? 10}
                  onChange={(e) => edit({ length: +e.target.value })}
                />
              </label>
            )}
            {["Date", "Timestamp"].includes(c.kind) && (
              <>
                <label>
                  Start date
                  <input
                    type="date"
                    value={c.start ?? "2024-01-01"}
                    onChange={(e) => edit({ start: e.target.value })}
                  />
                </label>
                <label>
                  End date
                  <input
                    type="date"
                    value={c.end ?? "2026-12-31"}
                    onChange={(e) => edit({ end: e.target.value })}
                  />
                </label>
              </>
            )}
            {["Enum", "Constant"].includes(c.kind) && (
              <label>
                {c.kind === "Enum" ? "Values (comma separated)" : "Value"}
                <input
                  value={c.values ?? ""}
                  onChange={(e) =>
                    edit({ values: e.target.value, weights: undefined })
                  }
                />
              </label>
            )}
            {!fixed && c.kind !== "Computed" && (
              <>
                <label className="row">
                  <input
                    type="checkbox"
                    checked={!!c.unique}
                    disabled={!!c.weights}
                    onChange={(e) => edit({ unique: e.target.checked })}
                  />{" "}
                  Unique values
                </label>
                <label>
                  Null probability (%)
                  <input
                    type="number"
                    min={0}
                    max={100}
                    value={c.nulls ?? 0}
                    onChange={(e) => edit({ nulls: +e.target.value })}
                  />
                </label>
              </>
            )}
          </fieldset>
        </aside>
      </div>
      <div className="status">
        <Database />
        {tables.length} tables · {rows(tables).toLocaleString()} rows · {total}{" "}
        connections
        <div className="spacer" />
        Seed {seed}
      </div>
      {error && (
        <button role="alert" className="toast" onClick={() => fail("")}>
          {error}
          <X />
        </button>
      )}
      {result && (
        <Preview
          result={result.output}
          doc={result.document}
          close={() => show(undefined)}
        />
      )}
    </div>
  );
}
function Preview({
  result,
  doc,
  close,
}: {
  result: Result;
  doc: Doc;
  close: () => void;
}) {
  const [tab, set] = useState(doc.tables[0].name),
    [page, go] = useState(0),
    [error, fail] = useState(""),
    [busy, wait] = useState(false);
  const records = result.data[tab];
  async function download(format: string) {
    wait(true);
    fail("");
    try {
      const blob = await api("export", "POST", {
        tables: doc.tables,
        seed: doc.seed,
        format,
        table: tab,
      });
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = (format === "csv" ? tab : "fixtureforge") + "." + format;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 1500);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <div className="shade">
      <section role="dialog" className="dialog preview">
        <button className="icon close" title="Close preview" onClick={close}>
          <X />
        </button>
        <h2>{result.preview ? "Data preview" : "Dataset generated"}</h2>
        <small>
          {result.preview ? "First 20 rows per table · " : ""}
          {result.rows} total rows · {result.duration} ms · Seed {doc.seed}
        </small>
        {doc.tables.length > 10 && (
          <select
            aria-label="Preview table"
            value={tab}
            onChange={(e) => {
              set(e.target.value);
              go(0);
            }}
          >
            {doc.tables.map((x) => (
              <option key={x.id} value={x.name}>
                {x.name} ({x.count})
              </option>
            ))}
          </select>
        )}
        <div className="tabs">
          {doc.tables.map((t) => (
            <button
              key={t.id}
              className={tab === t.name ? "active" : ""}
              onClick={() => {
                set(t.name);
                go(0);
              }}
            >
              {t.name} ({t.count})
            </button>
          ))}
        </div>
        <div className="gridbox">
          <table>
            <thead>
              <tr>
                {Object.keys(records[0]).map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {records.slice(page * 20, page * 20 + 20).map((r, i) => (
                <tr key={i}>
                  {Object.entries(r).map(([k, v]) => (
                    <td key={k}>
                      {v === null ? (
                        <em>NULL</em>
                      ) : typeof v === "object" ? (
                        JSON.stringify(v)
                      ) : (
                        String(v)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="row pages">
          <small>
            Page {page + 1} of {Math.ceil(records.length / 20)}
          </small>
          <button
            title="Previous page"
            className="icon"
            disabled={!page}
            onClick={() => go(page - 1)}
          >
            <ChevronLeft />
          </button>
          <button
            title="Next page"
            className="icon"
            disabled={(page + 1) * 20 >= records.length}
            onClick={() => go(page + 1)}
          >
            <ChevronRight />
          </button>
        </div>
        <div className="row exports">
          <b>Export full data</b>
          <div className="spacer" />
          {["csv", "json", "sql"].map((f) => (
            <button
              className={f === "sql" ? "primary" : "btn"}
              disabled={busy}
              key={f}
              onClick={() => download(f)}
            >
              <Download />
              {f === "csv" ? tab + " · " : ""}
              {f.toUpperCase()}
            </button>
          ))}
        </div>
        {error && <p className="danger">{error}</p>}
      </section>
    </div>
  );
}
