import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { LOCKS, manager, pyInstalled, venvOf } from "./deps";
import { inspect } from "./engine";
import { placeholder } from "./env";
import { dirOf, isSide } from "./project";
import { bold, dim, green, red, wrap, yellow } from "./output";
import { installed, nameOf } from "./runtimes";
import { appPorts, composeServices, docker, targets } from "./services";
import { openPort, run, which, WSL } from "./sys";

/** What a computer looks like to this project. No values of settings, no names of people, no full paths. */
export interface Snapshot {
  tool: "wontrun-snapshot";
  version: 1;
  project: string;
  machine: Record<string, string>;
  versions: Record<string, string>;
  tools: Record<string, string>;
  git: Record<string, string>;
  settings: Record<string, "set" | "empty" | "example value" | "missing">;
  services: Record<string, string>;
  packages: Record<string, string>;
  files: Record<string, string>;
  problems: { id: string; title: string }[];
}
const sum = (t: string) => createHash("sha256").update(t.replace(/\r\n/g, "\n")).digest("hex").slice(0, 12);
export async function take(root: string): Promise<Snapshot> {
  const r = await inspect(root),
    p = r.project,
    versions: Snapshot["versions"] = {},
    tools: Snapshot["tools"] = {},
    settings: Snapshot["settings"] = {},
    services: Snapshot["services"] = {},
    packages: Snapshot["packages"] = {},
    files: Snapshot["files"] = {},
    git: Snapshot["git"] = {};
  for (const t of new Set([...r.needs.map((n) => n.tool), ...(p.named("package.json").length ? ["npm", manager(p, "").pm] : [])]))
    versions[nameOf(t)] = installed(t)?.version ?? "not installed";
  if (process.versions.node && versions["Node.js"] === undefined) versions["Node.js"] = process.versions.node;
  const d = composeServices(p, r.env).length || which("docker") ? docker() : null;
  tools.Docker = !d?.installed ? "not installed" : d.running ? "running" : "not running";
  for (const t of ["git", "make", "gcc", "python3"])
    tools[t] = which(t) ? (run(t, ["--version"]).out.match(/\d+\.\d+(?:\.\d+)?/)?.[0] ?? "installed") : "not installed";
  if (p.git) {
    const g = (...a: string[]) => run("git", a, { cwd: p.root }).out;
    git.branch = g("rev-parse", "--abbrev-ref", "HEAD");
    git.commit = g("rev-parse", "--short=10", "HEAD");
    git["changed files"] = String(g("status", "--porcelain", "--untracked-files=no").split("\n").filter(Boolean).length);
    git["core.autocrlf"] = g("config", "--get", "core.autocrlf") || "not set";
  }
  const names = new Set([
    ...r.env.uses.filter((u) => !u.test).map((u) => u.name),
    ...r.env.dirs.flatMap((x) => [...(r.env.example(x)?.vars.keys() ?? [])]),
    ...["", ...r.env.dirs].flatMap((x) => r.env.files(x).flatMap((f) => [...f.vars.keys()])),
  ]);
  for (const n of [...names].sort()) {
    const v = [...new Set(["", ...r.env.dirs])].map((x) => r.env.value(n, x)).find((x) => x !== undefined);
    settings[n] = v === undefined ? "missing" : v === "" ? "empty" : placeholder(v) ? "example value" : "set";
  }
  for (const t of targets(r.env))
    services[`${t.env} (${t.kind})`] =
      `${/^(localhost|127\.|\[?::1)/.test(t.host) ? "localhost" : composeServices(p, r.env).some((s) => s.name === t.host) ? t.host : "another host"}:${t.port}${/^(localhost|127\.)/.test(t.host) ? ((await openPort(t.port)) ? ", answers" : ", no answer") : ""}`;
  for (const x of appPorts(p, r.env)) services[`port ${x.port}`] = (await openPort(x.port)) ? "in use" : "free";
  for (const f of p
    .named("package.json")
    .filter((f) => !isSide(f))
    .slice(0, 30)) {
    const j = p.json<any>(f);
    for (const n of Object.keys({ ...j?.dependencies, ...j?.devDependencies })) {
      let v = "";
      for (let x = p.abs(dirOf(f) || "."); ; x = path.dirname(x)) {
        try {
          v = JSON.parse(fs.readFileSync(path.join(x, "node_modules", n, "package.json"), "utf8")).version;
          break;
        } catch {
          /* up */
        }
        if (x === p.root || path.dirname(x) === x) break;
      }
      packages[n] = v || "not installed";
    }
  }
  const v = venvOf(p, "");
  if (v) for (const [k, x] of pyInstalled(v)) packages[`${k} (Python)`] = x;
  for (const f of [
    ...p.named(
      ...Object.keys(LOCKS),
      "poetry.lock",
      "uv.lock",
      "Cargo.lock",
      "go.sum",
      "Gemfile.lock",
      "composer.lock",
      "requirements.txt",
      ".nvmrc",
      "Dockerfile",
      "docker-compose.yml",
      "compose.yaml",
      ".npmrc",
    ),
  ]
    .filter((f) => !isSide(f))
    .slice(0, 60)) {
    const t = p.text(f);
    if (t !== null) files[f] = sum(t);
  }
  let insensitive = false;
  try {
    const f = p.files.find((x) => /[a-z]/i.test(path.basename(x)));
    if (f) {
      const b = path.basename(f),
        o = b === b.toUpperCase() ? b.toLowerCase() : b.toUpperCase();
      insensitive = fs.existsSync(path.join(p.root, dirOf(f), o)) && !p.files.includes(dirOf(f) ? `${dirOf(f)}/${o}` : o);
    }
  } catch {
    /* unknown */
  }
  const locale = Intl.DateTimeFormat().resolvedOptions();
  return {
    tool: "wontrun-snapshot",
    version: 1,
    project: p.json<any>("package.json")?.name ?? path.basename(p.root),
    machine: {
      system: `${({ win32: "Windows", darwin: "macOS", linux: WSL ? "Linux (WSL)" : "Linux" } as Record<string, string>)[process.platform] ?? process.platform} ${os.release()}`,
      processor: process.arch,
      "capital letters in file names": insensitive ? "ignored" : "matter",
      "memory (GB)": String(Math.round(os.totalmem() / 1e9)),
      language: locale.locale,
      "time zone": locale.timeZone,
      NODE_ENV: process.env.NODE_ENV || "not set",
      NODE_OPTIONS: process.env.NODE_OPTIONS ? "set" : "not set",
      proxy: process.env.HTTPS_PROXY || process.env.https_proxy ? "set" : "not set",
      "active Python environment": process.env.VIRTUAL_ENV || process.env.CONDA_PREFIX ? "yes" : "no",
    },
    versions,
    tools,
    git,
    settings,
    services,
    packages,
    files,
    problems: r.findings.filter((f) => f.level === "problem" && f.scope === "machine").map((f) => ({ id: f.id, title: f.title })),
  };
}
export interface Difference {
  what: string;
  a: string;
  b: string;
  weight: number;
  why?: string;
}
const major = (v: string) => v.split(".")[0],
  two = (v: string) => v.split(".").slice(0, 2).join(".");
