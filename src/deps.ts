import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { howTo } from "./install";
import { dirOf, inDir, isOps, isSide, members, type Project } from "./project";
import { exists, isDir, json, list, LINUX, MAC, read, which, WIN } from "./sys";
import type { Finding } from "./types";
import { clean, pep440, satisfies } from "./version";
import semver from "semver";

type Pkg = {
  name?: string;
  scripts?: Record<string, string>;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
  workspaces?: unknown;
  packageManager?: string;
};
type Lock = {
  lockfileVersion?: number;
  packages?: Record<
    string,
    {
      version?: string;
      os?: string[];
      cpu?: string[];
      libc?: string[];
      optional?: boolean;
      dev?: boolean;
      link?: boolean;
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      optionalDependencies?: Record<string, string>;
    }
  >;
};
export const LOCKS: Record<string, string> = {
  "package-lock.json": "npm",
  "npm-shrinkwrap.json": "npm",
  "yarn.lock": "yarn",
  "pnpm-lock.yaml": "pnpm",
  "bun.lockb": "bun",
  "bun.lock": "bun",
};
const musl = () => LINUX && !(process.report?.getReport() as { header?: { glibcVersionRuntime?: string } })?.header?.glibcVersionRuntime;
/** Is a package built for this system? */
const fits = (e: { os?: string[]; cpu?: string[]; libc?: string[] }, name = "") => {
  if (LINUX && /-musl/.test(name) !== musl() && /-(musl|gnu)/.test(name)) return false;
  const ok = (l: string[] | undefined, v: string) =>
    !l?.length || (l.some((x) => x.startsWith("!")) ? !l.includes("!" + v) : l.includes(v));
  return ok(e.os, process.platform) && ok(e.cpu, process.arch) && (!e.libc?.length || !LINUX || e.libc.includes(musl() ? "musl" : "glibc"));
};
/** Which package manager a folder uses. */
export function manager(p: Project, dir: string): { pm: string; lock: string | null; root: string } {
  const pin = /^(npm|pnpm|yarn|bun)@/.exec((p.json<Pkg>(inDir(dir, "package.json"))?.packageManager ?? "") || "")?.[1],
    lock = p.up(dir, ...Object.keys(LOCKS)),
    base = lock ? lock.slice(lock.lastIndexOf("/") + 1) : "";
  return { pm: pin ?? LOCKS[base] ?? "npm", lock, root: lock ? dirOf(lock) : dir };
}
export const installCommand = (pm: string, lock: boolean): string[] => (pm === "npm" ? ["npm", lock ? "ci" : "install"] : [pm, "install"]);

const PLATFORM = /(?:^|[-/])(win32|darwin|linux|freebsd|android|windows|macos)(?:-|$)/,
  WORD: Record<string, string> = {
    win32: "Windows",
    darwin: "macOS",
    linux: "Linux",
    windows: "Windows",
    macos: "macOS",
    freebsd: "FreeBSD",
    android: "Android",
  };
/** Native packages that are installed for a system, e.g. @esbuild/linux-x64. */
function natives(nm: string): { name: string; os?: string[]; cpu?: string[]; libc?: string[] }[] {
  const out: { name: string; os?: string[]; cpu?: string[]; libc?: string[] }[] = [],
    scopes = [
      "@esbuild",
      "@rollup",
      "@next",
      "@swc",
      "@img",
      "@parcel",
      "@tailwindcss",
      "@biomejs",
      "@napi-rs",
      "@oxc-resolver",
      "@rolldown",
    ];
  const look = (base: string) => {
    for (const s of scopes)
      for (const n of list(path.join(base, s)))
        if (PLATFORM.test(n)) {
          const j = json<{ os?: string[]; cpu?: string[]; libc?: string[] }>(path.join(base, s, n, "package.json"));
          if (j?.os) out.push({ name: `${s}/${n}`, os: j.os, cpu: j.cpu, libc: j.libc });
        }
    for (const n of list(base))
      if (/^(lightningcss|turbo|esbuild|sass-embedded)-/.test(n) && PLATFORM.test(n)) {
        const j = json<{ os?: string[]; cpu?: string[]; libc?: string[] }>(path.join(base, n, "package.json"));
        if (j?.os) out.push({ name: n, os: j.os, cpu: j.cpu, libc: j.libc });
      }
  };
  look(nm);
  look(path.join(nm, ".pnpm", "node_modules"));
  return out;
}

