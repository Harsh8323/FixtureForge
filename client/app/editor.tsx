import { Badge, cell, DataView, Runs, useSamples } from "./studio-data";
import { useEffectEvent, useEffect, useRef, useState } from "react";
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
  Check,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  Dices,
  Network,
  Ellipsis,
  KeyRound,
  Link2,
  Plus,
  Save,
  Settings2,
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

// Expand the existing saved layout without modifying projects on load.
const cardX = (t: Table) => 1200 + t.x * 1.32;
const cardY = (t: Table) => 1000 + t.y * 1.08;
const cardWidth = 310;
const colorFor = (i: number) => colors[i % colors.length];
function sampleText(value: unknown) {
  const text = cell(value);
  if (/^[a-f0-9]{8}-[a-f0-9]{4}-/i.test(text)) return text.slice(0, 8);
  return text.replace(/^(\d{4}-\d\d-\d\d)T/, "$1 ");
}
type Point = [number, number];
// Round each corner without overshooting short horizontal or vertical segments.
function connector(points: Point[]) {
  const path = ["M", ...points[0]];
  const distance = (a: Point, b: Point) => Math.hypot(a[0] - b[0], a[1] - b[1]);
  for (let i = 1; i < points.length - 1; i++) {
    const current = points[i],
      prev = points[i - 1],
      next = points[i + 1];
    const r = Math.min(
      10,
      distance(current, prev) / 2,
      distance(current, next) / 2,
    );
    const approach = (p: Point) =>
      current.map((v, k) => v + Math.sign(p[k] - v) * r);
    path.push("L", ...approach(prev), "Q", ...current, ...approach(next));
  }
  return [...path, "L", ...points[points.length - 1]].join(" ");
}
function routeWire(
  tables: Table[],
  a: number,
  y: number,
  m: number,
  v: number,
  b: number,
) {
  const direct: Point[] = [
    [a, y],
    [m, y],
    [m, v],
    [b, v],
  ];
  // Use the gap above or below an intervening card when crossing columns.
  if (Math.abs(b - a) < cardWidth + 60) return connector(direct);
  const lo = Math.min(a, b),
    hi = Math.max(a, b);
  const between = tables.filter(
    (t) => cardX(t) > lo && cardX(t) + cardWidth < hi,
  );
  const bottom = (t: Table) => cardY(t) + 60 + t.columns.length * 32;
  const clear = (lane: number) =>
    between.every((t) => lane < cardY(t) - 10 || lane > bottom(t) + 10);
  if (clear(y) && clear(v)) return connector(direct);
  const lanes = between
    .flatMap((t) => [cardY(t) - 19, bottom(t) + 19])
    .filter(clear);
  const cost = (lane: number) => Math.abs(lane - y) + Math.abs(lane - v);
  const lane = lanes.sort((a, b) => cost(a) - cost(b))[0];
  if (lane === undefined) return connector(direct);
  const stub = Math.sign(b - a) * 28;
  return connector([
    [a, y],
    [a + stub, y],
    [a + stub, lane],
    [b - stub, lane],
    [b - stub, v],
    [b, v],
  ]);
}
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
  const start =
    doc.name === "Storefront checkout"
      ? (tables.find((t) => t.id === "orders") ?? tables[0])
      : tables[0];
  const [tid, select] = useState(start.id),
    [cid, focus] = useState(
      start.columns.find((c) => c.id === "status")?.id ??
        start.columns[1]?.id ??
        start.columns[0].id,
    ),
    [drawer, panel] = useState("");
  const [viewTab, switchTab] = useState("Schema"),
    [mode, setMode] = useState("Sample");
  const samples = useSamples(doc, viewTab === "Data");
  const viewport = useRef<SchemaViewportHandle>(null);
  const cancelDrag = useRef<(() => void) | null>(null);
  useEffect(() => () => cancelDrag.current?.(), []);
  const [menu, showMenu] = useState(false);
  const [overlay, open] = useState("");
  useEffect(() => {
    if (openAI) {
      open("ai");
      consumed();
    }
  }, [openAI]);
  useEffect(() => {
    if (!menu) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as Element).closest(".stageActions,.menuTrigger"))
        showMenu(false);
    };
    const escape = (e: KeyboardEvent) => {
      if (e.key === "Escape") showMenu(false);
    };
    document.addEventListener("pointerdown", close);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", close);
      document.removeEventListener("keydown", escape);
    };
  }, [menu]);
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
  const tableColors = new Map(tables.map((tab, i) => [tab.id, colorFor(i)]));
  const tableMap = new Map(tables.map((tab) => [tab.id, tab]));
  const canvasWidth = Math.max(4300, ...tables.map((tab) => cardX(tab) + 1200));
  const canvasHeight = Math.max(
    5150,
    ...tables.map((tab) => cardY(tab) + tab.columns.length * 32 + 1000),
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
      left: (cardX(table) + cardWidth / 2) * targetZoom - el.clientWidth / 2,
      top:
        (cardY(table) +
          (column ? 69 + 32 * table.columns.indexOf(column) : 90)) *
          targetZoom -
        el.clientHeight / 2,
      behavior: matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "instant"
        : "smooth",
    });
  }
  function fit(source = tables, automatic = false) {
    const view = viewport.current!;
    const el = view.element()!;
    if (!el.clientWidth) return;
    const left = Math.min(...source.map(cardX)),
      top = Math.min(...source.map(cardY));
    const width = Math.max(...source.map(cardX)) + cardWidth - left;
    const height =
      Math.max(...source.map((t) => cardY(t) + 60 + t.columns.length * 32)) -
      top;
    const room = Math.max(
      1,
      el.clientHeight -
        (el.clientHeight < 430 || el.clientWidth < 660 ? 68 : 84),
    );
    const scale = Math.max(
      0.025,
      Math.min(
        (el.clientWidth - (el.clientWidth < 800 ? 36 : 92)) / width,
        (room - 32) / height,
        1,
      ),
    );
    // A whole-diagram overview can make text unreadable on phones. Keep
    // the active card in reach and reserve explicit Fit for the full overview.
    if (automatic && (scale < 0.72 || source.length > 15)) {
      const active = source.find((tab) => tab.id === tid) ?? source[0];
      const zoom = Math.min(
        1,
        Math.max(0.75, (room - 22) / (60 + active.columns.length * 32)),
        Math.max(0.8, (el.clientWidth - 32) / cardWidth),
      );
      const height = (60 + active.columns.length * 32) * zoom;
      view.setView(zoom, {
        left: (cardX(active) + cardWidth / 2) * zoom - el.clientWidth / 2,
        top: cardY(active) * zoom - Math.max(12, (room - height) / 2),
      });
      return;
    }
    view.setView(scale, {
      left: (left + width / 2) * scale - el.clientWidth / 2,
      top: (top + height / 2) * scale - room / 2,
    });
  }
  function arrange() {
    const cols = Math.ceil(Math.sqrt(tables.length * 1.4));
    const heights = Array(cols).fill(40);
    const next = tables.map((tab, i) => {
      const col = i % cols;
      const y = heights[col];
      heights[col] += 100 + 32 * tab.columns.length;
      return { ...tab, x: 40 + col * 316, y };
    });
    dispatch(patch({ tables: next }));
    requestAnimationFrame(() => fit(next, true));
  }
  const reframe = useEffectEvent(() => fit(tables, true));
  useEffect(() => {
    const el = viewport.current?.element();
    if (!el) return;
    let width = 0,
      height = 0;
    const observer = new ResizeObserver(() => {
      // Hidden tabs should retain the user's pan and zoom when reopened.
      if (!el.clientWidth || !el.clientHeight) return;
      if (width === el.clientWidth && height === el.clientHeight) return;
      width = el.clientWidth;
      height = el.clientHeight;
      reframe();
    });
    observer.observe(el);
    return () => observer.disconnect();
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
  const returnFocus = useRef<HTMLButtonElement | null>(null);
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
      x: clamp(
        Math.round(
          ((el.scrollLeft + el.clientWidth / 2) / zoom - 1200) / 1.32,
        ) +
          tables.length * 8,
        0,
        16000,
      ),
      y: clamp(
        Math.round(
          ((el.scrollTop + el.clientHeight / 2) / zoom - 1000) / 1.08,
        ) + 30,
        0,
        60000,
      ),
      columns: [pk],
    };
    dispatch(patch({ tables: [...tables, next] }));
    pick(next);
    panel("table");
    requestAnimationFrame(() => {
      if (matchMedia("(min-width:981px)").matches) {
        center(next);
        panel("table");
      }
      document
        .querySelector<HTMLInputElement>('.inspector [aria-label="Table name"]')
        ?.select();
    });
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
      if (drawer === "closed") panel("");
      history.drag.current = {};
    }
    function render() {
      frame = 0;
      if (!table) {
        el.scrollTo({ left: left - dx, top: top - dy, behavior: "instant" });
        return;
      }
      const x = clamp(Math.round(table.x + dx / zoom / 1.32), 0, 16000);
      const y = clamp(Math.round(table.y + dy / zoom / 1.08), 0, 60000);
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
  function sampleValue(tab: Table, col: Column) {
    return (samples.linked?.[tab.name]?.row ?? samples.data?.[tab.name]?.[0])?.[
      col.name
    ];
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
      const near = Math.abs(cardX(parent) - cardX(tab)) < cardWidth + 10;
      const a = cardX(tab) + (near || tab.x < parent.x ? cardWidth : 0),
        b = cardX(parent) + (near || tab.x > parent.x ? cardWidth : 0),
        y = cardY(tab) + (col ? 69 + tab.columns.indexOf(col) * 32 : 26),
        v =
          cardY(parent) + (dest ? 69 + parent.columns.indexOf(dest) * 32 : 26);
      const m = near ? Math.max(a, b) + 32 + (total % 4) * 7 : (a + b) / 2;
      const color =
        drawer === "tables" || focused || adjacent
          ? colorFor(tables.indexOf(parent))
          : "var(--wire)";
      const side = near || tab.x > parent.x ? 1 : -1;
      const tip = near ? 1 : -side;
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
            d={routeWire(tables, a, y, m, v, b)}
            fill="none"
            strokeWidth={focused ? 2.6 : adjacent ? 2 : 1.45}
          />
          <polyline
            points={[a, y - 5, a + tip * 8, y, a, y + 5].join(" ")}
            strokeWidth="2"
            fill="none"
          />
          <line
            x1={b + side * 7}
            x2={b + side * 7}
            y1={v - 6}
            y2={v + 6}
            strokeWidth="2"
          />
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
  const more = (
    <button
      className="icon menuTrigger"
      title="More actions"
      aria-expanded={menu}
      onClick={(e) => {
        returnFocus.current = e.currentTarget;
        showMenu(!menu);
      }}
    >
      <Ellipsis />
    </button>
  );
  const overview = drawer === "tables";
  const detail = drawer === "table";
  const adjacentTables = new Set(relations.map((r) => r.to.id));
  return (
    <div className={"studio editor" + (overlay === "ai" ? " asking" : "")}>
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
        <b className="projectTitle" title={doc.name}>
          {doc.name}
        </b>
        {doc.id ? (
          <button
            className="icon saveIcon"
            aria-label={viewer ? "View only" : "Save"}
            disabled={saving || busy || viewer}
            onClick={() => persist()}
          >
            {saving
              ? "Saving…"
              : saved.current === tables
                ? "✓ Saved"
                : "Unsaved"}
          </button>
        ) : (
          <small className="saveStatus">Playground</small>
        )}
        <div className="segment studioTabs">
          {["Schema", "Data", "Runs"].map((label) => (
            <button
              key={label}
              aria-pressed={label === viewTab}
              onClick={() => {
                showMenu(false);
                if (overlay === "ai") open("");
                switchTab(label);
              }}
            >
              {label}
            </button>
          ))}
        </div>
        <div className="spacer" />
        <label className="seedControl">
          Seed
          <input
            aria-label="Generation seed"
            type="number"
            min={0}
            max={2147483647}
            value={seed}
            onChange={(e) => dispatch(patch({ seed: +e.target.value }))}
            style={{ width: Math.max(58, 22 + String(seed).length * 9) }}
          />
        </label>
        {!doc.id && (
          <button
            className="btn saveDoc"
            title={logged ? "Save project" : "Sign in to save"}
            aria-label={logged ? "Save project" : "Sign in to save"}
            onClick={save}
            disabled={busy || saving}
          >
            <Save />
            <span>{logged ? "Save project" : "Sign in to save"}</span>
          </button>
        )}
        {doc.id && owner && (
          <button
            className="btn shareBtn"
            title="Add Collaborator"
            aria-label="Add Collaborator"
            onClick={() => open("share")}
          >
            <Users />
            <span>Share</span>
          </button>
        )}
        {doc.id && doc.role && (
          <small className="studioRole">{roleLabel(doc.role)}</small>
        )}
        <button
          className="primary"
          title="Generate data"
          aria-label="Generate data"
          disabled={busy || saving}
          onClick={(e) => {
            returnFocus.current = e.currentTarget;
            void generate(false);
          }}
        >
          <Download />
          <span>
            {busy ? (
              "Working…"
            ) : (
              <>
                Generate<span className="sr-only"> data</span>
              </>
            )}
          </span>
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
      {overlay === "share" && doc.id && owner && (
        <Share name={doc.name} id={doc.id} close={() => open("")} />
      )}
      {(overlay === "sql" || overlay === "ai") && !viewer && (
        <SchemaDialog
          close={() => open("")}
          apply={(next) => {
            dispatch(patch({ tables: next }));
            pick(next[0], next[0].columns[1] ?? next[0].columns[0], false);
            panel(next.length > 10 ? "tables" : "");
            open("");
            filter("");
            requestAnimationFrame(() => viewport.current && fit(next, true));
          }}
        />
      )}
      {overlay === "keys" && doc.id && (
        <Keys id={doc.id} close={() => open("")} />
      )}
      {viewTab === "Data" && (
        <DataView
          doc={doc}
          data={samples.data}
          error={samples.error}
          initial={t}
        />
      )}
      {viewTab === "Runs" && <Runs doc={doc} save={save} />}
      <div className="schemaSpace" hidden={viewTab !== "Schema"}>
        <div className="mobilebar">
          <button onClick={() => panel(drawer === "tables" ? "" : "tables")}>
            <Table2 /> Tables
          </button>
          <button
            onClick={() => panel(drawer === "settings" ? "" : "settings")}
          >
            <Settings2 /> Settings
          </button>
        </div>
        <div className="work">
          <aside
            className={"tableDrawer " + (drawer === "tables" ? "open" : "")}
          >
            <div className="row">
              <h3>Tables</h3>
              <small>{rows(tables).toLocaleString()} rows</small>
              <div className="spacer" />
              {more}
              <button
                title="Close tables"
                className="icon"
                onClick={() => panel("")}
              >
                <X />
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
                  <div key={tab.id} className="overviewRow">
                    <button
                      title={tab.name}
                      className="tablelink"
                      onClick={() => {
                        center(tab);
                        panel("table");
                      }}
                    >
                      <Badge index={i} />
                      <span>{tab.name}</span>
                    </button>
                    <input
                      type="number"
                      min={1}
                      max={10000}
                      aria-label={tab.name + " rows"}
                      disabled={viewer}
                      value={tab.count || ""}
                      onChange={(e) =>
                        dispatch(
                          change({
                            id: tab.id,
                            changes: { count: +e.target.value },
                          }),
                        )
                      }
                    />
                  </div>
                ),
            )}
            <small>
              Select a table to change its columns. {total} connections.
            </small>
          </aside>
          <div className="stage">
            {drawer === "closed" && (
              <button
                className="icon restorePanel"
                title="Show settings"
                onClick={() => panel("settings")}
              >
                <Settings2 />
              </button>
            )}
            {menu && (
              <div className="stageActions" onClick={() => showMenu(false)}>
                <button
                  title="Preview"
                  className="icon"
                  aria-label="Preview"
                  onClick={() => generate(true)}
                  disabled={busy || saving}
                >
                  <Eye />
                </button>
                {!viewer && (
                  <button
                    title="Import SQL / Prisma"
                    className="icon"
                    aria-label="Import SQL / Prisma"
                    disabled={busy || saving}
                    onClick={() => open("sql")}
                  >
                    <FileCode2 />
                  </button>
                )}
                {(!doc.id || owner) && (
                  <button
                    title="API keys"
                    aria-label="API keys"
                    className="icon"
                    onClick={() => (doc.id ? open("keys") : save())}
                  >
                    <KeySquare />
                  </button>
                )}
                {theme}
                <button
                  className="icon"
                  title="Browse tables"
                  onClick={() => panel("tables")}
                >
                  <Table2 />
                </button>
                {drawer === "closed" && (
                  <button
                    title="Show settings"
                    className="icon"
                    onClick={() => panel("settings")}
                  >
                    <Settings2 />
                  </button>
                )}
              </div>
            )}
            <SchemaViewport
              ref={viewport}
              width={canvasWidth}
              height={canvasHeight}
              onBackgroundPointerDown={(e) => {
                if (
                  e.pointerType === "mouse" &&
                  e.button === 0 &&
                  window.innerWidth > 980
                )
                  panel("tables");
                drag(e);
              }}
              onPinchStart={() => cancelDrag.current?.()}
              onFit={() => fit()}
              beforeZoom={
                <>
                  {!viewer && (
                    <button
                      className="btn"
                      aria-label="Add table"
                      title="Add table"
                      disabled={tables.length >= 150}
                      onClick={addTable}
                    >
                      <Plus />
                      <span>Table</span>
                    </button>
                  )}
                  <div className="dockExtras">
                    <i className="separator" />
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
                        <button
                          className="icon"
                          title="Auto arrange"
                          onClick={arrange}
                        >
                          <Network />
                        </button>
                      </>
                    )}
                    <div className="segment">
                      {["Sample", "Types", "Rules"].map((m) => (
                        <button
                          key={m}
                          aria-pressed={mode === m}
                          onClick={() => setMode(m)}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                    <button
                      className="icon"
                      title="Randomize seed"
                      onClick={() =>
                        dispatch(
                          patch({
                            seed: Math.floor(Math.random() * 2147483647),
                          }),
                        )
                      }
                    >
                      <Dices />
                    </button>
                    <i className="separator" />
                  </div>
                </>
              }
              afterZoom={
                <>
                  {!viewer && (
                    <button
                      className="btn aiBtn"
                      aria-label="Generate with AI"
                      title="Generate with AI"
                      onClick={() => {
                        if (logged) {
                          panel("tables");
                          open("ai");
                        } else loginAI();
                      }}
                      disabled={busy || saving}
                    >
                      <Sparkles />
                      <span>Ask AI</span>
                    </button>
                  )}
                </>
              }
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
                  className={
                    "entity " +
                    (overview
                      ? ""
                      : tab === t
                        ? "selected"
                        : adjacentTables.has(tab.id)
                          ? ""
                          : "distant")
                  }
                  key={tab.id}
                  style={
                    {
                      left: cardX(tab),
                      top: cardY(tab),
                      "--accent": colors[i % 5],
                    } as React.CSSProperties
                  }
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <div
                    className="handle"
                    data-draggable={viewer ? undefined : ""}
                    onPointerDown={(e) => drag(e, tab)}
                    onClick={() => {
                      select(tab.id);
                      panel("table");
                    }}
                  >
                    <Badge index={i} />
                    <b>{tab.name}</b>
                    <small>
                      {mode === "Sample" && samples.data
                        ? "#" +
                          (
                            (samples.linked?.[tab.name]?.index ?? 0) + 1
                          ).toLocaleString() +
                          " of "
                        : ""}
                      {tab.count.toLocaleString()}
                    </small>
                  </div>
                  {tab.columns.map((col) => (
                    <button
                      className={
                        !overview && !detail && col === c
                          ? "picked"
                          : endpoints.has(col)
                            ? "related"
                            : ""
                      }
                      key={col.id}
                      onClick={() => pick(tab, col)}
                    >
                      {primary(tab, col) ? (
                        <KeyRound color="var(--muted)" />
                      ) : col.ref ? (
                        <Link2 color={tableColors.get(col.ref)} />
                      ) : (
                        <span className="dot" />
                      )}
                      <span>{col.name}</span>
                      <code
                        title={cell(sampleValue(tab, col))}
                        style={{
                          color: col.ref ? tableColors.get(col.ref) : undefined,
                        }}
                      >
                        {mode === "Sample"
                          ? sampleText(sampleValue(tab, col))
                          : mode === "Types"
                            ? sqlType(col)
                            : [
                                primary(tab, col)
                                  ? "PK"
                                  : col.unique
                                    ? "unique"
                                    : "",
                                col.ref
                                  ? tableMap.get(col.ref)?.name
                                  : col.kind,
                                col.nulls ? col.nulls + "% null" : "",
                              ]
                                .filter(Boolean)
                                .join(" · ")}
                      </code>
                    </button>
                  ))}
                  <button
                    className="addfield"
                    title="Add column"
                    disabled={viewer || tab.columns.length >= 128}
                    onClick={() => addColumn(tab)}
                  >
                    <Plus />
                    <span className="sr-only">Add column</span>
                  </button>
                </div>
              ))}
            </SchemaViewport>
          </div>

          <aside
            className={
              "inspector " +
              (overview ? "showOverview " : detail ? "showTable open " : "") +
              (drawer === "settings"
                ? "open"
                : drawer === "closed"
                  ? "closed"
                  : "")
            }
          >
            <div className="inspectTop">
              <button
                className="icon"
                title={detail ? "Browse all tables" : "Table settings"}
                onClick={() => panel(detail ? "tables" : "table")}
              >
                <ChevronLeft />
              </button>
              {detail && <Badge index={tables.indexOf(t)} />}
              <div className="names">
                <input
                  aria-label="Table name"
                  disabled={viewer}
                  value={t.name}
                  onChange={(e) => update({ name: e.target.value })}
                />
                <input
                  aria-label="Column name"
                  disabled={viewer}
                  value={c.name}
                  onChange={(e) => edit({ name: e.target.value })}
                />
              </div>
              {more}
              <button
                className="icon"
                title="Close settings"
                onClick={() =>
                  panel(window.innerWidth > 980 ? "tables" : "closed")
                }
              >
                <X />
              </button>
            </div>
            <div className="inspectorBody" key={drawer + t.id + ":" + c.id}>
              {detail && (
                <section className="columnList">
                  <h3>
                    Columns <small>{t.columns.length}</small>
                  </h3>
                  {t.columns.map((col) => (
                    <button key={col.id} onClick={() => pick(t, col)}>
                      {primary(t, col) ? (
                        <KeyRound />
                      ) : col.ref ? (
                        <Link2 />
                      ) : (
                        <span className="dot" />
                      )}
                      <code>{col.name}</code>
                      <small>{col.kind}</small>
                      <ChevronRight />
                    </button>
                  ))}
                  <button
                    disabled={viewer || t.columns.length >= 128}
                    onClick={() => addColumn(t)}
                  >
                    <Plus />
                    Add column
                  </button>
                </section>
              )}

              <fieldset disabled={viewer}>
                <div className="pair">
                  Type
                  <code>
                    {c.kind === "Enum" ? "enum" : sqlType(c).toLowerCase()}
                  </code>
                </div>
                <label>
                  Filled with
                  <select
                    aria-label="Generator"
                    value={c.kind}
                    disabled={fixed}
                    onChange={(e) => edit({ kind: e.target.value }, true)}
                  >
                    {Object.keys(types.data ?? { [c.kind]: "" }).map((k) => (
                      <option key={k} value={k}>
                        {k === "Enum" ? "Pick from a list" : k}
                      </option>
                    ))}
                  </select>
                </label>
                {types.error && <p className="danger">{types.error.message}</p>}
                {c.target ? (
                  <small>
                    References {tableMap.get(c.ref!)?.name}.
                    {
                      tableMap
                        .get(c.ref!)
                        ?.columns.find((x) => x.id === c.target)?.name
                    }
                  </small>
                ) : primary(t, c) ? (
                  <small>Primary key</small>
                ) : null}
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
                {c.kind === "Reference" && !c.target && (
                  <label>
                    Minimum per parent
                    <input
                      type="number"
                      min={0}
                      max={10000}
                      value={c.minPerParent ?? ""}
                      placeholder="0"
                      onChange={(e) =>
                        edit({ minPerParent: +e.target.value || undefined })
                      }
                    />
                  </label>
                )}
                {(c.after || c.sumOf) && (
                  <label className="row">
                    <input
                      type="checkbox"
                      checked={!c.ruleDisabled}
                      onChange={(e) =>
                        edit({ ruleDisabled: !e.target.checked })
                      }
                    />
                    {c.after
                      ? "On or after customer signup"
                      : "Sum item quantities × product prices"}
                  </label>
                )}
                {!c.target &&
                  (!c.sumOf || c.ruleDisabled) &&
                  ["Integer", "Decimal"].includes(c.kind) && (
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
                {c.kind === "Enum" ? (
                  <ListValues column={c} edit={edit} />
                ) : c.kind === "Constant" ? (
                  <label className="values">
                    Value
                    <textarea
                      rows={3}
                      value={c.values ?? ""}
                      onChange={(e) => edit({ values: e.target.value })}
                    />
                  </label>
                ) : (
                  <ExtraFields c={c} t={t} edit={edit} />
                )}
                {!fixed &&
                  c.kind !== "Computed" &&
                  ((!c.after && !c.sumOf) || c.ruleDisabled) && (
                    <>
                      <label className="nullRate">
                        Left empty
                        <div>
                          <input
                            aria-label="Left empty (%)"
                            type="number"
                            min={0}
                            max={100}
                            value={c.nulls ?? 0}
                            onChange={(e) => edit({ nulls: +e.target.value })}
                          />
                          %
                        </div>
                      </label>
                      <label className="row">
                        <input
                          type="checkbox"
                          checked={!!c.unique}
                          disabled={!!c.weights}
                          onChange={(e) => edit({ unique: e.target.checked })}
                        />
                        No repeats
                      </label>
                    </>
                  )}
              </fieldset>
              <section className="firstValues">
                <h3>First values</h3>
                {samples.error ? (
                  <p>{samples.error}</p>
                ) : (
                  <div>
                    {samples.data?.[t.name]?.slice(0, 6).map((r, i) => (
                      <code key={i} title={cell(r[c.name])}>
                        {cell(r[c.name])}
                      </code>
                    )) ?? <small>Preparing samples…</small>}
                  </div>
                )}
              </section>
              <section className="tableConfig">
                <div className="row">
                  <h3>Table settings</h3>
                  <div className="spacer" />{" "}
                  <button
                    className="icon danger"
                    title="Delete table"
                    disabled={viewer || tables.length === 1}
                    onClick={remove}
                  >
                    <Trash2 />
                  </button>
                  <button
                    title="Delete column"
                    className="icon danger"
                    disabled={
                      fixed ||
                      t.columns.length === 1 ||
                      t.prisma?.unique.some((k) => k.includes(c.id))
                    }
                    onClick={() => {
                      update({
                        columns: t.columns.filter((x) => x.id !== c.id),
                      });
                      focus("pk");
                    }}
                  >
                    <Trash2 />
                  </button>
                </div>{" "}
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
              </section>
            </div>
          </aside>
        </div>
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
          close={() => {
            show(undefined);
            requestAnimationFrame(() => returnFocus.current?.focus());
          }}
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
  const modal = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = modal.current!;
    dialog.showModal();
    dialog.querySelector("button")?.focus();
    return () => dialog.close();
  }, []);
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
    <dialog
      className="dialog preview"
      ref={modal}
      aria-labelledby="dataset-title"
      aria-modal="true"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onKeyDown={(e) => {
        if (e.key !== "Tab") return;
        const buttons = e.currentTarget.querySelectorAll<HTMLElement>(
          "button:enabled,select:enabled,[tabindex='0']",
        );
        const first = buttons[0],
          last = buttons[buttons.length - 1];
        if (e.shiftKey ? e.target === first : e.target === last) {
          e.preventDefault();
          (e.shiftKey ? last : first).focus();
        }
      }}
    >
      <button className="icon close" title="Close preview" onClick={close}>
        <X />
      </button>
      <h2 id="dataset-title">
        {result.preview ? "Data preview" : "Dataset generated"}
      </h2>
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
    </dialog>
  );
}

