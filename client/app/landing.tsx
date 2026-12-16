import { useEffect, useRef, useState, type ReactNode } from "react";
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  ArrowUpRight,
  Braces,
  Database,
  Download,
  GitFork,
  Menu,
  Plus,
  Shuffle,
  Table2,
  X,
} from "lucide-react";
import { api, templates, rows } from "./model";

export function Mark() {
  return (
    <svg viewBox="0 0 40 40" aria-hidden="true" fill="currentColor">
      {Array.from({ length: 12 }, (_, i) => (
        <path
          key={i}
          transform={`rotate(${30 * i} 20 20)`}
          d="M18 1h5l-1 12h-4z"
        />
      ))}
    </svg>
  );
}
function Launch() {
  return (
    <div className="ff-flight" aria-hidden="true">
      <div className="ff-plume" />
      <div className="ff-core" />
      <svg viewBox="0 0 20 100" className="ff-ship">
        <defs>
          <linearGradient id="metal">
            <stop stopColor="#0e0c0c" />
            <stop offset=".52" stopColor="#201e1b" />
            <stop offset=".78" stopColor="#564b3d" />
            <stop offset="1" stopColor="#ffc18d" />
          </linearGradient>
        </defs>
        <path d="M6 76 2 87v7l6-2h4l6 2v-7l-4-11Z" fill="#191310" />
        <path d="M6 91V23Q6 13 10 0q4 13 4 23v68Z" fill="url(#metal)" />
        <path d="M6 72h8v2H6zM6 83h8v3H6z" fill="#ebc5a5" opacity=".75" />
        <path d="M7 91h6l1 5H6Z" fill="#311713" />
        <path d="M6 96h8l-4 4Z" fill="#fffbe0" />
      </svg>
    </div>
  );
}