export function checkNode(p: Project): Finding[] {
  const out: Finding[] = [],
    roots = new Map<string, string[]>(),
    tops = [
      ...new Set(
        p
          .named("package.json", "pnpm-workspace.yaml")
          .filter((f) => !isSide(f))
          .map(dirOf),
      ),
    ].map((dir) => ({ dir, has: members(p, dir) }));
  for (const f of p.named("package.json")) {
    if (isSide(f)) continue;
    const j = p.json<Pkg>(f);
    if (!j) {
      out.push({
        id: "node.json",
        level: "problem",
        scope: "repo",
        title: `${f} isn't valid JSON`,
        where: f,
        fix: { text: "Open the file and correct the syntax. A missing or extra comma is the usual cause." },
      });
      continue;
    }
    const d = dirOf(f),
      top = tops.find((t) => t.dir !== d && t.has(d));
    if (top) {
      roots.set(top.dir, [...(roots.get(top.dir) ?? []), f]);
      continue;
    }
    const m = manager(p, d),
      own = p.json<Pkg>(inDir(m.root, "package.json")) ? m.root : dirOf(f);
    roots.set(own, [...(roots.get(own) ?? []), f]);
  }
  // Workspaces without a lockfile still install from the top.
  if (roots.has("") && (p.json<Pkg>("package.json")?.workspaces || p.has("pnpm-workspace.yaml")))
    for (const k of [...roots.keys()])
      if (k && !manager(p, k).lock) {
        roots.get("")!.push(...roots.get(k)!);
        roots.delete(k);
      }
  for (const [dir, files] of roots) {
    const pkg = p.json<Pkg>(inDir(dir, "package.json")),
      { pm, lock } = manager(p, dir),
      cwd = p.abs(dir || "."),
      nm = path.join(cwd, "node_modules"),
      at = dir ? ` in ${dir}` : "",
      cmd = installCommand(pm, !!lock),
      key = (s: string) => `node.${s}${dir ? `:${dir}` : ""}`;
    const locks = Object.keys(LOCKS).filter((l) => p.has(inDir(dir, l))),
      kinds = [...new Set(locks.map((l) => LOCKS[l]))];
    if (kinds.length > 1)
      out.push({
        id: key("locks"),
        level: "warning",
        scope: "repo",
        title: `Lockfiles from ${kinds.length} package managers${at}`,
        detail: `${locks.join(", ")}. People get different dependency versions depending on which tool they use.`,
        where: inDir(dir, locks[0]),
        fix: { text: `Keep the one your team uses${pkg?.packageManager ? ` (${pm})` : ""} and delete the others.` },
      });
    const deps = files.reduce((n, f) => {
      const j = p.json<Pkg>(f);
      return n + Object.keys({ ...j?.dependencies, ...j?.devDependencies }).length;
    }, 0);
    if (!deps) continue;
    if (!locks.length && !lock)
      out.push({
        id: key("nolock"),
        level: "info",
        scope: "repo",
        title: `No lockfile${at}`,
        detail: "Everyone gets the newest versions that match, so an install can break without any change in the project.",
        where: inDir(dir, "package.json"),
        fix: { text: "Commit the lockfile that your package manager creates." },
      });
    // package.json and package-lock.json must agree, or "npm ci" refuses to run.
    const lf = inDir(dir, "package-lock.json"),
      L = p.has(lf) ? json<Lock>(p.abs(lf)) : null;
    if (p.has(lf) && !L)
      out.push({
        id: key("lockjson"),
        level: "problem",
        scope: "repo",
        title: `${lf} is damaged`,
        detail: /^<{7} /m.test(p.text(lf) ?? "") ? "It still contains Git merge conflict markers." : "It isn't valid JSON.",
        where: lf,
        fix: { text: "npm install --package-lock-only", command: ["npm", "install", "--package-lock-only"], cwd },
      });
    if (L?.packages?.[""] && pkg && pm === "npm") {
      const r = L.packages[""],
        diff: string[] = [];
      for (const k of ["dependencies", "devDependencies", "optionalDependencies"] as const) {
        const a = pkg[k] ?? {},
          b = r[k] ?? {};
        for (const n of new Set([...Object.keys(a), ...Object.keys(b)]))
          if (a[n] !== b[n] && !(k === "dependencies" && pkg.optionalDependencies?.[n])) diff.push(n);
      }
      if (diff.length)
        out.push({
          id: key("lockdrift"),
          level: "problem",
          scope: "repo",
          title: `package.json and package-lock.json disagree${at}`,
          detail: `${diff.slice(0, 5).join(", ")}${diff.length > 5 ? ` and ${diff.length - 5} more` : ""}. "npm ci" fails until they match.`,
          where: lf,
          fix: { text: "npm install, then commit package-lock.json", command: ["npm", "install"], cwd },
        });
    }
    const pnp = exists(path.join(cwd, ".pnp.cjs"));
    if (!isDir(nm) && !pnp) {
      out.push({
        id: key("missing"),
        level: "problem",
        scope: "machine",
        title: `Packages aren't installed${at}`,
        where: inDir(dir, "package.json"),
        fix: { text: cmd.join(" "), command: cmd, cwd, safe: true },
        data: { pm },
      });
      continue;
    }
    if (pnp) continue;
    let good = true;
    // Installed for another system: copied folder, Docker volume, or Windows and WSL sharing a folder.
    const nat = natives(nm),
      foreign = nat.filter((n) => !fits(n, n.name)),
      mine = nat.filter((n) => fits(n, n.name)),
      family = (n: string) => n.split(PLATFORM)[0];
    const broken = foreign.filter((f) => !mine.some((m) => family(m.name) === family(f.name)));
    if (broken.length) {
      const w = PLATFORM.exec(broken[0].name)?.[1] ?? "",
        other = broken[0].os?.[0] !== process.platform;
      good = false;
      out.push({
        id: key("platform"),
        level: "problem",
        scope: "machine",
        title: other
          ? `node_modules was installed on ${WORD[w] ?? w}, not on this system${at}`
          : `node_modules was installed for another processor or Linux type${at}`,
        detail: `Found ${broken
          .slice(0, 3)
          .map((b) => b.name)
          .join(", ")}. This happens when the folder is copied, shared with Docker, or used from both Windows and WSL.`,
        where: inDir(dir, "node_modules"),
        fix: { text: `Delete node_modules, then run: ${cmd.join(" ")}`, command: cmd, cwd },
      });
    }
    if (L?.packages && pm === "npm") {
      const inner = json<Lock>(path.join(nm, ".package-lock.json"));
      if (inner?.packages) {
        const miss: string[] = [],
          wrong: string[] = [],
          optional: string[] = [];
        for (const [k, v] of Object.entries(L.packages)) {
          if (!k || !k.includes("node_modules/") || v.link || !fits(v, k)) continue;
          const h = inner.packages[k],
            n = k.slice(k.lastIndexOf("node_modules/") + 13);
          if (!h) {
            if (v.optional) {
              if (v.os?.length) optional.push(n);
            } else if (!v.dev || !process.env.NODE_ENV || process.env.NODE_ENV !== "production") miss.push(n);
          } else if (h.version !== v.version) wrong.push(`${n} (${h.version}, should be ${v.version})`);
        }
        if (miss.length + wrong.length) {
          good = false;
          out.push({
            id: key("stale"),
            level: "problem",
            scope: "machine",
            title: `Installed packages are out of date${at}`,
            detail: [
              miss.length ? `${miss.length} missing: ${miss.slice(0, 4).join(", ")}${miss.length > 4 ? "…" : ""}` : "",
              wrong.length ? `${wrong.length} in another version: ${wrong.slice(0, 3).join(", ")}${wrong.length > 3 ? "…" : ""}` : "",
            ]
              .filter(Boolean)
              .join(". "),
            where: lf,
            fix: { text: cmd.join(" "), command: cmd, cwd, safe: true },
          });
        }
        const lost = optional.filter((n) => PLATFORM.test(n) && !exists(path.join(nm, n)));
        if (lost.length && !miss.length && !broken.length) {
          good = false;
          out.push({
            id: key("optional"),
            level: "problem",
            scope: "machine",
            title: `npm skipped a package that this system needs${at}`,
            detail: `${lost.slice(0, 3).join(", ")}. This is a known npm bug with optional packages. It shows up later as "Cannot find module @rollup/rollup-…" or similar.`,
            where: lf,
            fix: { text: `Delete node_modules, then run: ${cmd.join(" ")}`, command: cmd, cwd },
          });
        }
      }
      // The reverse: the lockfile itself was written without packages for this system.
      const fam = new Map<string, boolean>();
      for (const [k, v] of Object.entries(L.packages))
        if (v.os?.length && PLATFORM.test(k)) {
          const f = family(k.slice(k.lastIndexOf("node_modules/") + 13));
          if (!/wasm|android|freebsd/.test(k))
            fam.set(f, (fam.get(f) ?? false) || (v.os.includes(process.platform) && (!v.cpu || v.cpu.includes(process.arch))));
        }
      const gone = [...fam]
        .filter(([f, ok]) => !ok && /^(@rollup|@esbuild|@swc|@next|@tailwindcss|lightningcss|@biomejs|@rolldown|@parcel)/.test(f))
        .map(([f]) => f.replace(/[-/]$/, ""));
      if (gone.length && ["win32", "darwin", "linux"].includes(process.platform)) {
        good = false;
        out.push({
          id: key("lockplatform"),
          level: "problem",
          scope: "repo",
          title: `The lockfile has no ${WORD[process.platform]} version of ${gone[0]}${at}`,
          detail: `It was created on another system by an npm version with a bug. Installing here leaves ${gone.slice(0, 3).join(", ")} without the file it needs.`,
          where: lf,
          fix: { text: "Delete node_modules and package-lock.json, run npm install, and commit the new lockfile." },
        });
      }
    } else if (pm === "pnpm" && lock) {
      const a = read(path.join(nm, ".pnpm", "lock.yaml"), 6e7),
        b = read(p.abs(lock), 6e7);
      if (a !== null && b !== null && a.replace(/\r/g, "") !== b.replace(/\r/g, "")) {
        good = false;
        out.push({
          id: key("stale"),
          level: "problem",
          scope: "machine",
          title: `Installed packages are out of date${at}`,
          detail: "pnpm-lock.yaml has changed since the last install.",
          where: lock,
          fix: { text: cmd.join(" "), command: cmd, cwd, safe: true },
        });
      } else if (a === null && !exists(path.join(nm, ".modules.yaml"))) {
        good = false;
        out.push({
          id: key("othertool"),
          level: "problem",
          scope: "machine",
          title: `node_modules wasn't installed with pnpm${at}`,
          detail: "The project uses pnpm, but another package manager filled the folder.",
          where: lock,
          fix: { text: "Delete node_modules, then run: pnpm install", command: ["pnpm", "install"], cwd },
        });
      }
    }
    // Works for every manager: is each direct dependency there, and does its version fit?
    if (good) {
      const miss: string[] = [],
        wrong: string[] = [];
      for (const f of files) {
        const j = p.json<Pkg>(f)!,
          d = p.abs(dirOf(f) || ".");
        for (const [n, r] of Object.entries({ ...j.devDependencies, ...j.dependencies })) {
          let at: string | null = null;
          for (let x = d; ; x = path.dirname(x)) {
            if (exists(path.join(x, "node_modules", n, "package.json"))) {
              at = path.join(x, "node_modules", n);
              break;
            }
            if (x === p.root || path.dirname(x) === x) break;
          }
          if (!at) {
            if (!j.optionalDependencies?.[n]) miss.push(n);
            continue;
          }
          const v = json<{ version?: string }>(path.join(at, "package.json"))?.version;
          if (v && semver.validRange(r) && semver.valid(v) && !semver.satisfies(v, r, { includePrerelease: true }))
            wrong.push(`${n} is ${v}, needs ${r}`);
        }
      }
      if (miss.length + wrong.length) {
        good = false;
        out.push({
          id: key("stale"),
          level: "problem",
          scope: "machine",
          title: `Installed packages don't match package.json${at}`,
          detail: [
            miss.length ? `Missing: ${miss.slice(0, 5).join(", ")}${miss.length > 5 ? ` and ${miss.length - 5} more` : ""}` : "",
            wrong.slice(0, 3).join(", "),
          ]
            .filter(Boolean)
            .join(". "),
          where: inDir(dir, "package.json"),
          fix: { text: cmd.join(" "), command: cmd, cwd, safe: true },
        });
      }
    }
    if (good) out.push({ id: key("ok"), level: "ok", scope: "machine", title: `Packages are installed${at}`, detail: pm });
    // Generated code that installs often leave out.
    const alldeps = Object.assign(
      {},
      ...files.map((f) => {
        const j = p.json<Pkg>(f);
        return { ...j?.dependencies, ...j?.devDependencies };
      }),
    ) as Record<string, string>;
    if (alldeps["@prisma/client"] && good) {
      const schema = p.named("schema.prisma").find((f) => !isSide(f)),
        custom = schema && /output\s*=/.test(p.text(schema) ?? "");
      if (
        schema &&
        !custom &&
        isDir(path.join(nm, "@prisma", "client")) &&
        !exists(path.join(nm, ".prisma", "client", "schema.prisma")) &&
        !isDir(path.join(nm, ".pnpm"))
      )
        out.push({
          id: key("prisma"),
          level: "problem",
          scope: "machine",
          title: "The Prisma client hasn't been generated",
          where: schema,
          fix: { text: "npx prisma generate", command: ["npx", "prisma", "generate"], cwd, safe: true },
        });
    }
    if (alldeps["@playwright/test"] || alldeps.playwright) {
      const c =
        process.env.PLAYWRIGHT_BROWSERS_PATH ??
        (MAC
          ? path.join(os.homedir(), "Library/Caches/ms-playwright")
          : WIN
            ? path.join(process.env.LOCALAPPDATA ?? "", "ms-playwright")
            : path.join(os.homedir(), ".cache/ms-playwright"));
      if (c !== "0" && !list(c).some((x) => /^(chromium|firefox|webkit)/.test(x)))
        out.push({
          id: key("playwright"),
          level: "warning",
          scope: "machine",
          title: "Playwright's browsers aren't downloaded",
          detail: "Browser tests will fail until they are.",
          where: inDir(dir, "package.json"),
          fix: { text: "npx playwright install", command: ["npx", "playwright", "install"], cwd },
        });
    }
    const native = ["node-gyp", "better-sqlite3", "bcrypt", "canvas", "node-sass", "sqlite3", "serialport", "robotjs"].filter(
      (n) => alldeps[n],
    );
    if (native.length && !good && !WIN && !which("make"))
      out.push({
        id: key("compiler"),
        level: "warning",
        scope: "machine",
        title: `${native[0]} may need a compiler, and "make" isn't installed`,
        where: inDir(dir, "package.json"),
        fix: { text: MAC ? "xcode-select --install" : howTo("gcc") },
      });
  }
  return out;
}