function ListValues({
  column,
  edit,
}: {
  column: Column;
  edit: (changes: Partial<Column>) => void;
}) {
  const formatted = column.weights
    ? Array.from(
        new Set(
          (column.values ?? "")
            .split(",")
            .map((v) => v.trim())
            .filter(Boolean),
        ),
      )
        .map((v, i) => v + " " + column.weights![i])
        .join(", ")
    : (column.values ?? "");
  const [draft, setDraft] = useState(formatted);
  const previous = useRef(formatted);
  useEffect(() => {
    if (formatted !== previous.current) setDraft(formatted);
    previous.current = formatted;
  }, [formatted]);
  function changeList(value: string) {
    setDraft(value);
    const items = value.split(",").map((v) => v.trim());
    const matches = items.map((v) => /^(.+?)\s+(\d+(?:\.\d+)?)%?$/.exec(v));
    const weights = matches.every(Boolean)
      ? matches.map((m) => Number(m![2]))
      : undefined;
    const values = weights ? matches.map((m) => m![1]).join(", ") : value;
    previous.current = weights
      ? matches.map((m, i) => m![1] + " " + weights[i]).join(", ")
      : value;
    edit({ values, weights, ...(weights ? { unique: false } : {}) });
  }
  return (
    <>
      <label className="values">
        Values
        <textarea
          rows={3}
          aria-label="Values"
          placeholder="pending, paid, shipped"
          value={draft}
          onChange={(e) => changeList(e.target.value)}
        />
      </label>
      <div className="weights">
        {draft.split(",").map((_, i) => (
          <i
            key={i}
            style={{
              flex: column.weights?.[i] ?? 1,
              opacity: Math.max(0.35, 1 - i * 0.15),
            }}
          />
        ))}
      </div>
      <small className="weightHint">
        {column.weights &&
        Math.abs(column.weights.reduce((a, b) => a + b, 0) - 100) > 1e-7
          ? "Weights must add up to 100."
          : "A number after a value sets its share"}
      </small>
    </>
  );
}
