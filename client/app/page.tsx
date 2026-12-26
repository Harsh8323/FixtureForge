"use client";
import { useState, useEffect, useRef } from "react";
import { Provider, useDispatch, useSelector } from "react-redux";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Hammer,
  Shapes,
  Sparkles,
  ArrowRight,
  ArrowUpRight,
  Boxes,
  Copy,
  Database,
  FileCode2,
  Folder,
  History,
  LayoutGrid,
  LogOut,
  Moon,
  PenLine,
  Plus,
  Search,
  ShoppingBag,
  Sun,
  Table2,
  Trash2,
  Users,
  X,
} from "lucide-react";
import {
  api,
  Doc,
  load,
  makeStore,
  newDoc,
  Project,
  roleLabel,
  rows,
  Run,
  Table,
  templates,
  storefront,
} from "./model";
import { Share, Invitations } from "./collaboration";
import { Landing, Mark } from "./landing";
import { ImportDialog } from "./extensions";
import { AiDialog } from "./collaboration";
import { GeneratorList, ProjectMap } from "./library";
import Editor from "./editor";

// Preserve the starter schema’s two-column layout, but give every label
// the same space regardless of how many fields the full table contains.
function TemplatePreview({ tables }: { tables: Table[] }) {
  const left = Math.min(...tables.map((table) => table.x));
  const three = new Set(tables.map((t) => t.x)).size === 3;
  const nodes = tables.map((table) => {
    const column = tables.filter((other) => other.x === table.x);
    const row = column.filter((other) => other.y < table.y).length;
    return {
      table,
      x: three
        ? table.x === left
          ? 59
          : table.x === tables[1].x
            ? 184
            : 309
        : table.x === left
          ? 64
          : 196,
      y: column.length === 1 ? 54 : 26 + row * 56,
    };
  });
  return (
    <span className="templatePreview" aria-hidden="true">
      <svg viewBox={three ? "0 0 368 108" : "0 0 260 108"} fill="none">
        {nodes.map(({ table, x, y }) =>
          table.columns.map((column) => {
            if (!column.ref) return null;
            const target = nodes.find((node) => node.table.id === column.ref);
            if (!target) return null;
            const offset = Math.sign(target.x - x) * 53;
            return (
              <path
                key={column.id}
                d={
                  offset
                    ? `M${x + offset} ${y} C130 ${y} 130 ${target.y} ${target.x - offset} ${target.y}`
                    : `M${x} ${y} V${target.y}`
                }
                stroke="currentColor"
              />
            );
          }),
        )}
        {nodes.map(({ table, x, y }) => (
          <g key={table.id} transform={`translate(${x} ${y})`}>
            <rect x="-54" y="-14" width="108" height="28" rx="6" />
            <text textAnchor="middle" y="4">
              {table.name}
            </text>
          </g>
        ))}
      </svg>
    </span>
  );
}