const norm = (n: string) => n.toLowerCase().replace(/[-_.]+/g, "-");
/** "requests[socks]>=2.31; python_version<'3.12'" */
export function requirement(l: string): { name: string; range: string } | null {
  const t = l.replace(/(^|\s)#.*/, "").trim();
  if (!t || /^(-|https?:|git\+|\.|\/)/.test(t) || / @ /.test(t)) return null;
  const [spec, mark] = t.split(";");
  if (mark && !applies(mark)) return null;
  const m = /^([A-Za-z0-9][\w.-]*)\s*(?:\[[^\]]*\])?\s*\(?([^)]*)\)?$/.exec(spec.split(/\s--/)[0].trim());
  return m ? { name: norm(m[1]), range: m[2].trim() ? pep440(m[2]) : "*" } : null;
}
function applies(m: string): boolean {
  const me: Record<string, string> = {
    sys_platform: process.platform === "win32" ? "win32" : process.platform,
    platform_system: WIN ? "Windows" : MAC ? "Darwin" : "Linux",
    os_name: WIN ? "nt" : "posix",
  };
  if (/python_version|extra|implementation|platform_machine|python_full/.test(m))
    return /extra/.test(m) ? false : !/python_(full_)?version\s*</.test(m);
  const one = (s: string) => {
    const x = /(\w+)\s*(==|!=)\s*["']([^"']+)/.exec(s);
    return !x || !(x[1] in me) ? true : x[2] === "==" ? me[x[1]] === x[3] : me[x[1]] !== x[3];
  };
  return m.split(/\bor\b/).some((a) => a.split(/\band\b/).every(one));
}
export function venvOf(p: Project, dir: string): string | null {
  const act = process.env.VIRTUAL_ENV;
  for (const d of [...new Set([dir, ""])])
    for (const n of [".venv", "venv", "env", ".env"])
      if (exists(path.join(p.abs(d || "."), n, "pyvenv.cfg"))) return path.join(p.abs(d || "."), n);
  return act && exists(path.join(act, "pyvenv.cfg")) ? act : null;
}
const sitePackages = (venv: string) =>
  (WIN
    ? [path.join(venv, "Lib", "site-packages")]
    : list(path.join(venv, "lib")).map((n) => path.join(venv, "lib", n, "site-packages"))
  ).find(isDir) ?? null;
export function pyInstalled(venv: string): Map<string, string> {
  const s = sitePackages(venv),
    m = new Map<string, string>();
  if (s)
    for (const n of list(s)) {
      const d = /^(.+?)-([^-]+)\.(dist|egg)-info$/.exec(n);
      if (d) m.set(norm(d[1]), d[2]);
    }
  return m;
}
/** Requirement files and the packages they ask for, following "-r other.txt". */
export function pyNeeds(p: Project, f: string, seen = new Set<string>()): { name: string; range: string }[] {
  if (seen.has(f)) return [];
  seen.add(f);
  if (f.endsWith("pyproject.toml")) {
    const t = p.toml<any>(f),
      a = (t?.project?.dependencies ?? []) as unknown[],
      b = t?.tool?.poetry?.dependencies ?? {};
    return [
      ...a
        .filter((x): x is string => typeof x === "string")
        .map(requirement)
        .filter((x) => !!x),
      ...Object.entries(b)
        .filter(([k, v]) => k !== "python" && !(v as any)?.optional)
        .map(([k, v]) => ({
          name: norm(k),
          range: typeof v === "string" ? pep440(v) : typeof (v as any)?.version === "string" ? pep440((v as any).version) : "*",
        })),
    ];
  }
  const out: { name: string; range: string }[] = [];
  for (const l of (p.text(f) ?? "").replace(/\\\r?\n/g, " ").split(/\r?\n/)) {
    const r = /^\s*(?:-r|--requirement)[ =]+(\S+)/.exec(l);
    if (r) out.push(...pyNeeds(p, path.posix.normalize(inDir(dirOf(f), r[1])), seen));
    else {
      const q = requirement(l);
      if (q) out.push(q);
    }
  }
  return out;
}

export function checkPython(p: Project): Finding[] {
  const out: Finding[] = [],
    dirs = new Map<string, string>();
  for (const f of p.named("requirements.txt", "pyproject.toml", "Pipfile")) {
    const d = dirOf(f);
    if (!isSide(f) && !dirs.has(d)) dirs.set(d, p.has(inDir(d, "requirements.txt")) ? inDir(d, "requirements.txt") : f);
  }
  for (const [dir, f] of dirs) {
    if (dir && !p.has(inDir(dir, "uv.lock")) && p.up(dirOf(dir), "uv.lock") && dirs.has(dirOf(p.up(dirOf(dir), "uv.lock")!))) continue;
    const want = f.endsWith("Pipfile") ? [] : pyNeeds(p, f),
      at = dir ? ` in ${dir}` : "",
      key = (s: string) => `python.${s}${dir ? `:${dir}` : ""}`,
      cwd = p.abs(dir || "."),
      uv = p.has(inDir(dir, "uv.lock")),
      poetry = p.has(inDir(dir, "poetry.lock")),
      pipenv = f.endsWith("Pipfile"),
      tool = uv ? "uv" : poetry ? "poetry" : pipenv ? "pipenv" : null;
    if (f.endsWith("pyproject.toml") && !want.length && !tool) continue;
    if (tool && !which(tool))
      out.push({
        id: key("tool"),
        level: "problem",
        scope: "machine",
        title: `The project uses ${tool}, which isn't installed`,
        where: uv ? inDir(dir, "uv.lock") : poetry ? inDir(dir, "poetry.lock") : f,
        fix: { text: (tool === "uv" && howTo("uv")) || `pipx install ${tool}` },
      });
    const venv = venvOf(p, dir),
      rel = venv ? path.relative(p.root, venv) || venv : "",
      inst = tool === "uv" ? ["uv", "sync"] : tool ? [tool, "install"] : [],
      bin = (v: string, n: string) => (WIN ? path.join(v, "Scripts", n + ".exe") : path.join(v, "bin", n));
    if (!venv) {
      if (tool === "poetry" || tool === "pipenv") continue;
      const py = WIN ? "py" : "python3",
        name = "virtual environment";
      out.push({
        id: key("venv"),
        level: "problem",
        scope: "machine",
        title: `There is no ${name} yet${at}`,
        detail: want.length
          ? `${want.length === 1 ? "1 package" : `${want.length} packages`} from ${f} ${want.length === 1 ? "needs" : "need"} a place to be installed.`
          : undefined,
        where: f,
        fix: tool
          ? { text: inst.join(" "), command: inst, cwd, safe: true }
          : { text: `${py} -m venv .venv`, command: [py, "-m", "venv", ".venv"], cwd, safe: true },
      });
      continue;
    }
    const cfg = read(path.join(venv, "pyvenv.cfg")) ?? "",
      home = /^home\s*=\s*(.+)$/m.exec(cfg)?.[1].trim(),
      ver = /^version(?:_info)?\s*=\s*(\d+\.\d+(?:\.\d+)?)/m.exec(cfg)?.[1],
      python = bin(venv, "python"),
      dead = (() => {
        try {
          fs.realpathSync(python);
          return false;
        } catch {
          return true;
        }
      })();
    if (dead || (home && !exists(home))) {
      out.push({
        id: key("deadvenv"),
        level: "problem",
        scope: "machine",
        title: `The virtual environment ${rel} is broken`,
        detail: `It points to a Python that is no longer there${home ? ` (${home})` : ""}. This happens after a Python upgrade, or when the folder is copied from another computer.`,
        where: rel,
        fix: { text: `Delete ${rel}, then run: ${tool ? inst.join(" ") : `${WIN ? "py" : "python3"} -m venv ${path.basename(venv)}`}` },
      });
      continue;
    }
    const req = p.toml<any>(inDir(dir, "pyproject.toml"))?.project?.["requires-python"];
    if (ver && typeof req === "string" && !satisfies(ver, pep440(req)))
      out.push({
        id: key("venvversion"),
        level: "problem",
        scope: "machine",
        title: `The virtual environment uses Python ${ver}, but the project needs ${req}`,
        where: rel,
        fix: { text: `Delete ${rel} and create it again with a matching Python.` },
      });
    const have = pyInstalled(venv),
      miss = want.filter((w) => !have.has(w.name)),
      wrong = want.filter((w) => have.has(w.name) && clean(have.get(w.name)!) && !satisfies(have.get(w.name)!, w.range));
    if (miss.length || wrong.length) {
      const cmd = tool ? inst : [python, "-m", "pip", "install", ...(f.endsWith(".txt") ? ["-r", path.basename(f)] : ["-e", "."])];
      out.push({
        id: key("packages"),
        level: "problem",
        scope: "machine",
        title: `${miss.length + wrong.length} Python packages are missing or in the wrong version${at}`,
        detail: [
          miss.length
            ? `Missing: ${miss
                .slice(0, 5)
                .map((m) => m.name)
                .join(", ")}${miss.length > 5 ? ` and ${miss.length - 5} more` : ""}`
            : "",
          wrong
            .slice(0, 3)
            .map((w) => `${w.name} is ${have.get(w.name)}, needs ${w.range}`)
            .join(", "),
        ]
          .filter(Boolean)
          .join(". "),
        where: f,
        fix: {
          text: tool ? cmd.join(" ") : `${path.join(rel, WIN ? "Scripts\\python" : "bin/python")} -m pip install ${cmd.slice(4).join(" ")}`,
          command: cmd,
          cwd,
          safe: true,
        },
      });
      const lib: Record<string, [string, string]> = {
        psycopg2: ["pg_config", "Or use psycopg2-binary, which needs no compiler."],
        mysqlclient: ["mysql_config", ""],
        pygraphviz: ["dot", ""],
        pyaudio: ["", ""],
      };
      for (const m of miss) {
        const l = lib[m.name];
        if (l?.[0] && !which(l[0]) && !WIN)
          out.push({
            id: `python.lib.${m.name}`,
            level: "warning",
            scope: "machine",
            title: `${m.name} will fail to install, because "${l[0]}" is missing`,
            detail: l[1] || undefined,
            where: f,
            fix: { text: howTo(l[0]) },
          });
      }
    } else if (want.length)
      out.push({ id: key("ok"), level: "ok", scope: "machine", title: `Python packages are installed${at}`, detail: rel });
    if (venv && process.env.VIRTUAL_ENV !== venv && !tool)
      out.push({
        id: key("inactive"),
        level: "info",
        scope: "machine",
        title: `The virtual environment isn't active in this terminal`,
        detail: "Plain python and pip commands use another Python.",
        where: rel,
        fix: { text: WIN ? `${rel}\\Scripts\\activate` : `source ${rel}/bin/activate` },
      });
  }
  return out;
}

export function checkOthers(p: Project): Finding[] {
  const out: Finding[] = [];
  for (const f of p.named("composer.json")) {
    if (isSide(f)) continue;
    const dir = dirOf(f),
      j = p.json<any>(f),
      cwd = p.abs(dir || ".");
    if (!j?.require) continue;
    if (!which("composer"))
      out.push({
        id: "php.composer",
        level: "problem",
        scope: "machine",
        title: "Composer isn't installed",
        where: f,
        fix: { text: howTo("composer") },
      });
    if (!exists(path.join(cwd, "vendor", "autoload.php")))
      out.push({
        id: `php.missing${dir && ":" + dir}`,
        level: "problem",
        scope: "machine",
        title: `PHP packages aren't installed${dir && ` in ${dir}`}`,
        where: f,
        fix: { text: "composer install", command: ["composer", "install"], cwd, safe: true },
      });
    else {
      const lock = json<any>(path.join(cwd, "composer.lock")),
        inst = json<any>(path.join(cwd, "vendor/composer/installed.json")),
        have = new Map<string, string>(((inst?.packages ?? inst ?? []) as any[]).map((x) => [x.name, x.version])),
        off = ((lock?.packages ?? []) as any[]).filter((x) => have.get(x.name) !== x.version);
      if (lock && inst && off.length)
        out.push({
          id: `php.stale${dir && ":" + dir}`,
          level: "problem",
          scope: "machine",
          title: "PHP packages are out of date",
          detail: off
            .slice(0, 4)
            .map((x) => `${x.name} should be ${x.version}`)
            .join(", "),
          where: inDir(dir, "composer.lock"),
          fix: { text: "composer install", command: ["composer", "install"], cwd, safe: true },
        });
      else out.push({ id: "php.ok", level: "ok", scope: "machine", title: "PHP packages are installed" });
    }
  }
  for (const f of p.named("Gemfile")) {
    if (isSide(f)) continue;
    const dir = dirOf(f),
      lock = p.text(inDir(dir, "Gemfile.lock")),
      b = lock && /BUNDLED WITH\s+(\d+)/.exec(lock)?.[1];
    if (!which("bundle"))
      out.push({
        id: "ruby.bundler",
        level: "problem",
        scope: "machine",
        title: "Bundler isn't installed",
        where: f,
        fix: { text: `gem install bundler${b ? ` -v ${b}` : ""}` },
      });
    if (
      lock &&
      !new RegExp(`PLATFORMS[\\s\\S]*?^\\s+(ruby|${WIN ? "x64-mingw|x86-mingw" : MAC ? "[\\w]+-darwin" : "[\\w]+-linux"})`, "m").test(
        lock.split("\nDEPENDENCIES")[0],
      )
    )
      out.push({
        id: "ruby.platform",
        level: "warning",
        scope: "repo",
        title: "Gemfile.lock doesn't list this system",
        detail: "bundle install may refuse to run.",
        where: inDir(dir, "Gemfile.lock"),
        fix: {
          text: `bundle lock --add-platform ${WIN ? "x64-mingw-ucrt" : MAC ? `${process.arch === "arm64" ? "arm64" : "x86_64"}-darwin` : `${process.arch === "arm64" ? "aarch64" : "x86_64"}-linux`}`,
        },
      });
  }
  for (const w of p.named("gradlew", "mvnw"))
    if (!WIN && !isSide(w)) {
      try {
        fs.accessSync(p.abs(w), fs.constants.X_OK);
      } catch {
        out.push({
          id: `java.wrapper.${w}`,
          level: "warning",
          scope: "repo",
          title: `${w} can't be run, because it isn't marked as executable`,
          where: w,
          fix: {
            text: `git update-index --chmod=+x ${w} && chmod +x ${w}`,
            apply: () => {
              fs.chmodSync(p.abs(w), 0o755);
              return `${w} can be run now`;
            },
            safe: true,
          },
        });
      }
    }
  const gw = p.named("gradlew")[0];
  if (gw && !p.has(inDir(dirOf(gw), "gradle/wrapper/gradle-wrapper.jar")))
    out.push({
      id: "java.wrapperjar",
      level: "problem",
      scope: "repo",
      title: "gradle-wrapper.jar is missing",
      detail: 'gradlew can\'t start without it. It is often left out by a "*.jar" line in .gitignore.',
      where: gw,
      fix: { text: "gradle wrapper, then: git add -f gradle/wrapper/gradle-wrapper.jar" },
    });
  for (const f of p.files.filter((f) => f.endsWith(".tf") && !isSide(f) && !isOps(f) && !/deploy/.test(f)).slice(0, 1)) {
    const d = dirOf(f);
    if (!isDir(p.abs(inDir(d, ".terraform"))))
      out.push({
        id: "terraform.init",
        level: "info",
        scope: "machine",
        title: `Terraform isn't initialized${d && ` in ${d}`}`,
        where: f,
        fix: { text: "terraform init" },
      });
  }
  return out;
}