type Sample = Record<string, Record<string, unknown>[]>;
function Preview({
  start,
  active,
}: {
  active: boolean;
  start: (seed: number) => void;
}) {
  const tables = templates[0].tables;
  const [index, pick] = useState(0),
    [sample, set] = useState<Sample>(),
    [seed, change] = useState(42),
    [failed, fail] = useState(false);
  useEffect(() => {
    if (!active) return;
    let current = true;
    fail(false);
    set(undefined);
    api("generate/preview", "POST", { tables, seed })
      .then((r) => {
        if (current) set(r.data);
      })
      .catch(() => {
        if (current) fail(true);
      });
    return () => {
      current = false;
    };
  }, [active, seed, tables]);
  const sampleRows = sample?.[tables[index].name]?.slice(0, 5) || [];
  const keys = Object.keys(sampleRows[0] || {}).slice(0, 4);
  return (
    <div className="ff-window">
      <div className="ff-bar">
        <Mark /> FixtureForge <span>/</span> E-commerce{" "}
        <button onClick={() => start(seed)}>
          Open editor <ArrowUpRight />
        </button>
      </div>
      <div className="ff-pane">
        <div className="ff-title">
          <strong>Data preview</strong>
          <button
            onClick={() => change(seed + 1)}
            title="Generate a new sample"
          >
            <Shuffle />
            Seed {seed}
          </button>
        </div>
        <div className="ff-metrics">
          {tables.map((t, i) => (
            <button
              key={t.name}
              aria-pressed={index === i}
              onClick={() => pick(i)}
            >
              <span>
                <Table2 />
                {t.name}
              </span>
              <strong>{t.count}</strong>
            </button>
          ))}
        </div>
        <div className="ff-datagrid">
          {sampleRows.length ? (
            <table>
              <thead>
                <tr>
                  {keys.map((k) => (
                    <th key={k}>{k}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {sampleRows.map((r, i) => (
                  <tr key={i}>
                    {keys.map((k) => (
                      <td key={k}>{String(r[k])}</td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          ) : failed ? (
            <button onClick={() => change(seed + 1)}>Retry preview</button>
          ) : (
            <span>Generating sample…</span>
          )}
        </div>
        <div className="ff-caption">
          <Database />
          {rows(tables)} rows across {tables.length} tables
        </div>
      </div>
    </div>
  );
}
const steps = [
  {
    icon: GitFork,
    title: "Build your schema",
    text: "Connect tables visually, import SQL or Prisma, or describe your app to Gemini.",
  },
  {
    icon: Shuffle,
    title: "Generate linked rows",
    text: "Set row counts and a seed. Preview realistic records with matching foreign keys.",
  },
  {
    icon: Download,
    title: "Export your fixtures",
    text: "Download a PostgreSQL script, a JSON dataset or a CSV for an individual table.",
  },
];
type Props = {
  brand: ReactNode;
  cards: ReactNode;
  logged: boolean;
  go: (route: string) => void;
  login: () => void;
  start: (i: number, seed?: number) => void;
};
export function Landing({ brand, cards, logged, go, login, start }: Props) {
  const stage = useRef<HTMLDivElement>(null);
  const meter = useRef<HTMLElement>(null);
  const [menu, toggle] = useState(false);
  const [showSample, prepareSample] = useState(false);
  const [compact, setCompact] = useState(false);
  const [second, reveal] = useState(false);
  useEffect(() => {
    const el = stage.current!;
    let frame = 0;
    let distance = 0;
    let previous = -1;
    let prepared = false;
    let previewActive = false;
    let native = false;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");

    const update = () => {
      frame = 0;
      // The track starts at the top of the page. Past the sticky scene
      // (or in the short, unpinned layout), leave normal scrolling alone.
      const p = distance
        ? Math.min(1, Math.max(0, window.scrollY / distance))
        : 0;
      if (!prepared && (!distance || p > 0.08)) {
        prepared = true;
        prepareSample(true);
      }
      if (p === previous) return;
      previous = p;
      const showingPreview = p > 0.55;
      if (showingPreview !== previewActive) {
        previewActive = showingPreview;
        reveal(showingPreview);
      }
      // The CSS view timeline owns all visual updates in supporting browsers.
      // JS only needs to switch interactivity and fetch the preview once.
      if (native || !distance) return;
      const ramp = (a: number, b: number) =>
        Math.min(1, Math.max(0, (p - a) / (b - a)));
      el.style.setProperty("--fly", String(ramp(0, 0.53)));
      el.style.setProperty("--fade", String(ramp(0.05, 0.48)));
      el.style.setProperty("--rise", String(ramp(0.25, 0.92)));
      meter.current!.style.setProperty("--progress", String(p));
    };
    const schedule = () => {
      if (native) update();
      else if (!frame) frame = requestAnimationFrame(update);
    };
    const measure = () => {
      const short = window.matchMedia("(max-height: 559px)").matches;
      cancelAnimationFrame(frame);
      frame = 0;
      previous = -1;
      native =
        getComputedStyle(el).getPropertyValue("--ff-native").trim() === "1";
      setCompact(short);
      distance = short
        ? 0
        : Math.max(1, el.offsetHeight - el.firstElementChild!.clientHeight);
      schedule();
    };
    measure();
    window.addEventListener("scroll", schedule, { passive: true });
    window.addEventListener("resize", measure);
    motion.addEventListener("change", measure);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", measure);
      motion.removeEventListener("change", measure);
    };
  }, []);
  const jump = (id: string) => {
    toggle(false);
    const target = document.getElementById(id)!;
    const behavior = matchMedia("(prefers-reduced-motion: reduce)").matches
      ? "instant"
      : "smooth";
    if (id === "product" && compact) {
      stage.current?.querySelector(".ff-reveal")?.scrollIntoView({ behavior });
      return;
    }
    if (id === "product")
      window.scrollTo({
        top:
          stage.current!.offsetHeight -
          stage.current!.firstElementChild!.clientHeight,
        behavior,
      });
    else target.scrollIntoView({ behavior });
  };
  const navigation = (
    <>
      <button onClick={() => jump("product")}>Product</button>
      <button onClick={() => go("templates")}>Templates</button>
      <button onClick={() => jump("workflow")}>How it works</button>
      <button onClick={() => jump("questions")}>FAQ</button>
    </>
  );
  return (
    <main className="ff-home">
      <div ref={stage} className="ff-track" id="product">
        <div className="ff-scene">
          <div className="ff-sky" />
          <div className="ff-world" />
          <Launch />
          <div className="ff-glow" />
          <nav className="ff-nav" aria-label="Main">
            {brand}
            <div className="ff-navlinks">{navigation}</div>
            <div className="ff-account">
              <button onClick={() => (logged ? go("projects") : login())}>
                {logged ? "Dashboard" : "Sign in"}
              </button>
              <button className="ff-white" onClick={() => start(-1)}>
                New project <ArrowUpRight />
              </button>
            </div>
            <button
              className="ff-menu"
              aria-label="Navigation"
              aria-expanded={menu}
              onClick={() => toggle(!menu)}
            >
              {menu ? <X /> : <Menu />}
            </button>
            {menu && <div className="ff-pop">{navigation}</div>}
          </nav>
          <div className="ff-message" inert={!compact && second}>
            <div className="ff-badge">
              <Braces /> Relational data generator
            </div>
            <h1>
              Realistic test data
              <br />
              for every schema.
            </h1>
            <p>
              Design tables, connect relationships and generate
              <br className="ff-break" /> ready-to-use SQL, JSON or CSV.
            </p>
            <button className="ff-white ff-cta" onClick={() => start(0)}>
              Try playground <ArrowRight />
            </button>
          </div>
          <section className="ff-reveal" inert={!compact && !second}>
            <div className="ff-badge">
              <i /> Live playground
            </div>
            <h2>
              One schema.
              <br />A whole dataset.
            </h2>
            <Preview active={showSample} start={(seed) => start(0, seed)} />
          </section>
          <div className="ff-hud">
            <div>
              01{" "}
              <span>
                <i ref={meter} />
              </span>{" "}
              02
            </div>
            <button onClick={() => jump(second ? "workflow" : "product")}>
              {second ? "How it works" : "Scroll to explore"}
              <ArrowDown />
            </button>
          </div>
        </div>
      </div>
      <div className="ff-content">
        <section id="workflow">
          <div className="ff-label">How it works</div>
          <h2>From schema to seed data.</h2>
          <div className="ff-steps">
            {steps.map(({ title, icon: Icon, text }, i) => (
              <article key={title}>
                <div>
                  <Icon />0{i + 1}
                </div>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </section>
        <section>
          <div className="ff-label">Template library</div>
          <h2>Start with a template.</h2>
          {cards}
        </section>
        <section id="questions">
          <div>
            <div className="ff-label">FAQ</div>
            <h2>Common questions.</h2>
          </div>
          <div>
            {[
              [
                "Can I use my existing schema?",
                "Yes. Open the editor and choose Import SQL / Prisma to paste a schema or upload a file. Review the tables and relationships before applying it.",
              ],
              [
                "What can I generate?",
                "Names, emails, products, prices, dates, UUIDs, enums and more. You can set ranges, uniqueness and null rates for individual columns.",
              ],
              [
                "How much data can I generate?",
                "Each run supports up to 150 tables, 128 columns per table, 10,000 rows and 80,000 cells in total. Downloads are limited to 4 MB.",
              ],
              [
                "Where is my data stored?",
                "Guest projects stay in this tab. Schemas go to the server for processing. When you save a project, FixtureForge stores its schema and generation history so you can reproduce the data from a seed.",
              ],
              [
                "Can I collaborate with my team?",
                "Save a project, then choose Add Collaborator. Invite verified accounts as editors or viewers.",
              ],
            ].map(([q, a]) => (
              <details key={q}>
                <summary>
                  {q}
                  <Plus />
                </summary>
                <p>{a}</p>
              </details>
            ))}
          </div>
        </section>
      </div>
      <footer className="ff-footer">
        <h2>Ready to build?</h2>
        <button className="ff-white ff-cta" onClick={() => start(-1)}>
          Create a schema <ArrowRight />
        </button>
        <div>
          {brand}
          <div className="ff-footlinks">{navigation}</div>
          <button onClick={() => window.scrollTo({ top: 0 })}>
            Back to top <ArrowUp />
          </button>
        </div>
      </footer>
    </main>
  );
}
