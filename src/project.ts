import fs from "node:fs";
import path from "node:path";
import { parse as toml } from "smol-toml";
import { parse as yaml } from "yaml";
import { exists, json, read, run, which } from "./sys";

const SKIP = new Set([
  "node_modules",
  ".git",
  "dist",
  "build",
  "out",
  ".next",
  ".nuxt",
  ".output",
  "target",
  "vendor",
  ".venv",
  "venv",
  "env",
  "__pycache__",
  ".tox",
  ".mypy_cache",
  ".pytest_cache",
  "coverage",
  ".turbo",
  ".cache",
  "bin",
  "obj",
  ".gradle",
  ".idea",
  ".vscode",
  "Pods",
  ".dart_tool",
  "bower_components",
  ".terraform",
  ".svelte-kit",
  ".parcel-cache",
]);
export interface Config {
  ignore?: string[];
  optionalEnv?: string[];
  requireEnv?: string[];
  exclude?: string[];
  tools?: Record<string, string | { version?: string; install?: string }>;
  ports?: number[];
  services?: { name: string; port: number; start?: string }[];
  files?: string[];
}

/** Everything known about a folder, read once. Nothing here runs project code. */
export class Project {
  files: string[];
  config: Config;
  git: boolean;
  private texts = new Map<string, string | null>();
  constructor(public root: string) {
    this.root = path.resolve(root);
    this.git =
      exists(path.join(this.root, ".git")) || (!!which("git") && run("git", ["rev-parse", "--is-inside-work-tree"], { cwd: this.root }).ok);
    let names: string[] | null = null;
    if (this.git && which("git")) {
      const r = run("git", ["-c", "core.quotepath=off", "-c", "core.fsmonitor=false", "ls-files", "-z", "-co", "--exclude-standard"], {
        cwd: this.root,
        timeout: 20000,
      });
      if (r.ok) names = r.out.split("\0").filter(Boolean);
    }
    this.config = (json<Config>(path.join(this.root, ".wontrun.json")) ??
      json<{ wontrun?: Config }>(path.join(this.root, "package.json"))?.wontrun ??
      {}) as Config;
    const out = (this.config.exclude ?? []).map((e) => e.replace(/\/$/, ""));
    this.files = (names ?? this.walk())
      .filter(
        (f) =>
          !f
            .split("/")
            .slice(0, -1)
            .some((s) => SKIP.has(s)) && !out.some((e) => f === e || f.startsWith(e + "/")),
      )
      .slice(0, 60000);
  }
  private walk(): string[] {
    const out: string[] = [],
      go = (d: string, depth: number) => {
        if (depth > 12 || out.length > 60000) return;
        let l: fs.Dirent[];
        try {
          l = fs.readdirSync(path.join(this.root, d), { withFileTypes: true });
        } catch {
          return;
        }
        for (const e of l) {
          const p = d ? `${d}/${e.name}` : e.name;
          if (e.isDirectory()) {
            if (!SKIP.has(e.name)) go(p, depth + 1);
          } else if (e.isFile()) out.push(p);
        }
      };
    go("", 0);
    return out;
  }
  abs = (f: string) => path.join(this.root, f);
  has = (f: string) => exists(this.abs(f));
  text(f: string): string | null {
    if (!this.texts.has(f)) this.texts.set(f, read(this.abs(f)));
    return this.texts.get(f)!;
  }
  json<T = any>(f: string): T | null {
    const t = this.text(f);
    if (t === null) return null;
    try {
      return JSON.parse(t);
    } catch {
      try {
        return JSON.parse(
          t.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => (m[0] === '"' ? m : "")).replace(/,(\s*[}\]])/g, "$1"),
        );
      } catch {
        return null;
      }
    }
  }
  toml<T = any>(f: string): T | null {
    const t = this.text(f);
    if (t === null) return null;
    try {
      return toml(t) as T;
    } catch {
      return null;
    }
  }
  yaml<T = any>(f: string): T | null {
    const t = this.text(f);
    if (t === null) return null;
    try {
      return yaml(t, { merge: true, logLevel: "silent" }) as T;
    } catch {
      return null;
    }
  }
  /** Files with this name, nearest to the top first. */
  named(...names: string[]): string[] {
    const s = new Set(names);
    return this.files
      .filter((f) => s.has(f.slice(f.lastIndexOf("/") + 1)))
      .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
  }
  /** Lookup that goes up from a folder to the project root, like most tools do. */
  up(dir: string, ...names: string[]): string | null {
    for (let d = dir; ; d = d.includes("/") ? d.slice(0, d.lastIndexOf("/")) : "") {
      for (const n of names) {
        const f = d ? `${d}/${n}` : n;
        if (this.has(f)) return f;
      }
      if (!d) return null;
    }
  }
  line(f: string, needle: string | RegExp): number {
    const t = this.text(f);
    if (!t) return 1;
    const i = typeof needle === "string" ? t.indexOf(needle) : t.search(needle);
    return i < 0 ? 1 : t.slice(0, i).split("\n").length;
  }
}
export const dirOf = (f: string) => (f.includes("/") ? f.slice(0, f.lastIndexOf("/")) : "");
export const inDir = (d: string, f: string) => (d ? `${d}/${f}` : f);
/** Sample code and tests often need other things than the project itself. */
export const isSide = (f: string) =>
  /(^|\/)(\.devcontainer|\.github|[\w-]*examples?(-[\w-]+)?|examples?|samples?|fixtures?|__fixtures__|templates?|demos?|tests?|__tests__|spec|e2e|docs?|benchmarks?|playground|testdata|third_party)(\/|$)/i.test(
    f,
  );
/** Only used for releases, servers or one-off jobs, not for working on the project. */
export const isOps = (f: string) =>
  /(^|\/)(scripts?|tools?|deploy(ments?)?|production|prod|infra(structure)?|terraform|k8s|kubernetes|helm|charts|ci|release)(\/|$)|\.(prod|production|deploy|deployment|staging)\./i.test(
    f,
  );
/** Folders that belong to a workspace are installed from its top. */
export function members(p: Project, dir: string): (d: string) => boolean {
  const w = p.json<any>(inDir(dir, "package.json"))?.workspaces,
    pats: string[] = [
      ...(Array.isArray(w) ? w : (w?.packages ?? [])),
      ...(p.yaml<any>(inDir(dir, "pnpm-workspace.yaml"))?.packages ?? []),
    ].filter((x): x is string => typeof x === "string");
  if (!pats.length) return () => false;
  const re = (s: string) =>
      new RegExp(
        "^" +
          s
            .replace(/^\.?\//, "")
            .replace(/\/$/, "")
            .replace(/[.+^$()|[\]\\]/g, "\\$&")
            .replace(/\{([^}]*)\}/g, (_m, x) => `(${x.replace(/,/g, "|")})`)
            .replace(/\*\*/g, "\u0000")
            .replace(/\*/g, "[^/]*")
            .replace(/\u0000/g, ".*") +
          "$",
      ),
    yes = pats.filter((x) => !x.startsWith("!")).map(re),
    no = pats.filter((x) => x.startsWith("!")).map((x) => re(x.slice(1)));
  return (d) => {
    const x = dir ? (d.startsWith(dir + "/") ? d.slice(dir.length + 1) : null) : d;
    return !!x && yes.some((r) => r.test(x)) && !no.some((r) => r.test(x));
  };
}
