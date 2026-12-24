import { isOps, isSide, type Project } from "./project";
import { switchTo } from "./install";
import { run, tidyPath, which, WIN } from "./sys";
import type { Finding, Need } from "./types";
import { clean, gem, pep440, pin, satisfies, suggest } from "./version";

const LTS: Record<string, string> = { hydrogen: "18.x", iron: "20.x", jod: "22.x", krypton: "24.x" };
const NAMES: Record<string, string> = {
  node: "Node.js",
  python: "Python",
  go: "Go",
  rust: "Rust",
  ruby: "Ruby",
  php: "PHP",
  java: "Java",
  dotnet: ".NET SDK",
  deno: "Deno",
  bun: "Bun",
  flutter: "Flutter",
  dart: "Dart",
  elixir: "Elixir",
  erlang: "Erlang",
  terraform: "Terraform",
  npm: "npm",
  pnpm: "pnpm",
  yarn: "Yarn",
  zig: "Zig",
  kotlin: "Kotlin",
  swift: "Swift",
};
export const nameOf = (t: string) => NAMES[t] ?? t;
const nodePin = (s: string) => {
  const t = s.trim().split(/\s/)[0];
  const l = /^lts\/(\w+)/i.exec(t);
  return l ? (LTS[l[1].toLowerCase()] ?? "*") : pin(t);
};

