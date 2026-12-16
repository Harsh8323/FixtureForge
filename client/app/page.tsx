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
  ArrowRight,
  ArrowUpRight,
  Box,
  Boxes,
  Check,
  ChevronRight,
  Clock3,
  Copy,
  Database,
  FileCode2,
  Folder,
  GitFork,
  History,
  KeyRound,
  Layers,
  LayoutGrid,
  LogOut,
  Moon,
  PenLine,
  Plus,
  RefreshCw,
  Search,
  ShoppingBag,
  Shuffle,
  Sun,
  Table2,
  Trash2,
  Users,
  X,
  Link2,
} from "lucide-react";
import {
  api,
  colors,
  Doc,
  load,
  makeStore,
  newDoc,
  Project,
  roleLabel,
  rows,
  Run,
  templates,
} from "./model";
import { Share, Invitations } from "./collaboration";
import Editor from "./editor";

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
    [dark, theme] = useState(false),
    [busy, wait] = useState(false),
    [selected, pick] = useState<Project>(),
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
    enabled: !!user.data && route === "projects",
  });
  const history = useQuery<Run[]>({
    queryKey: ["history"],
    queryFn: () => api("generations"),
    enabled: !!user.data && route === "history",
  });
  function navigate(page: string) {
    location.hash = page;
    routeTo(page);
    fail("");
    filter("");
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
    theme(localStorage.theme === "dark");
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
      <Layers />
      FixtureForge
    </button>
  );
  const cards = (
    <div className="templateGrid">
      {templates.map((t, i) => {
        const Icon = [ShoppingBag, Users, FileCode2, Boxes][i];
        return (
          <button
            key={t.name}
            className="template"
            onClick={() => open(newDoc(i))}
          >
            <span style={{ color: colors[i] }}>
              <Icon />
            </span>
            <ArrowUpRight className="corner" />
            <b>{t.name}</b>
            <p>{t.info}</p>
            <small>
              {t.tables.length} tables · {rows(t.tables)} rows
            </small>
          </button>
        );
      })}
    </div>
  );
  return (
    <>
      {!editor && (
        <header>
          <nav>
            {brand}
            <div className="links">
              {["projects", "templates", "history"].map((x) => (
                <button
                  key={x}
                  className={route === x ? "active" : ""}
                  onClick={() => navigate(x)}
                >
                  {x}
                </button>
              ))}
            </div>
            <div className="spacer" />
            {themeButton}
            {logged ? (
              <>
                <button
                  className="avatar"
                  title={user.data?.email}
                  onClick={() => navigate("projects")}
                >
                  {user.data?.name[0].toUpperCase()}
                </button>
                <button
                  className="btn signOut"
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
                  <LogOut /> <span>Sign out</span>
                </button>
              </>
            ) : (
              <button className="btn" onClick={() => show("login")}>
                Sign in
              </button>
            )}
            <button className="primary start" onClick={() => open(newDoc(-1))}>
              New project <Plus />
            </button>
          </nav>
        </header>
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
      ) : route === "templates" ? (
        <main className="wrap">
          <h1>Templates</h1>
          <p>Start with a connected schema. Every field is editable.</p>
          {cards}
        </main>
      ) : route === "projects" || route === "history" ? (
        <main className="wrap">
          {user.isPending ? (
            <p>Loading workspace…</p>
          ) : !logged ? (
            <div className="empty">
              <Folder />
              <h2>Keep your work in one place</h2>
              <p>Sign in to save schemas and revisit generated datasets.</p>
              <button className="primary" onClick={() => show("login")}>
                Sign in
              </button>
              <button className="btn" onClick={() => open(newDoc(0))}>
                Try the playground
              </button>
            </div>
          ) : route === "projects" ? (
            <>
              <div className="row">
                <h1>My projects</h1>
                <div className="spacer" />
                <button className="btn" onClick={() => navigate("templates")}>
                  <LayoutGrid />
                  Templates
                </button>
              </div>
              <p>Welcome back, {user.data?.name}.</p>
              <Invitations refresh={invalidate} />
              {dirty.current && (
                <button className="btn" onClick={() => navigate("editor")}>
                  Resume {doc.name}
                </button>
              )}
              <div className="stats">
                {[
                  [Folder, "Projects", list.length],
                  [History, "Generations", projects.data?.runs ?? 0],
                  [Database, "Rows generated", projects.data?.rows ?? 0],
                ].map(([Icon, label, n]: any) => (
                  <div key={label}>
                    <Icon />
                    {label}
                    <b>{n.toLocaleString()}</b>
                  </div>
                ))}
              </div>
              <label className="search">
                <Search />
                <input
                  placeholder="Search projects"
                  value={search}
                  onChange={(e) => filter(e.target.value)}
                />
              </label>
              {projects.error?.message}
              {projects.isPending
                ? "Loading…"
                : list
                    .filter((p) =>
                      p.name.toLowerCase().includes(search.toLowerCase()),
                    )
                    .map((p) => (
                      <div className="entry" key={p.id}>
                        <button
                          className="grow"
                          onClick={() => task(() => loadSaved(p.id))}
                        >
                          <Table2 />
                          <div>
                            <b>{p.name}</b>
                            <small>
                              {roleLabel(p.role)} · {p.description} {p.tables}{" "}
                              tables · {new Date(p.updatedAt).toLocaleString()}
                            </small>
                          </div>
                        </button>
                        {p.role === "owner" && (
                          <>
                            <button
                              className="btn"
                              title="Add Collaborator"
                              onClick={() => share(p)}
                            >
                              <Users /> Add Collaborator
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
                    ))}
              {!list.length && !projects.isPending && (
                <div className="empty">
                  <h2>Start your first project</h2>
                  <button className="primary" onClick={() => open(newDoc(-1))}>
                    Create schema
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <h1>Generation history</h1>
              <p>
                Reopen a snapshot with its original seed. The latest 100 runs
                are shown.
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
                            run.version.project.name.slice(0, 70) + " snapshot",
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
      ) : (
        <main className="landing">
          <section className="hero">
            <div className="copy">
              <div className="kicker">
                <span />
                RELATIONAL DATA GENERATOR
              </div>
              <h1>
                Mock data that
                <br />
                <em>fits together.</em>
              </h1>
              <p>
                Design your schema, connect tables and generate realistic test
                data with valid relationships.
              </p>
              <div className="row">
                <button className="primary" onClick={() => open(newDoc(0))}>
                  Try playground <ArrowRight />
                </button>
                <button className="btn" onClick={() => navigate("templates")}>
                  <LayoutGrid /> Templates
                </button>
              </div>
              <small>
                <Check /> No sign-up required
              </small>
            </div>
            <Demo start={() => open(newDoc(0))} />
          </section>
          <div className="band">
            <span>
              <GitFork />
              Valid foreign keys
            </span>
            <span>
              <Shuffle />
              Reproducible seeds
            </span>
            <span>
              <FileCode2 />
              SQL, JSON & CSV
            </span>
          </div>
          <section className="section">
            <div className="kicker">QUICK START</div>
            <h2>Start with a template</h2>
            {cards}
          </section>
          <section className="section">
            <h2>From schema to seed data</h2>
            <div className="steps">
              <div>
                <b>01 / Design</b>
                <p>
                  Drag tables into place, choose generators and link foreign
                  keys.
                </p>
              </div>
              <div>
                <b>02 / Generate</b>
                <p>
                  Set row counts and a seed. Preview the first 20 rows of every
                  table.
                </p>
              </div>
              <div>
                <b>03 / Export</b>
                <p>
                  Download a PostgreSQL script, a JSON dataset or a CSV for one
                  table.
                </p>
              </div>
            </div>
            <details>
              <summary>What can I generate?</summary>Names, emails, cities,
              products, SKUs, dates, decimals, UUIDs, enums and more. Use the
              editor to set ranges, uniqueness and null rates.
            </details>
            <details>
              <summary>How much data can I generate?</summary>Up to 150 tables,
              128 columns per table, 10,000 total rows and 80,000 cells per run.
              Downloads are limited to 4 MB.
            </details>
            <details>
              <summary>Where is my data stored?</summary>Guest projects stay in
              this tab. Saving a project stores its schema and generation
              history. Generated records are recreated from the seed.
            </details>
          </section>
          <footer>
            {brand}
            <span>FixtureForge · Relational test data</span>
          </footer>
        </main>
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
function Demo({ start }: { start: () => void }) {
  const [i, set] = useState(0);
  const id = ["1042", "2016", "3081"][i];
  return (
    <div className="demo dots">
      <div className="demoTop">
        <span />
        <span />
        <span />
        <code>commerce.schema</code>
        <Box />
      </div>
      <div className="diagram">
        <svg viewBox="0 0 500 300" preserveAspectRatio="none">
          <path
            d="M206 85H242Q252 85 252 95V159Q252 169 262 169H298"
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
          />
          <circle cx="206" cy="85" r="5" />
          <circle cx="298" cy="169" r="5" />
        </svg>
        {[
          [
            ["id", id],
            ["name", ["Mia Chen", "Dev Shah", "Ava Roy"][i]],
            ["city", ["London", "Mumbai", "Paris"][i]],
          ],
          [
            ["id", String(6381 + i)],
            ["customer_id", id],
            ["total", ["$249.00", "$86.50", "$124.00"][i]],
            ["status", "paid"],
          ],
        ].map((fields, j) => (
          <div className={"mini m" + j} key={j}>
            <b>
              <Table2 />
              {j ? "orders" : "customers"}
            </b>
            {fields.map(([k, v], n) => (
              <div className={n === j ? "lit" : ""} key={k}>
                {n === 0 ? <KeyRound /> : n === j ? <Link2 /> : null}
                {k}
                <strong>{v}</strong>
              </div>
            ))}
          </div>
        ))}
      </div>
      <div className="demoFoot">
        <button onClick={() => set((i + 1) % 3)}>
          <RefreshCw /> Shuffle sample
        </button>
        <button onClick={start}>
          Open editor <ChevronRight />
        </button>
      </div>
    </div>
  );
}
