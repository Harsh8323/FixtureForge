import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Search } from "lucide-react";
import { api, colors, Project, Result, pk } from "./model";
import { cell } from "./studio-data";

export function ProjectMap({ project }: { project: Project }) {
  const tabs = project.summary?.slice(0, 6) ?? [];
  const scale = (key: "x" | "y", value: number, size: number) => {
    const positions = tabs.map((t) => t[key]);
    const low = Math.min(...positions),
      high = Math.max(...positions);
    return high === low ? size / 2 : (size * (value - low)) / (high - low);
  };
  const nodes = tabs.map((t, i) => ({
    ...t,
    left: 10 + scale("x", t.x, 50),
    top: 7 + scale("y", t.y, 26),
    color: colors[i % 5],
  }));
  return (
    <svg className="projectMap" viewBox="0 0 70 40" aria-hidden="true">
      {nodes.map((n) =>
        n.refs?.map((ref, i) => {
          const to = nodes.find((o) => o.id === ref);
          return (
            to && (
              <line
                key={n.id + i}
                x1={n.left}
                x2={to.left}
                y1={n.top}
                y2={to.top}
                stroke={to.color}
              />
            )
          );
        }),
      )}
      {nodes.map((n) => (
        <g key={n.id}>
          <rect
            x={n.left - 9}
            y={n.top - 6}
            width={18}
            height={12}
            rx={3}
            fill="var(--bg)"
          />
          <rect
            x={n.left - 9}
            y={n.top - 6}
            width={18}
            height={12}
            rx={3}
            fill={n.color}
            fillOpacity=".23"
            stroke={n.color}
            strokeOpacity=".65"
          />
        </g>
      ))}
    </svg>
  );
}
export function GeneratorList() {
  const [search, set] = useState("");
  const types = useQuery<Record<string, string>>({
    queryKey: ["types"],
    queryFn: () => api("types"),
  });
  const samples = useQuery<Result>({
    queryKey: ["generator-list"],
    enabled: !!types.data,
    queryFn: () => {
      const columns = Object.keys(types.data!)
        .filter(
          (k) =>
            !["Sequence", "Reference", "Computed", "Constant", "Enum"].includes(
              k,
            ),
        )
        .map((kind, i) => ({ kind, name: "value_" + i, id: "c" + i }));
      return api("generate/preview", "POST", {
        seed: 42,
        tables: [
          {
            id: "examples",
            name: "examples",
            x: 0,
            y: 0,
            count: 3,
            columns: [pk, ...columns],
          },
        ],
      });
    },
  });
  let index = 0;
  const examples: Record<string, string> = {
    Sequence: "1, 2, 3",
    Enum: "Pick from a list",
    Constant: "Repeat a fixed value",
    Reference: "Link to a key in another table",
    Computed: "Calculate from two numeric columns",
  };
  return (
    <main className="deskContent">
      <div className="libraryTools">
        <label className="search">
          <Search />
          <input
            placeholder="Search generators"
            value={search}
            onChange={(e) => set(e.target.value)}
          />
        </label>
      </div>
      {types.error?.message || samples.error?.message}
      {Object.entries(types.data ?? {}).map(([k, type]) => {
        const key = "value_" + index;
        if (!examples[k]) index++;
        if (!k.toLowerCase().includes(search.toLowerCase())) return null;
        return (
          <div key={k} className="generatorRow">
            <b>{k}</b>
            <small>{type}</small>
            <code>
              {examples[k] ??
                samples.data?.data.examples
                  .map((r) => cell(r[key]))
                  .join(" · ")}
            </code>
          </div>
        );
      })}
    </main>
  );
}