/** Every version requirement written anywhere in the project, with the file it came from. */
export function needs(p: Project): Need[] {
  const out: Need[] = [],
    add = (tool: string, range: string | undefined | null, raw: string, source: string) => {
      if (range && raw) out.push({ tool, name: nameOf(tool), range, raw: raw.trim(), source });
    };
  for (const f of p.named(".nvmrc", ".node-version")) {
    const t = p.text(f)?.replace(/#.*/g, "").trim();
    if (t) add("node", nodePin(t), t.split("\n")[0], f);
  }
  for (const f of p.named("package.json")) {
    if (isSide(f)) continue;
    const j = p.json<{
      engines?: Record<string, string>;
      packageManager?: string;
      volta?: Record<string, string>;
      devEngines?: { runtime?: { name: string; version?: string } | { name: string; version?: string }[] };
    }>(f);
    if (!j || typeof j !== "object") continue;
    for (const k of ["node", "npm", "pnpm", "yarn", "bun", "deno"])
      if (typeof j.engines?.[k] === "string") add(k, j.engines[k], j.engines[k], f);
    const m = /^(npm|pnpm|yarn|bun)@(\d+\.\d+\.\d+)/.exec(j.packageManager ?? "");
    if (m) add(m[1], `^${m[2]}`, m[2], f + " (packageManager)");
    for (const k of ["node", "npm", "pnpm", "yarn"])
      if (typeof j.volta?.[k] === "string") add(k, pin(j.volta[k]), j.volta[k], f + " (volta)");
    for (const r of [j.devEngines?.runtime ?? []].flat())
      if (r.version && r.name in NAMES) add(r.name, r.version, r.version, f + " (devEngines)");
  }
  const alias: Record<string, string> = { nodejs: "node", golang: "go", "dotnet-core": "dotnet" };
  for (const f of p.named(".tool-versions"))
    for (const l of (p.text(f) ?? "").split("\n")) {
      const m = /^\s*([\w-]+)\s+(\S+)/.exec(l.replace(/#.*/, ""));
      if (m && /\d/.test(m[2])) {
        const t = alias[m[1]] ?? m[1];
        add(t, t === "java" ? `${/\d+/.exec(m[2])![0]}.x` : pin(m[2]), m[2], f);
      }
    }
  for (const f of p.named("mise.toml", ".mise.toml")) {
    const t = p.toml<{ tools?: Record<string, unknown> }>(f)?.tools ?? {};
    for (const [k, v] of Object.entries(t)) {
      const raw = typeof v === "string" ? v : Array.isArray(v) ? String(v[0]) : ((v as { version?: string })?.version ?? "");
      if (/^\d/.test(raw) && /^[\w-]+$/.test(k)) add(alias[k] ?? k, pin(raw), raw, f);
    }
  }
  for (const f of p.named(".python-version")) {
    const t = p.text(f)?.trim().split("\n")[0];
    if (t && /^\d/.test(t)) add("python", pin(t.split(".").slice(0, 2).join(".")), t, f);
  }
  for (const f of p.named("runtime.txt")) {
    const m = /python-(\d[\d.]*)/.exec(p.text(f) ?? "");
    if (m) add("python", pin(m[1].split(".").slice(0, 2).join(".")), m[1], f);
  }
  for (const f of p.named("pyproject.toml")) {
    if (isSide(f)) continue;
    const t = p.toml<any>(f),
      r = t?.project?.["requires-python"] ?? t?.tool?.poetry?.dependencies?.python;
    if (typeof r === "string") add("python", pep440(r), r, f);
  }
  for (const f of p.named("Pipfile")) {
    const r = p.toml<any>(f)?.requires?.python_version;
    if (r) add("python", pep440(`==${r}.*`), String(r), f);
  }
  for (const f of p.named("go.mod")) {
    if (isSide(f)) continue;
    const t = p.text(f) ?? "",
      m = /^go\s+(\d[\d.]*)/m.exec(t);
    if (m) add("go", `>=${clean(m[1])}`, m[1], f);
  }
  for (const f of p.named("rust-toolchain.toml", "rust-toolchain")) {
    const c = p.toml<any>(f)?.toolchain?.channel ?? (f.endsWith(".toml") ? null : p.text(f)?.trim());
    if (typeof c === "string") add("rust", /^\d/.test(c) ? pin(c) : "*", c, f);
  }
  for (const f of p.named("Cargo.toml")) {
    if (isSide(f)) continue;
    const t = p.toml<any>(f),
      r = t?.package?.["rust-version"] ?? t?.workspace?.package?.["rust-version"];
    if (typeof r === "string") add("rust", `>=${clean(r)}`, r, f);
    else if ((t?.package?.edition ?? t?.workspace?.package?.edition) === "2024") add("rust", ">=1.85.0", "edition 2024", f);
  }
  for (const f of p.named(".ruby-version")) {
    const t = p
      .text(f)
      ?.trim()
      .replace(/^ruby-/, "");
    if (t && /^\d/.test(t)) add("ruby", pin(t), t, f);
  }
  for (const f of p.named("Gemfile")) {
    const m = /^\s*ruby\s+(?:file:|["']([^"']+)["'](?:\s*,\s*["']([^"']+)["'])?)/m.exec(p.text(f) ?? "");
    if (m?.[1])
      add("ruby", /^\d/.test(m[1]) ? pin(m[1]) : gem([m[1], m[2]].filter(Boolean).join(",")), [m[1], m[2]].filter(Boolean).join(", "), f);
  }
  for (const f of p.named("composer.json")) {
    if (isSide(f)) continue;
    const r = p.json(f)?.require?.php;
    if (typeof r === "string") add("php", r.replace(/\|\|?/g, " || ").replace(/,/g, " "), r, f);
  }
  for (const f of p.named("pom.xml")) {
    if (f.includes("/")) continue;
    const t = p.text(f) ?? "",
      m = /<(?:maven\.compiler\.release|java\.version|maven\.compiler\.source|release)>\s*(?:1\.)?(\d+)\s*</.exec(t);
    if (m) add("java", `>=${m[1]}.0.0`, m[1], f);
  }
  for (const f of p.named("build.gradle", "build.gradle.kts")) {
    const t = p.text(f) ?? "",
      m =
        /JavaLanguageVersion\.of\(\s*(\d+)/.exec(t) ??
        /jvmToolchain\(\s*(\d+)/.exec(t) ??
        /sourceCompatibility\s*=?\s*(?:JavaVersion\.VERSION_|['"]?)(?:1[._])?(\d+)/.exec(t);
    if (m) add("java", `>=${m[1]}.0.0`, m[1], f);
  }
  for (const f of p.named("global.json")) {
    const s = p.json(f)?.sdk;
    if (s?.version) {
      const c = clean(s.version)!,
        [a, b] = c.split("."),
        roll = s.rollForward as string | undefined;
      add(
        "dotnet",
        /major$/i.test(roll ?? "") ? `>=${c}` : /minor$/i.test(roll ?? "") ? `^${c}` : `>=${c} <${a}.${+b + 1}.0`,
        s.version,
        f,
      );
    }
  }
  if (!out.some((n) => n.tool === "dotnet")) {
    let top = 0,
      at = "";
    for (const f of p.files.filter((f) => /\.(cs|fs|vb)proj$/.test(f) || f.endsWith("Directory.Build.props")))
      for (const m of (p.text(f) ?? "").matchAll(/<TargetFrameworks?>([^<]+)</g))
        for (const v of m[1].matchAll(/net(\d+)\.0/g))
          if (+v[1] > top && +v[1] >= 5) {
            top = +v[1];
            at = f;
          }
    if (top) add("dotnet", `>=${top}.0.0`, `net${top}.0`, at);
  }
  for (const f of p.named("pubspec.yaml")) {
    const e = p.yaml(f)?.environment;
    if (typeof e?.sdk === "string") add("dart", e.sdk, e.sdk, f);
    if (typeof e?.flutter === "string") add("flutter", e.flutter, e.flutter, f);
  }
  for (const f of p.named(".terraform-version")) {
    const t = p.text(f)?.trim();
    if (t && /^\d/.test(t)) add("terraform", pin(t), t, f);
  }
  for (const f of p.files.filter((f) => f.endsWith(".tf") && !isSide(f) && !isOps(f) && !/deploy/.test(f))) {
    const m = /required_version\s*=\s*"([^"]+)"/.exec(p.text(f) ?? "");
    if (m) {
      add("terraform", gem(m[1]), m[1], f);
      break;
    }
  }
  for (const f of p.named("mix.exs")) {
    const m = /elixir:\s*"([^"]+)"/.exec(p.text(f) ?? "");
    if (m) add("elixir", gem(m[1]), m[1], f);
  }
  for (const [tool, v] of Object.entries(p.config.tools ?? {})) {
    const r = typeof v === "string" ? v : v.version;
    if (r) add(tool, r, r, ".wontrun.json");
  }
  // Languages that are used without naming a version.
  const has = (t: string) => out.some((n) => n.tool === t),
    used = (t: string, f?: string) => {
      if (f && !isSide(f) && !has(t)) add(t, "*", "any version", f);
    };
  used(
    "node",
    p.named("package.json").find((f) => !isSide(f)),
  );
  used(
    "python",
    p.named("requirements.txt", "pyproject.toml", "setup.py", "Pipfile", "manage.py").find((f) => !isSide(f)),
  );
  used("go", p.named("go.mod")[0]);
  used("rust", p.named("Cargo.toml")[0]);
  used("ruby", p.named("Gemfile")[0]);
  used("php", p.named("composer.json")[0]);
  used("java", p.named("pom.xml", "build.gradle", "build.gradle.kts")[0]);
  used("deno", p.named("deno.json", "deno.jsonc")[0]);
  return out;
}

const ASK: Record<string, [string[], string[]]> = {
  node: [["node"], ["--version"]],
  python: [WIN ? ["python", "py", "python3"] : ["python3", "python"], ["--version"]],
  go: [["go"], ["version"]],
  rust: [["rustc"], ["--version"]],
  ruby: [["ruby"], ["--version"]],
  php: [["php"], ["--version"]],
  java: [["java"], ["-version"]],
  deno: [["deno"], ["--version"]],
  bun: [["bun"], ["--version"]],
  flutter: [["flutter"], ["--version"]],
  dart: [["dart"], ["--version"]],
  elixir: [["elixir"], ["--version"]],
  terraform: [["terraform"], ["version"]],
  npm: [["npm"], ["--version"]],
  pnpm: [["pnpm"], ["--version"]],
  yarn: [["yarn"], ["--version"]],
  zig: [["zig"], ["version"]],
  kotlin: [["kotlinc"], ["-version"]],
  swift: [["swift"], ["--version"]],
};
export interface Installed {
  version: string;
  path: string;
  all?: string[];
}
const seen = new Map<string, Installed | null>();
export const forgetVersions = () => seen.clear();
/** What installed() is going to ask, so that it can be asked for all tools at once. */
export function questions(tools: string[]): [string, string[]][] {
  return tools.flatMap((t): [string, string[]][] => {
    if (t === "dotnet") return [["dotnet", ["--list-sdks"]]];
    const [bins, args] = ASK[t] ?? [[t], ["--version"]],
      bin = bins.map((b) => which(b)).find(Boolean);
    return bin && bin !== process.execPath ? [[bin, args]] : [];
  });
}
/** Asks a tool for its version. Never from inside the project, because some tools run project code when asked there. */
export function installed(tool: string): Installed | null {
  if (seen.has(tool)) return seen.get(tool)!;
  let r: Installed | null = null;
  if (tool === "dotnet") {
    const w = which("dotnet");
    if (w) {
      const all = run("dotnet", ["--list-sdks"], { timeout: 15000 })
        .out.split(/\r?\n/)
        .map((l) => clean(l))
        .filter((x): x is string => !!x);
      if (all.length) r = { version: all.at(-1)!, path: w, all };
    }
  } else {
    const [bins, args] = ASK[tool] ?? [[tool], ["--version"]];
    for (const b of bins) {
      const w = which(b);
      if (!w) continue;
      if (w === process.execPath && tool === "node") {
        r = { version: process.versions.node, path: w };
        break;
      }
      const o = run(w, args, { timeout: tool === "flutter" ? 60000 : 15000 }),
        t = `${o.out}\n${o.err}`.replace(/^(Picked up|NOTE:|WARNING).*$/gm, ""),
        line = tool === "elixir" ? /Elixir\s+[\d.]+/.exec(t)?.[0] : t.split(/\r?\n/).find((l) => /\d+\.\d+|version "?\d+/.test(l)),
        v =
          line &&
          (tool === "java" || tool === "kotlin"
            ? /(\d+(?:\.\d+)*)/.exec(line.replace(/"1\.(\d+)/, '"$1'))?.[1]
            : /(\d+(?:\.\d+)+)/.exec(line)?.[1]);
      if (v) {
        r = { version: v, path: w };
        break;
      }
    }
  }
  if (tool === "rust" && which("rustup")) {
    const all = run("rustup", ["toolchain", "list"])
      .out.split(/\r?\n/)
      .map((l) => l.split(/[\s]/)[0])
      .filter(Boolean);
    if (r) r.all = all;
  }
  seen.set(tool, r);
  return r;
}
/** Other copies of Python that would satisfy the project. */
function otherPython(range: string): string | null {
  const launcher = WIN && which("py") ? run("py", ["-0"]).out : "";
  for (let m = 15; m >= 8; m--)
    if (satisfies(`3.${m}.99`, range) || satisfies(`3.${m}.0`, range)) {
      if (launcher) {
        if (new RegExp(`\\b3\\.${m}\\b`).test(launcher)) return `py -3.${m}`;
      } else if (which(`python3.${m}`)) return `python3.${m}`;
    }
  return null;
}

const LANGS = new Set(["node", "python", "go", "rust", "ruby", "php", "java", "dotnet", "flutter", "dart", "elixir", "deno", "bun"]);
export function checkRuntimes(all: Need[], lock = { uv: false, root: false }): Finding[] {
  const out: Finding[] = [],
    groups = new Map<string, Need[]>();
  for (const n of all) groups.set(n.tool, [...(groups.get(n.tool) ?? []), n]);
  for (const [tool, list] of groups) {
    const have = installed(tool),
      name = nameOf(tool),
      real = list.filter((n) => n.range !== "*"),
      src = list
        .map((n) => n.source)
        .filter((s, i, a) => a.indexOf(s) === i)
        .slice(0, 3)
        .join(", ");
    const pinned = list.every((n) => /mise|tool-versions/.test(n.source)),
      part = lock.root && list.every((n) => n.source.includes("/")) ? list[0].source.split("/")[0] : "",
      extra = pinned && !LANGS.has(tool),
      uvDoes = tool === "python" && !!which("uv") && lock.uv;
    if (!have) {
      const v = suggest(real[0]?.range ?? "") || "",
        manager = ["pnpm", "yarn"].includes(tool),
        viaCorepack = manager && which("corepack"),
        command = viaCorepack
          ? "corepack enable"
          : tool === "npm"
            ? ""
            : manager
              ? `npm install -g ${tool}`
              : switchTo(tool, v || (tool === "node" ? "22" : tool === "python" ? "3.12" : tool === "java" ? "21" : ""));
      if (tool === "bun" || tool === "deno") {
        if (!real.length || real.every((n) => n.source.endsWith("package.json"))) continue;
      }
      out.push({
        id: `version.${tool}`,
        level: extra || part ? "warning" : uvDoes ? "info" : "problem",
        scope: "machine",
        title: `${name} isn't installed`,
        detail: `${part ? `The "${part}" part of the project` : "The project"} needs ${name}${real[0] ? ` ${real[0].raw}` : ""}.`,
        where: src,
        ...(command ? { fix: { text: command } } : {}),
        data: { tool, need: real[0]?.raw },
      });
      continue;
    }
    // Contradicting requirements are a problem of the project, not of this computer.
    const pins = real.filter((n) => !isSide(n.source)),
      bad = pins.filter((n) =>
        tool === "dotnet"
          ? !have.all!.some((v) => satisfies(v, n.range))
          : tool === "rust" && have.all?.length && /rust-toolchain/.test(n.source)
            ? !have.all.some((t) => t.startsWith(n.raw)) && !satisfies(have.version, n.range)
            : !satisfies(have.version, n.range),
      );
    const exact = pins.find((n) => /nvmrc|node-version|tool-versions|python-version|ruby-version|mise/.test(n.source)),
      limit = pins.find(
        (n) =>
          n !== exact &&
          exact &&
          clean(exact.raw) &&
          exact.tool === n.tool &&
          !satisfies(clean(exact.raw.split(".").length < 3 ? `${exact.raw}.99` : exact.raw) ?? "", n.range) &&
          !satisfies(clean(exact.raw) ?? "", n.range),
      );
    if (exact && limit)
      out.push({
        id: `version.${tool}.conflict`,
        level: "warning",
        scope: "repo",
        title: `The project asks for two different ${name} versions`,
        detail: `${exact.source} says ${exact.raw}, but ${limit.source} says ${limit.raw}. No single version fits both.`,
        where: exact.source,
        fix: { text: `Change one of the files so that they agree.` },
      });
    if (bad.length && extra) {
      out.push({
        id: `version.${tool}`,
        level: "info",
        scope: "machine",
        title: `${name} ${have.version} is installed, the project uses ${bad[0].raw}`,
        where: bad[0].source,
      });
      continue;
    }
    if (bad.length) {
      const n = bad.find((b) => b === exact) ?? bad[0],
        hard = !(tool === "npm" || tool === "yarn" || tool === "pnpm"),
        want = suggest(n.range),
        py = tool === "python" ? otherPython(n.range) : null,
        newer = want && satisfies(have.version, `>=${want}`),
        same = have.version.split(".")[0] === want.split(".")[0],
        patch = newer && same && (tool === "node" || tool === "java" || have.version.split(".")[1] === (want.split(".")[1] ?? "0")),
        auto = uvDoes
          ? "uv downloads the right one when you run uv sync."
          : tool === "go" && +have.version.split(".")[1] >= 21 && process.env.GOTOOLCHAIN !== "local"
            ? "Go downloads the right one by itself when you build."
            : tool === "rust" && which("rustup") && /rust-toolchain/.test(n.source)
              ? "rustup downloads the right one when you build."
              : tool === "pnpm" && /packageManager/.test(n.source) && +have.version.split(".")[0] >= 10
                ? "pnpm switches to the right one by itself."
                : "";
      const pm =
        tool === "pnpm" || tool === "yarn"
          ? which("corepack")
            ? "corepack enable"
            : `npm install -g ${tool}@${want}`
          : tool === "npm"
            ? `npm install -g npm@${want.split(".")[0]}`
            : "";
      out.push({
        id: `version.${tool}`,
        level: auto ? "info" : hard && !patch && !part ? "problem" : "warning",
        scope: "machine",
        title: `${name} ${have.version} is installed, but the project needs ${n.raw}`,
        detail:
          auto ||
          `${newer ? "Yours is newer. That can break packages that were made for the older version." : "Yours is too old."} Using ${tidyPath(have.path)}.${py ? ` A matching version is already here: ${py}` : ""}`,
        where: n.source,
        fix: { text: py ? `${py} -m venv .venv` : pm || switchTo(tool, tool === "ruby" ? clean(n.raw)! : want) },
        data: { tool, have: have.version, need: n.raw },
      });
    } else
      out.push({
        id: `version.${tool}`,
        level: "ok",
        scope: "machine",
        title: `${name} ${have.version}`,
        ...(real[0] ? { detail: `needs ${real[0].raw}` } : {}),
        data: { tool, have: have.version },
      });
    if ((tool === "node" || tool === "python") && !real.length)
      out.push({
        id: `version.${tool}.unstated`,
        level: "info",
        scope: "repo",
        title: `The project doesn't say which ${name} version it needs`,
        detail: `People will use whatever they have. It is being used with ${have.version} here.`,
        where: src,
        fix: {
          text:
            tool === "node"
              ? `Add "engines": { "node": ">=${have.version.split(".")[0]}" } to package.json, or a .nvmrc file with ${have.version.split(".")[0]}`
              : `Add a .python-version file with ${have.version.split(".").slice(0, 2).join(".")}`,
        },
      });
  }
  return out;
}