export default function Page() {
  const [store] = useState(makeStore),
    [client] = useState(
      () =>
        new QueryClient({
          defaultOptions: {
            queries: { retry: false, refetchOnWindowFocus: false },
          },
        }),
    );
  return (
    <Provider store={store}>
      <QueryClientProvider client={client}>
        <App />
      </QueryClientProvider>
    </Provider>
  );
}
function App() {
  const dispatch = useDispatch(),
    cache = useQueryClient(),
    doc = useSelector((d: Doc) => d);
  const [route, routeTo] = useState("home"),
    [modal, setModal] = useState(""),
    [error, fail] = useState(""),
    [dark, theme] = useState(true),
    [busy, wait] = useState(false),
    [selected, pick] = useState<Project>(),
    [projectName, nameProject] = useState(""),
    [idea, describe] = useState(""),
    [method, choose] = useState("Describe it"),
    [starter, startWith] = useState(0),
    [creation, create] = useState(""),
    [sort, sortBy] = useState("edited"),
    [scope, setScope] = useState("All"),
    [search, filter] = useState(""),
    [session, reset] = useState(0);
  const dirty = useRef(false);
  const [pending, challenge] = useState<{
    challenge: string;
    email: string;
    local: boolean;
  }>();
  const [visible, reveal] = useState(false);
  const [aiAfter, launchAI] = useState(false);
  const [notice, notify] = useState("");
  const [sharing, share] = useState<Project>();
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => notify(""), 4000);
    return () => clearTimeout(timer);
  }, [notice]);
  const user = useQuery<{ name: string; email: string } | null>({
    queryKey: ["me"],
    queryFn: () => api("auth/me"),
  });
  const projects = useQuery<{
    projects: Project[];
    runs: number;
    rows: number;
  }>({
    queryKey: ["projects"],
    queryFn: () => api("projects"),
    enabled: !!user.data && route !== "editor" && route !== "home",
  });
  const history = useQuery<Run[]>({
    queryKey: ["history"],
    queryFn: () => api("generations"),
    enabled: !!user.data && ["projects", "history"].includes(route),
  });
  function navigate(page: string) {
    location.hash = page;
    routeTo(page);
    fail("");
    filter("");
    setScope("All");
    window.scrollTo(0, 0);
  }
  useEffect(() => {
    const sync = () => {
      routeTo(location.hash.slice(1) || "home");
      fail("");
    };
    const before = (e: BeforeUnloadEvent) => {
      if (dirty.current) {
        e.preventDefault();
        e.returnValue = true;
      }
    };
    // Restore the saved project on refresh. A blank playground would turn
    // the next save into a new project owned by the current account.
    const projectId =
      location.hash === "#editor" && window.history.state?.fixtureProjectId;
    let active = true;
    if (projectId) {
      void loadSaved(
        projectId,
        () => active && location.hash === "#editor",
      ).catch((error) => {
        if (!active || location.hash !== "#editor") return;
        location.replace("#projects");
        notify(error.message);
      });
    } else sync();
    theme(localStorage.theme !== "light");
    window.addEventListener("hashchange", sync);
    window.addEventListener("beforeunload", before);
    return () => {
      active = false;
      window.removeEventListener("hashchange", sync);
      window.removeEventListener("beforeunload", before);
    };
  }, []);
  useEffect(() => {
    if (route === "editor" && location.hash === "#editor") {
      window.history.replaceState(
        { ...window.history.state, fixtureProjectId: doc.id },
        "",
      );
    }
  }, [route, doc.id]);
  useEffect(() => {
    document.documentElement.classList.toggle("dark", dark);
  }, [dark]);
  function show(m: string) {
    fail("");
    setModal(m);
    reveal(false);
    if (!m) launchAI(false);
  }
  async function task(fn: () => Promise<void>) {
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
  function open(d: Doc) {
    if (
      dirty.current &&
      !confirm("Discard unsaved changes to the current schema?")
    )
      return;
    dirty.current = false;
    dispatch(load(d));
    reset((n) => n + 1);
    show("");
    navigate("editor");
  }
  async function loadSaved(id: string, stillActive = () => true) {
    const p = await api("projects/" + id);
    if (!stillActive()) return;
    open({
      id,
      name: p.name,
      revision: p.revision,
      role: p.role,
      tables: p.versions[0].config,
      seed: 42,
    });
  }
  const editor = route === "editor",
    logged = !!user.data;
  const auth = modal === "login" || modal === "register";
  const list = projects.data?.projects ?? [];
  const filtered = list.filter(
    (p) =>
      [p.name, p.description, ...(p.summary ?? []).map((t) => t.name)]
        .join(" ")
        .toLowerCase()
        .includes(search.toLowerCase()) &&
      (scope === "All" ||
        (scope === "Owned" ? p.role === "owner" : p.role !== "owner")),
  );
  if (sort === "name") filtered.sort((a, b) => a.name.localeCompare(b.name));
  if (sort === "tables") filtered.sort((a, b) => b.tables - a.tables);
  const dashboard = [
    "projects",
    "templates",
    "generators",
    "team",
    "history",
  ].includes(route);
  const CreationDialog = creation === "sql" ? ImportDialog : AiDialog;
  function invalidate() {
    cache.invalidateQueries({ queryKey: ["projects"] });
    cache.invalidateQueries({ queryKey: ["history"] });
  }
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const value = Object.fromEntries(new FormData(e.currentTarget));
    await task(async () => {
      if (auth || modal === "verify") {
        const me = await api(
          "auth/" + modal,
          "POST",
          modal === "verify"
            ? { ...value, challenge: pending?.challenge }
            : value,
        );
        if (me.challenge) {
          challenge(me);
          show("verify");
          return;
        }
        challenge(undefined);
        cache.setQueryData(["me"], me);
        setModal("");
        notify("Signed in as " + me.email);
        if (editor && aiAfter) {
          return;
        }
        launchAI(false);
        if (editor && !doc.id) show("save");
        else if (!editor) navigate("projects");
      } else if (modal === "save" || modal === "copy") {
        if (doc.id && modal !== "copy")
          throw new Error("Reopen the project to save your changes.");
        if (modal === "copy" && String(value.name).trim() === doc.name)
          throw new Error("Choose a different name for your personal copy.");
        const p = await api("projects", "POST", {
          ...value,
          tables: doc.tables,
        });
        dirty.current = false;
        dispatch(
          load({
            ...doc,
            id: p.id,
            name: p.name,
            revision: p.revision,
            role: p.role,
          }),
        );
        reset((n) => n + 1);
        show("");
        invalidate();
      } else if (modal === "rename" || modal === "delete") {
        await api(
          "projects/" + selected!.id,
          modal === "rename" ? "PATCH" : "DELETE",
          value,
        );
        invalidate();
        show("");
      }
    });
  }
  const themeButton = (
    <button
      className="icon"
      title="Toggle theme"
      onClick={() => {
        localStorage.theme = dark ? "light" : "dark";
        theme(!dark);
      }}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  );
  const brand = (
    <button className="brand" onClick={() => navigate("home")}>
      <Mark />
      FixtureForge
    </button>
  );
  const cards = (
    <div className="templateGrid">
      {(route === "templates"
        ? [
            ...templates,
            {
              ...storefront,
              info: "Customers, orders, products, items and reviews",
            },
          ]
        : templates
      ).map((t, i) => {
        const Icon = [ShoppingBag, Users, FileCode2, Boxes, ShoppingBag][i];
        return (
          <button
            key={t.name}
            className="template"
            onClick={() =>
              open(i === templates.length ? storefront : newDoc(i))
            }
          >
            <TemplatePreview tables={t.tables} />
            <b>
              <Icon aria-hidden="true" />
              {t.name}
            </b>
            <span className="templateInfo">{t.info}</span>
            <small>
              {t.tables.length} tables · {rows(t.tables)} rows
              <span>
                Use template <ArrowUpRight aria-hidden="true" />
              </span>
            </small>
          </button>
        );
      })}
    </div>
  );
  return (
    <>
      {dashboard && (
        <div className="studio desk">
          <div className="rail">
            <button className="deskBrand" onClick={() => navigate("home")}>
              <Hammer />
              FixtureForge
            </button>
            <nav className="links">
              {["projects", "templates", "generators", "team", "history"].map(
                (name, i) => {
                  const Icon = [Folder, LayoutGrid, Shapes, Users, History][i];
                  return (
                    <button
                      key={name}
                      aria-current={route === name ? "page" : undefined}
                      onClick={() => navigate(name)}
                    >
                      <Icon />
                      {name}
                    </button>
                  );
                },
              )}
            </nav>
            {!!list.length && (
              <div className="recent">
                <small>Recent</small>
                {list.slice(0, 5).map((p) => (
                  <button
                    key={p.id}
                    onClick={() => task(() => loadSaved(p.id))}
                  >
                    <span>{p.name}</span>
                  </button>
                ))}
              </div>
            )}
            <div className="accountBar">
              {" "}
              {themeButton}
              {logged ? (
                <>
                  <button
                    className="account"
                    title={user.data?.email}
                    onClick={() => navigate("projects")}
                  >
                    <i>{user.data?.name[0].toUpperCase()}</i>
                    <span>
                      {user.data?.name}
                      <small>{user.data?.email}</small>
                    </span>
                  </button>
                  <button
                    className="icon signOut"
                    aria-label="Sign out"
                    title="Sign out"
                    disabled={busy}
                    onClick={() =>
                      task(async () => {
                        if (
                          dirty.current &&
                          !confirm("Sign out and discard unsaved changes?")
                        )
                          return;
                        await api("auth/logout", "POST", {});
                        notify("Signed out");
                        launchAI(false);
                        share(undefined);
                        cache.clear();
                        cache.setQueryData(["me"], null);
                        dispatch(load(newDoc(0)));
                        dirty.current = false;
                        navigate("home");
                      })
                    }
                  >
                    <LogOut />
                  </button>
                </>
              ) : (
                <button className="btn" onClick={() => show("login")}>
                  Sign in
                </button>
              )}
            </div>
          </div>
          <div className="deskMain">
            <div className="deskHead">
              <h1>
                {route === "projects"
                  ? "My projects"
                  : route === "history"
                    ? "Generation history"
                    : route[0].toUpperCase() + route.slice(1)}
              </h1>
              <div className="spacer" />
              <button
                className="btn"
                onClick={() => {
                  nameProject("");
                  create("sql");
                }}
              >
                <FileCode2 />
                Import schema
              </button>
              <button
                className="primary"
                onClick={() => {
                  nameProject("");
                  describe("");
                  choose(logged ? "Describe it" : "Start empty");
                  create("new");
                }}
              >
                <Plus />
                New project
              </button>
            </div>
            {creation === "new" ? (
              <div className="shade">
                <section role="dialog" className="dialog createChoices">
                  <button
                    className="icon close"
                    title="Close"
                    onClick={() => create("")}
                  >
                    <X />
                  </button>
                  <h2>New project</h2>
                  <label>
                    Name
                    <input
                      autoFocus
                      value={projectName}
                      maxLength={80}
                      placeholder="Corner shop"
                      onChange={(e) => nameProject(e.target.value)}
                    />
                  </label>
                  <div className="creationList">
                    {[
                      "Describe it",
                      "Import a schema",
                      "Use a template",
                      "Start empty",
                    ].map((option, i) => {
                      const Icon = [Sparkles, FileCode2, LayoutGrid, Plus][i];
                      return (
                        <div key={option}>
                          <button
                            aria-pressed={method === option}
                            onClick={() => choose(option)}
                          >
                            <Icon />
                            <span>
                              {option}
                              <small>
                                {
                                  [
                                    "Say what your app does and get a first set of tables",
                                    "Paste SQL or Prisma, or open a file",
                                    "Common apps with sensible data",
                                    "Draw the tables yourself",
                                  ][i]
                                }
                              </small>
                            </span>
                            <i />
                          </button>
                          {method === option && i === 0 && (
                            <textarea
                              placeholder="An online shop with customers and orders"
                              rows={3}
                              value={idea}
                              onChange={(e) => describe(e.target.value)}
                            />
                          )}
                          {method === option && i === 2 && (
                            <select
                              aria-label="Template"
                              value={starter}
                              onChange={(e) => startWith(+e.target.value)}
                            >
                              {[...templates, storefront].map((t, n) => (
                                <option key={t.name} value={n}>
                                  {t.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      );
                    })}
                  </div>
                  <div className="row actions">
                    <button className="btn" onClick={() => create("")}>
                      Cancel
                    </button>
                    <button
                      className="primary"
                      onClick={() => {
                        if (method === "Describe it") {
                          if (logged) create("ai");
                          else {
                            create("");
                            show("login");
                          }
                          return;
                        }
                        if (method === "Import a schema") {
                          create("sql");
                          return;
                        }
                        const d =
                          method === "Start empty"
                            ? newDoc(-1)
                            : starter === templates.length
                              ? storefront
                              : newDoc(starter);
                        create("");
                        open({ ...d, name: projectName.trim() || d.name });
                      }}
                    >
                      {method === "Describe it" && !logged
                        ? "Sign in"
                        : "Create project"}
                    </button>
                  </div>
                </section>
              </div>
            ) : (
              creation && (
                <CreationDialog
                  initialPrompt={idea}
                  close={() => create("")}
                  apply={(tables) => {
                    create("");
                    open({
                      ...newDoc(-1),
                      name: projectName.trim() || "Untitled project",
                      tables,
                    });
                  }}
                />
              )
            )}
            {route === "generators" ? (
              <GeneratorList />
            ) : route === "team" && logged ? (
              <main className="deskContent">
                <p>
                  Invite collaborators, manage access, and join shared projects.
                </p>
                <Invitations refresh={invalidate} />
                {list.map((p) => (
                  <div className="entry" key={p.id}>
                    <Folder />
                    <div className="grow">
                      {p.name}
                      <small>{roleLabel(p.role)}</small>
                    </div>
                    {p.role === "owner" ? (
                      <button className="btn" onClick={() => share(p)}>
                        <Users />
                        Manage access
                      </button>
                    ) : (
                      <button
                        className="btn"
                        onClick={() => task(() => loadSaved(p.id))}
                      >
                        Open project
                      </button>
                    )}
                  </div>
                ))}
                {!list.length && <p>Save a project to start collaborating.</p>}
              </main>
            ) : route === "templates" ? (
              <main className="deskContent">{cards}</main>
            ) : (
              <main className="deskContent">
                {user.isPending ? (
                  <p>Loading workspace…</p>
                ) : !logged ? (
                  <div className="empty">
                    <Folder />
                    <h2>Keep your work in one place</h2>
                    <p>
                      Sign in to save schemas and revisit generated datasets.
                    </p>
                    <button className="primary" onClick={() => show("login")}>
                      Sign in
                    </button>
                    <button className="btn" onClick={() => open(newDoc(0))}>
                      Try the playground
                    </button>
                  </div>
                ) : route === "projects" ? (
                  <>
                    <Invitations refresh={invalidate} />
                    {dirty.current && (
                      <button
                        className="btn"
                        onClick={() => navigate("editor")}
                      >
                        Resume {doc.name}
                      </button>
                    )}
                    <div className="libraryTools">
                      <div className="segment">
                        {["All", "Owned", "Shared"].map((s) => (
                          <button
                            key={s}
                            aria-label={s}
                            aria-pressed={scope === s}
                            onClick={() => setScope(s)}
                          >
                            {s === "Owned"
                              ? "Yours"
                              : s === "Shared"
                                ? "Shared with you"
                                : s}
                          </button>
                        ))}
                      </div>
                      <label className="search">
                        <Search />
                        <input
                          placeholder="Search projects or tables"
                          value={search}
                          onChange={(e) => filter(e.target.value)}
                        />
                      </label>
                      <select
                        aria-label="Sort projects"
                        value={sort}
                        onChange={(e) => sortBy(e.target.value)}
                      >
                        <option value="edited">Last edited</option>
                        <option value="name">Name</option>
                        <option value="tables">Most tables</option>
                      </select>
                    </div>
                    {projects.error?.message}
                    {filtered.length > 0 && (
                      <div className="projectCols">
                        <span>Project</span>
                        <span>Tables</span>
                        <span>Rows</span>
                        <span>Seed</span>
                        <span>People</span>
                        <span>Last generated</span>
                        <span>Edited</span>
                        <span />
                      </div>
                    )}
                    {!filtered.length && list.length > 0 && (
                      <div className="empty">
                        <Search />
                        <h2>No matching projects</h2>
                        <button
                          className="btn"
                          onClick={() => {
                            filter("");
                            setScope("All");
                          }}
                        >
                          Clear filters
                        </button>
                      </div>
                    )}
                    {projects.isPending
                      ? "Loading…"
                      : filtered.map((p) => (
                          <div className="entry projectRow" key={p.id}>
                            <button
                              className="grow"
                              onClick={() => task(() => loadSaved(p.id))}
                            >
                              <ProjectMap project={p} />
                              <div>
                                <b>{p.name}</b>
                                <small>
                                  {p.summary
                                    ?.map((t) => t.name)
                                    .slice(0, 3)
                                    .join(", ") ||
                                    p.description ||
                                    p.tables + " tables"}
                                  {p.summary && p.tables > 3
                                    ? " +" + (p.tables - 3)
                                    : ""}
                                </small>
                              </div>
                              <span className="roleTag">
                                {roleLabel(p.role)}
                              </span>
                            </button>
                            <span>{p.tables}</span>
                            <span>
                              {p.summary
                                ?.reduce((n, t) => n + t.count, 0)
                                .toLocaleString() ?? "—"}
                            </span>
                            <span>
                              {history.data?.find(
                                (r) => r.version.project.id === p.id,
                              )?.seed ?? "—"}
                            </span>
                            <span className="people">
                              {p.people?.length === 1
                                ? "Only you"
                                : (p.people
                                    ?.slice(0, 4)
                                    .map((person, i) => (
                                      <i key={i}>{person}</i>
                                    )) ?? "—")}
                              {(p.people?.length ?? 0) > 4 &&
                                "+" + (p.people!.length - 4)}
                            </span>
                            <span>
                              {history.data?.some(
                                (r) => r.version.project.id === p.id,
                              )
                                ? new Date(
                                    history.data.find(
                                      (r) => r.version.project.id === p.id,
                                    )!.createdAt,
                                  ).toLocaleDateString(undefined, {
                                    month: "short",
                                    day: "numeric",
                                  })
                                : "Not yet"}
                            </span>
                            <span
                              title={new Date(p.updatedAt).toLocaleString()}
                            >
                              {new Date(p.updatedAt).toLocaleDateString(
                                undefined,
                                { month: "short", day: "numeric" },
                              )}
                            </span>
                            <details className="projectOps">
                              <summary aria-label="Project actions">
                                •••
                              </summary>
                              <div
                                onClick={(e) =>
                                  e.currentTarget
                                    .closest("details")
                                    ?.removeAttribute("open")
                                }
                              >
                                {p.role === "owner" && (
                                  <>
                                    <button
                                      className="icon"
                                      title="Add Collaborator"
                                      onClick={() => share(p)}
                                    >
                                      <Users />
                                    </button>
                                    <button
                                      className="icon"
                                      title="Rename"
                                      onClick={() => {
                                        pick(p);
                                        show("rename");
                                      }}
                                    >
                                      <PenLine />
                                    </button>
                                    <button
                                      className="icon"
                                      title="Duplicate"
                                      onClick={() =>
                                        task(async () => {
                                          await api(
                                            "projects/" + p.id + "/duplicate",
                                            "POST",
                                            {},
                                          );
                                          invalidate();
                                        })
                                      }
                                    >
                                      <Copy />
                                    </button>
                                    <button
                                      className="icon danger"
                                      title="Delete"
                                      onClick={() => {
                                        pick(p);
                                        show("delete");
                                      }}
                                    >
                                      <Trash2 />
                                    </button>
                                  </>
                                )}
                              </div>
                            </details>
                          </div>
                        ))}
                    {!list.length && !projects.isPending && (
                      <div className="empty">
                        <div className="emptyMark">
                          <Database />
                        </div>
                        <h2>Start your first project</h2>
                        <p>
                          Build from scratch, import a schema or ask Gemini to
                          draft one.
                        </p>
                        <button
                          className="primary"
                          onClick={() => open(newDoc(-1))}
                        >
                          Create schema
                        </button>
                      </div>
                    )}
                  </>
                ) : (
                  <>
                    <p>
                      Reopen a snapshot with its original seed. The latest 100
                      runs are shown.
                    </p>
                    {history.error?.message}
                    {history.data?.length === 0 && (
                      <div className="empty">
                        Generate data in a saved project to see it here.
                      </div>
                    )}
                    {history.data?.map((run) => (
                      <div className="entry" key={run.id}>
                        <History />
                        <div className="grow">
                          <b>
                            {run.version.project.name} · v{run.version.revision}
                          </b>
                          <small>
                            {new Date(run.createdAt).toLocaleString()} · Seed{" "}
                            {run.seed} · {run.rows} rows · {run.duration} ms
                          </small>
                        </div>
                        <button
                          className="btn"
                          onClick={() =>
                            task(async () =>
                              open({
                                ...(await api("generations/" + run.id)),
                                revision: 0,
                                name:
                                  run.version.project.name.slice(0, 70) +
                                  " snapshot",
                              }),
                            )
                          }
                        >
                          Open copy <ArrowRight />
                        </button>
                      </div>
                    ))}
                  </>
                )}
              </main>
            )}
            {route === "projects" && logged && (
              <div className="deskTotals">
                <span>
                  <b>{list.length}</b> projects
                </span>
                <span>
                  <b>{list.reduce((sum, p) => sum + p.tables, 0)}</b> tables
                </span>
                <span>
                  <b>{projects.data?.rows.toLocaleString() ?? 0}</b> rows
                  generated
                </span>
              </div>
            )}
          </div>
        </div>
      )}
      {!modal && notice && (
        <div role="status" className="notice">
          {notice}
        </div>
      )}
      {sharing && (
        <Share
          id={sharing.id}
          name={sharing.name}
          close={() => share(undefined)}
        />
      )}
      {!modal && error && (
        <button role="alert" className="toast" onClick={() => fail("")}>
          {error}
          <X />
        </button>
      )}
      {editor ? (
        <Editor
          key={session}
          logged={logged}
          loginAI={() => {
            launchAI(true);
            show("login");
          }}
          openAI={logged && aiAfter}
          consumed={() => launchAI(false)}
          reload={() => task(() => loadSaved(doc.id!))}
          home={() => navigate(logged ? "projects" : "home")}
          save={() => show(!logged ? "login" : doc.id ? "copy" : "save")}
          theme={themeButton}
          dirty={dirty}
          invalidate={invalidate}
        />
      ) : (
        !dashboard && (
          <Landing
            brand={brand}
            cards={cards}
            logged={logged}
            login={() => show("login")}
            go={navigate}
            start={(i, seed = 42) => open({ ...newDoc(i), seed })}
          />
        )
      )}
      {modal && (
        <div
          className="shade"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) show("");
          }}
        >
          <form className="dialog" key={modal} role="dialog" onSubmit={submit}>
            <button
              type="button"
              className="icon close"
              title="Close"
              onClick={() => show("")}
            >
              <X />
            </button>
            {(auth || modal === "verify") && (
              <div className="authMark">
                <Mark /> FixtureForge
              </div>
            )}
            <h2>
              {
                {
                  login: "Sign in",
                  register: "Create account",
                  verify: "Verify email",
                  rename: "Edit project",
                  delete: "Delete project?",
                  save: "Save project",
                  copy: "Create personal copy",
                }[modal]
              }
            </h2>
            {modal === "verify" && pending ? (
              <>
                <p>
                  Enter the six-digit code for <b>{pending.email}</b>. It
                  expires in 10 minutes.
                </p>
                {pending.local && (
                  <div className="mailbox">
                    <b>Local test mailbox</b>
                    <p>
                      No email was sent. Open this file on the server to get the
                      code.
                    </p>
                    <code>server/.mailbox/{pending.challenge}.txt</code>
                  </div>
                )}
                <label>
                  Verification code
                  <input
                    name="code"
                    autoFocus
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    required
                    maxLength={6}
                    pattern="[0-9]{6}"
                  />
                </label>
                <button
                  type="button"
                  className="link"
                  disabled={busy}
                  onClick={() =>
                    task(async () => {
                      challenge(
                        await api("auth/resend", "POST", {
                          challenge: pending.challenge,
                        }),
                      );
                      notify("New code issued");
                    })
                  }
                >
                  Resend code
                </button>
              </>
            ) : modal === "delete" ? (
              <p>
                Delete {selected?.name} and all its saved versions and history?
                This is permanent.
              </p>
            ) : (
              <>
                {modal === "copy" && (
                  <p>
                    You’ll own this separate project. The original project and
                    its collaborators won’t change.
                  </p>
                )}
                {modal !== "login" && (
                  <label>
                    {auth ? "Your name" : "Project name"}
                    <input
                      autoFocus
                      name="name"
                      required
                      maxLength={auth ? 60 : 80}
                      defaultValue={
                        auth
                          ? ""
                          : modal === "rename"
                            ? selected?.name
                            : modal === "copy"
                              ? doc.name.slice(0, 73) + " (copy)"
                              : doc.name
                      }
                    />
                  </label>
                )}
                {auth ? (
                  <>
                    <label>
                      Email
                      <input
                        name="email"
                        type="email"
                        autoFocus={modal === "login"}
                        autoComplete="email"
                        maxLength={254}
                        required
                        pattern="[^@ ]+@[^@ ]+[.][^@ ]+"
                        title="Enter a complete email address, including the domain."
                      />
                    </label>
                    <label>
                      Password
                      <input
                        type={visible ? "text" : "password"}
                        autoComplete={
                          modal === "login"
                            ? "current-password"
                            : "new-password"
                        }
                        name="password"
                        minLength={8}
                        required
                        placeholder="At least 8 characters"
                      />
                    </label>
                    <button
                      type="button"
                      className="link"
                      onClick={() => reveal(!visible)}
                    >
                      {visible ? "Hide password" : "Show password"}
                    </button>
                    {modal === "register" && (
                      <small>
                        Verify your email with a one-time code to activate your
                        account.
                      </small>
                    )}
                  </>
                ) : (
                  <label>
                    Description
                    <input
                      name="description"
                      maxLength={300}
                      defaultValue={
                        modal === "rename" ? selected?.description : ""
                      }
                    />
                  </label>
                )}
              </>
            )}
            {error && (
              <p role="alert" className="danger">
                {error}
              </p>
            )}
            <button className="primary" disabled={busy}>
              {busy
                ? "Working…"
                : {
                    login: "Sign in",
                    register: "Create account",
                    verify: "Verify email",
                    rename: "Save changes",
                    save: "Save project",
                    copy: "Create personal copy",
                    delete: "Delete permanently",
                  }[modal]}
            </button>
            {auth && (
              <button
                type="button"
                className="link"
                onClick={() => show(modal === "login" ? "register" : "login")}
              >
                {modal === "login"
                  ? "Create an account"
                  : "Already registered? Sign in"}
              </button>
            )}
          </form>
        </div>
      )}
    </>
  );
}