/** Differences between two computers, the most likely cause first. */
export function differences(a: Snapshot, b: Snapshot): Difference[] {
  const out: Difference[] = [],
    each = (
      k: "machine" | "versions" | "tools" | "git" | "settings" | "services" | "packages" | "files",
      f: (n: string, x: string, y: string) => { weight: number; why?: string } | null,
      none = "not there",
    ) => {
      for (const n of new Set([...Object.keys(a[k]), ...Object.keys(b[k])])) {
        const x = a[k][n] ?? none,
          y = b[k][n] ?? none;
        if (x !== y) {
          const w = f(n, x, y);
          if (w) out.push({ what: n, a: x, b: y, ...w });
        }
      }
    };
  const pre = (v: string) => /^0\./.test(v);
  each(
    "settings",
    (_n, x, y) => {
      const s = [x, y];
      return s.includes("set")
        ? { weight: s.includes("missing") ? 95 : 90, why: "Only one computer has a real value for this setting." }
        : { weight: 20 };
    },
    "missing",
  );
  each(
    "versions",
    (_n, x, y) =>
      x === "not installed" || y === "not installed" || major(x) !== major(y)
        ? { weight: 92, why: "Another main version can change how everything behaves." }
        : two(x) !== two(y)
          ? { weight: 55 }
          : { weight: 25 },
    "not installed",
  );
  each("services", (_n, x, y) =>
    /answer/.test(x + y) && /no answer/.test(x) !== /no answer/.test(y)
      ? { weight: 94, why: "On one computer nothing answers there." }
      : { weight: 45 },
  );
  each(
    "packages",
    (_n, x, y) =>
      x === "not installed" || y === "not installed"
        ? { weight: 88, why: "Missing on one computer." }
        : major(x) !== major(y) || (pre(x) && two(x) !== two(y))
          ? { weight: 80, why: "Another main version." }
          : two(x) !== two(y)
            ? { weight: 48 }
            : { weight: 35 },
    "not installed",
  );
  each("files", (n, x, y) =>
    n in LOCKS || /\.lock$|lock\.(json|yaml)$|go\.sum$/.test(n)
      ? { weight: 85, why: "Different lockfiles install different packages." }
      : x === "not there" || y === "not there"
        ? { weight: 60 }
        : { weight: 58, why: "The file has different content." },
  );
  each("git", (n, x, y) =>
    n === "commit"
      ? { weight: 90, why: "You aren't running the same code." }
      : n === "changed files"
        ? Number(x) || Number(y)
          ? { weight: 60, why: "Someone has changes that aren't committed." }
          : null
        : n === "core.autocrlf"
          ? {
              weight: x === "true" || y === "true" ? 40 : 8,
              why: "Git changes line endings on one computer. That can break shell scripts.",
            }
          : { weight: 50 },
  );
  each("tools", (n, x, y) =>
    n === "Docker" ? { weight: 70 } : x === "not installed" || y === "not installed" ? { weight: 50 } : { weight: 8 },
  );
  each("machine", (n, x, y) =>
    n === "system"
      ? x.split(" ")[0] !== y.split(" ")[0] || /WSL/.test(x) !== /WSL/.test(y)
        ? { weight: 65, why: "Paths, line endings and shell commands differ between systems." }
        : { weight: 5 }
      : n === "processor"
        ? { weight: 62, why: "Native packages and Docker images differ between processors." }
        : n === "capital letters in file names"
          ? { weight: 64, why: "An import with wrong capital letters works on one computer and fails on the other." }
          : n === "NODE_ENV"
            ? { weight: 78, why: "npm leaves out development packages when this is production." }
            : /NODE_OPTIONS|proxy|Python/.test(n)
              ? { weight: 42 }
              : n === "time zone"
                ? { weight: 22, why: "Matters for tests with dates." }
                : { weight: 6 },
  );
  return out.sort((x, y) => y.weight - x.weight || x.what.localeCompare(y.what));
}
export function showDifferences(a: Snapshot, b: Snapshot, na: string, nb: string, all = false, md = false): string {
  const d = differences(a, b),
    top = all ? d : d.filter((x) => x.weight >= 40),
    row = (x: Difference) =>
      `  ${x.weight >= 75 ? red("●") : x.weight >= 40 ? yellow("●") : dim("·")} ${bold(x.what)}\n      ${na}: ${x.a}\n      ${nb}: ${x.b}${x.why ? "\n" + dim(wrap(x.why, 6)) : ""}`;
  if (md)
    return `## ${na} and ${nb}\n\n| | ${na} | ${nb} | Why it matters |\n|---|---|---|---|\n${top.map((x) => `| ${x.what} | ${x.a} | ${x.b} | ${x.why ?? ""} |`).join("\n")}\n`;
  if (!d.length)
    return green("\nThe two computers look the same to this project. The cause is probably in the data, the account or the network.\n");
  const g = (t: string, l: Difference[]) => (l.length ? [bold(t), "", ...l.map(row), ""] : []);
  return (
    [
      "",
      ...g(
        "Most likely causes",
        top.filter((x) => x.weight >= 75),
      ),
      ...g(
        "Worth a look",
        top.filter((x) => x.weight >= 40 && x.weight < 75),
      ),
      ...(all
        ? g(
            "Small differences",
            top.filter((x) => x.weight < 40),
          )
        : []),
      ...(
        [
          [na, a, b],
          [nb, b, a],
        ] as [string, Snapshot, Snapshot][]
      ).flatMap(([n, s, other]) => {
        const only = s.problems.filter((x) => !other.problems.some((y) => y.id === x.id));
        return only.length ? [bold(`Problems only on ${n}`), "", ...only.map((x) => `  ${red("-")} ${x.title}`), ""] : [];
      }),
      ...(!all && d.length > top.length ? [dim(`${d.length - top.length} small differences not shown (--all)`)] : []),
    ].join("\n") + "\n"
  );
}
export function load(file: string): Snapshot {
  let s: Snapshot;
  try {
    s = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch (e) {
    throw new Error(`${file} can't be read: ${(e as Error).message}`);
  }
  if (s?.tool !== "wontrun-snapshot") throw new Error(`${file} isn't a wontrun snapshot. Create one with: wontrun snapshot`);
  const o = (v: unknown) =>
    v && typeof v === "object"
      ? Object.fromEntries(
          Object.entries(v).map(([k, x]) => [
            String(k).replace(/[\u0000-\u001f\u007f-\u009f]/g, ""),
            String(x)
              .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
              .slice(0, 300),
          ]),
        )
      : {};
  return {
    ...s,
    machine: o(s.machine),
    versions: o(s.versions),
    tools: o(s.tools),
    git: o(s.git),
    settings: o(s.settings) as Snapshot["settings"],
    services: o(s.services),
    packages: o(s.packages),
    files: o(s.files),
    problems: Array.isArray(s.problems)
      ? s.problems.map((x) => ({
          id: String(x?.id),
          title: String(x?.title)
            .replace(/[\u0000-\u001f\u007f-\u009f]/g, "")
            .slice(0, 300),
        }))
      : [],
  };
}
