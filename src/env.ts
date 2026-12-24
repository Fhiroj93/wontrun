import fs from "node:fs";
import path from "node:path";
import { dirOf, inDir, isOps, isSide, type Project } from "./project";
import { exists, isDir, run, which } from "./sys";
import type { EnvUse, Finding } from "./types";

/** Set by systems, hosts, frameworks or CI. Nobody has to put these in a .env file. */
const GIVEN =
  /^(NODE_ENV|NODE_OPTIONS|NODE_PATH|NODE_DEBUG|PATH|PATHEXT|HOME|HOMEPATH|HOMEDRIVE|USER|USERNAME|USERPROFILE|LOGNAME|SHELL|TERM\w*|COLORTERM|COLUMNS|LINES|LANG|LANGUAGE|LC_\w+|TZ|PWD|OLDPWD|TMP|TEMP|TMPDIR|EDITOR|VISUAL|PAGER|DISPLAY|HOSTNAME|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES|SYSTEMROOT|WINDIR|COMSPEC|OS|PROCESSOR_\w+|NUMBER_OF_PROCESSORS|XDG_\w+|SSH_\w+|WSL_\w+|CI|CONTINUOUS_INTEGRATION|BUILD_NUMBER|RUN_ID|GITHUB_(ACTIONS?|REF\w*|SHA|REPOSITORY\w*|WORKSPACE|EVENT\w*|RUN\w*|ACTOR|OUTPUT|ENV|STEP_SUMMARY|JOB|HEAD_REF|BASE_REF|SERVER_URL|API_URL|PATH|STATE|WORKFLOW)|GITLAB_CI|CI_\w+|CIRCLE\w*|TRAVIS\w*|JENKINS\w*|APPVEYOR|BUILDKITE\w*|TEAMCITY\w*|TF_BUILD|VERCEL|VERCEL_(ENV|URL|REGION|GIT\w*|BRANCH_URL|PROJECT\w*)|NETLIFY|RENDER|RENDER_\w+|DYNO|FLY_\w+|RAILWAY_\w+|K_SERVICE|K_REVISION|AWS_LAMBDA\w*|AWS_EXECUTION_ENV|LAMBDA_\w+|KUBERNETES_\w+|NO_COLOR|FORCE_COLOR|CLICOLOR\w*|DEBUG|DEBUG_COLORS|VERBOSE|npm_\w+|INIT_CWD|NEXT_RUNTIME|NEXT_PHASE|NEXT_MANUAL_\w+|__NEXT\w*|TURBOPACK|TURBO_\w+|JEST_WORKER_ID|VITEST\w*|PLAYWRIGHT_\w+|BABEL_ENV|ANALYZE|MODE|DEV|PROD|SSR|BASE_URL_|PYTHON\w*|VIRTUAL_ENV|CONDA\w*|DJANGO_SETTINGS_MODULE|WERKZEUG\w*|GOPATH|GOROOT|GOOS|GOARCH|GOFLAGS|CGO_\w+|CARGO\w*|RUST\w*|OUT_DIR|TARGET|HOST|PROFILE|OPT_LEVEL|DOCS_RS|JAVA_HOME|JAVA_OPTS|ANDROID_\w+|GEM_\w+|BUNDLE_\w+|RAILS_ENV|RACK_ENV|RAILS_(LOG_TO_STDOUT|SERVE_STATIC_FILES|MAX_THREADS|MIN_THREADS|MASTER_KEY)|PIDFILE|WEB_CONCURRENCY|SECRET_KEY_BASE_DUMMY|HTTPS?_PROXY|NO_PROXY|ALL_PROXY|https?_proxy|no_proxy|SHLVL|_|IFS|BASH\w*|EUID|UID|GID|RANDOM|LINENO|OPTARG|OPTIND|REPLY|HEROKU\w*|WS_NO_\w+)$/;
const N = "([A-Za-z_][A-Za-z0-9_]*)";
const JS = /\.(m?[jt]sx?|cjs|cts|vue|svelte|astro)$/;
const has = (s: string) => /^\s*(\?\?|\|\||\?\s|\?\.|,\s*\w+\s*=|===?|!==?)/.test(s);
/** How each language reads a variable. The function decides whether the program can do without it. */
const RULES: { ext: RegExp; re: RegExp; need(m: RegExpExecArray, after: string, line: string): boolean }[] = [
  {
    ext: /\.(m?[jt]sx?|cjs|cts|vue|svelte|astro)$/,
    re: new RegExp(`(?:process\\.env|import\\.meta\\.env|Bun\\.env)(?:\\.${N}|\\[\\s*["'\`]${N}["'\`]\\s*\\])`, "g"),
    need: (_m, a, l) => !has(a) && !/^\s*[,)]?\s*(\?|&&)/.test(a) && !/\bif\s*\(|&&|typeof|!!|\?/.test(l),
  },
  {
    ext: /\.(m?[jt]sx?|cjs|cts)$/,
    re: new RegExp(`(?:Deno\\.env\\.get|\\benv\\.get)\\(\\s*["']${N}["']\\s*\\)`, "g"),
    need: (_m, a) => !has(a),
  },
  { ext: /\.py$/, re: new RegExp(`os\\.environ\\[\\s*["']${N}["']\\s*\\]`, "g"), need: (_m, a) => !/^\s*=[^=]/.test(a) },
  {
    ext: /\.py$/,
    re: new RegExp(
      `(?:os\\.environ\\.get|os\\.getenv|\\bgetenv|\\benviron\\.get|\\benv(?:\\.(?:str|int|bool|list|url|db|db_url|cache|float|json))?|\\bconfig|\\bdecouple\\.config)\\(\\s*["']([A-Z][A-Z0-9_]*)["']\\s*(,|\\))`,
      "g",
    ),
    need: (m, a) => m[2] === ")" && /env\(|env\.|config\(/.test(m[0]) && !/getenv|environ/.test(m[0]) && !/^\s*or\b/.test(a),
  },
  {
    ext: /\.(rb|rake|ru|erb)$|Gemfile$|\.yml$/,
    re: new RegExp(`ENV\\.fetch\\(\\s*["']${N}["']\\s*(,|\\))`, "g"),
    need: (m, a) => m[2] === ")" && !/^\s*(\{|do\b)/.test(a),
  },
  { ext: /\.(rb|rake|ru|erb)$|Gemfile$/, re: new RegExp(`ENV\\[\\s*["']${N}["']\\s*\\]`, "g"), need: () => false },
  { ext: /\.php$/, re: new RegExp(`(?:\\benv|getenv)\\(\\s*["']${N}["']\\s*(,|\\))`, "g"), need: () => false },
  { ext: /\.go$/, re: new RegExp(`os\\.(?:Getenv|LookupEnv)\\(\\s*"${N}"\\s*\\)`, "g"), need: () => false },
  {
    ext: /\.rs$/,
    re: new RegExp(`(?:env::var(?:_os)?|dotenvy?::var)\\(\\s*"${N}"\\s*\\)`, "g"),
    need: (_m, a) => /^\s*(\?|\.unwrap\(\)|\.expect\()/.test(a),
  },
  { ext: /\.rs$/, re: new RegExp(`\\benv!\\(\\s*"${N}"`, "g"), need: () => true },
  { ext: /\.(java|kt|kts|scala)$/, re: new RegExp(`System\\.getenv\\(\\s*"${N}"\\s*\\)`, "g"), need: () => false },
  { ext: /\.(cs|fs)$/, re: new RegExp(`GetEnvironmentVariable\\(\\s*"${N}"`, "g"), need: () => false },
  { ext: /\.exs?$/, re: new RegExp(`System\\.(fetch_env!|get_env)\\(\\s*"${N}"`, "g"), need: (m) => m[1] === "fetch_env!" },
  { ext: /\.prisma$/, re: new RegExp(`\\benv\\(\\s*"${N}"\\s*\\)`, "g"), need: () => true },
  {
    ext: /(^|\/)application[\w-]*\.(ya?ml|properties)$/,
    re: new RegExp(`\\$\\{([A-Z][A-Z0-9_]*)(:[^}]*)?\\}`, "g"),
    need: (m) => m[2] === undefined,
  },
  {
    ext: /(^|\/)(docker-)?compose[\w.-]*\.ya?ml$/,
    re: /(?<!\$)\$\{([A-Za-z_]\w*)(:?[-?+][^}]*)?\}/g,
    need: (m) => m[2] === undefined || /^:?\?/.test(m[2]),
  },
];
const isTest = (f: string) =>
  isSide(f) ||
  isOps(f) ||
  /(\.|_|-)(test|spec|stories|e2e)\.\w+$|(^|\/)(conftest|test_[^/]*)\.py$|(^|\/)(jest|vitest|playwright|cypress)\.config/.test(f);
const COMMENT = /^\s*(\/\/|#(?!\{)|\*|\/\*|<!--|--\s)/;
/** The folder whose settings a file uses. Shared packages in a monorepo get them from the app that runs them. */
export function homeOf(p: Project, f: string): string {
  const names = [...LOCAL, ...EXAMPLES];
  for (let d = dirOf(f); d; d = dirOf(d)) if (names.some((n) => p.has(inDir(d, n)) && !isDir(p.abs(inDir(d, n))))) return d;
  if (names.some((n) => p.has(n))) return "";
  for (let d = dirOf(f); d; d = dirOf(d)) {
    const j = p.json<{ scripts?: Record<string, string> }>(inDir(d, "package.json"));
    if (j) return /^(apps?|services?|web|server|client|api|backend|frontend)\b/.test(d) && (j.scripts?.start || j.scripts?.dev) ? d : "";
    if (["pyproject.toml", "requirements.txt", "go.mod", "composer.json", "Gemfile", "pom.xml"].some((n) => p.has(inDir(d, n)))) return d;
  }
  return "";
}

export function envUses(p: Project): EnvUse[] {
  const out: EnvUse[] = [],
    homes = new Map<string, string>(),
    home = (f: string) => {
      const d = dirOf(f);
      if (!homes.has(d)) homes.set(d, homeOf(p, f));
      return homes.get(d)!;
    },
    add = (name: string, f: string, line: number, required: boolean, hard = false) => {
      if (!GIVEN.test(name) && /[A-Z]/.test(name))
        out.push({ name, file: f, line, required, hard: required && hard, test: isTest(f), dir: home(f) });
    };
  for (const f of p.files) {
    const rules = RULES.filter((r) => r.ext.test(f)),
      schema = /\.(m?[jt]s)$/.test(f) && /(^|[/.])env(\.\w+)?\.m?[jt]s$|(^|\/)(env|config|environment)\/[^/]+$/i.test(f),
      py = f.endsWith(".py");
    if (!rules.length) continue;
    const t = p.text(f);
    if (!t || t.length > 1.5e6 || !(schema || /env|config\(|\$\{|BaseSettings/i.test(t)) || /\.min\.js$/.test(f)) continue;
    const lines = t.split("\n"),
      given = new Map<string, number>();
    lines.forEach((l, i) => {
      if (l.length > 3000 || COMMENT.test(l)) return;
      for (const r of rules) {
        r.re.lastIndex = 0;
        for (let m; (m = r.re.exec(l));) {
          const name = m[0].startsWith("System.") && /fetch_env|get_env/.test(m[0]) ? m[2] : (m[1] ?? m[2]),
            after = l.slice(m.index + m[0].length) || " " + (lines[i + 1] ?? "").trim();
          given.set(name, i);
          const next = lines.slice(i, i + 4).join("\n"),
            guarded =
              (/if\s*\(?\s*(!|not\b)/.test(l) || /==\s*""|=== undefined|is None|\bif not\b/.test(next)) &&
              /\bthrow\b|process\.exit|\braise\b|\bpanic!?\(|log\.Fatal|sys\.exit|\babort\(/.test(next);
          const v = /(?:const|let|var)\s+(\w+)\s*(?::[^=]+)?=\s*$/.exec(l.slice(0, m.index))?.[1],
            tested = !!v && new RegExp(`if\\s*\\(!?${v}\\b|\\b${v}\\s*(\\?|&&|\\|\\|)|!${v}\\b`).test(t);
          const need =
              guarded ||
              (!(tested || (JS.test(f) && /[a-z]/.test(name))) && r.need(m, after.trim() ? after : " " + (lines[i + 1] ?? "").trim(), l)),
            top = /^\S/.test(l) || (py && /^\s*[A-Z][A-Z0-9_]*\s*=/.test(l));
          add(
            name,
            f,
            i + 1,
            need,
            /\.prisma$|application[\w-]*\.(ya?ml|properties)$/.test(f) ||
              /fetch|\benv!|:?\?/.test(m[0]) ||
              (top && (guarded || (py && /environ\[|\benv\(|\benv\.|config\(/.test(m[0])))),
          );
        }
      }
    });
    if (/\.(m?[jt]sx?|cjs|cts)$/.test(f))
      for (const m of t.matchAll(/(?:const|let|var)\s*\{([^}]{1,1500})\}\s*=\s*(?:process|import\.meta)\.env\b(?!\.)/g))
        for (const part of m[1].split(",")) {
          const n = /^\s*([A-Z][A-Z0-9_]*)\s*(?::\s*\w+\s*)?(=)?/.exec(part.replace(/\/\/.*/g, ""));
          if (n) add(n[1], f, t.slice(0, m.index).split("\n").length, !n[2]);
        }
    // Settings schemas: zod, valibot, envalid, t3-env, pydantic.
    if (schema && /\bz\.|\bv\.|envalid|joi/i.test(t))
      lines.forEach((l, i) => {
        const m = /^\s*([A-Z][A-Z0-9_]{2,})\s*:\s*((?:z|v|Joi|str|url|num|port|bool|email|host)\b[\s\S]*)/.exec(l);
        if (m && !COMMENT.test(l)) {
          let body = m[2];
          for (let k = i + 1; k < Math.min(lines.length, i + 8) && !/,\s*$/.test(body); k++) body += lines[k];
          for (let k = out.length - 1; k >= 0 && out[k].file === f; k--) if (out[k].name === m[1]) out.splice(k, 1);
          add(m[1], f, i + 1, !/optional|default|nullish|catch\(|fallback/i.test(body), true);
        }
      });
    if (py && /BaseSettings\b/.test(t)) {
      let inside = -1,
        prefix = "";
      lines.forEach((l, i) => {
        const c = /^(\s*)class\s+\w+\([^)]*BaseSettings/.exec(l);
        if (c) {
          inside = c[1].length;
          prefix = /env_prefix\s*=\s*["'](\w*)["']/.exec(t)?.[1] ?? "";
          return;
        }
        if (inside < 0) return;
        if (l.trim() && l.search(/\S/) <= inside) {
          inside = -1;
          return;
        }
        const m = /^\s+([A-Za-z]\w*)\s*:\s*([^=#]+?)(\s*=\s*(.+))?$/.exec(l);
        if (m && l.search(/\S/) <= inside + 4 && !/^(model_config|Config)$/.test(m[1])) {
          const al = /(?:alias|env)\s*=\s*["'](\w+)["']/.exec(m[4] ?? "")?.[1];
          add(
            (al ?? prefix + m[1]).toUpperCase(),
            f,
            i + 1,
            !/Optional|None/.test(m[2]) && (!m[4] || (/Field\(\s*(\.\.\.|alias|env|\))/.test(m[4]) && !/default/.test(m[4]))),
            true,
          );
        }
      });
    }
  }
  return out;
}

export interface EnvLine {
  name: string;
  value: string;
  line: number;
}
export interface EnvFile {
  file: string;
  vars: Map<string, EnvLine>;
  issues: { line: number; text: string }[];
}
export function parseEnv(text: string, file = ".env"): EnvFile {
  const vars = new Map<string, EnvLine>(),
    issues: EnvFile["issues"] = [],
    lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i],
      at = i + 1;
    if (!l.trim() || /^\s*#/.test(l)) continue;
    const m = /^\s*(?:export\s+)?([\w.-]+)(\s*)=(\s*)(.*)$/.exec(l);
    if (!m) {
      issues.push({ line: at, text: `This line has no "=" and is ignored: ${l.trim().split(/\s/)[0].slice(0, 30)}…` });
      continue;
    }
    let v = m[4];
    const q = /^(["'`])/.exec(v)?.[1];
    if (q) {
      let end = v.indexOf(q, 1);
      while (end < 0 && i + 1 < lines.length && lines.length - i < 400) {
        v += "\n" + lines[++i];
        end = v.indexOf(q, 1);
      }
      if (end < 0) issues.push({ line: at, text: `${m[1]} starts with a quote that never ends` });
      v = v.slice(1, end < 0 ? undefined : end);
    } else {
      const c = v.search(/\s#/);
      if (c >= 0) v = v.slice(0, c);
      v = v.trim();
      if (m[2] || m[3]) issues.push({ line: at, text: `${m[1]} has a space next to "=". Docker and shell scripts read that differently` });
      if (/^[“”‘’]/.test(v)) issues.push({ line: at, text: `${m[1]} uses curly quotes, which become part of the value` });
    }
    if (vars.has(m[1])) issues.push({ line: at, text: `${m[1]} is set twice. Only one of them counts` });
    vars.set(m[1], { name: m[1], value: v, line: at });
  }
  return { file, vars, issues };
}
export const EXAMPLES = [
  ".env.example",
  ".env.sample",
  ".env.template",
  ".env.dist",
  "env.example",
  ".env.local.example",
  ".env.development.example",
  "example.env",
  "sample.env",
];
const LOCAL = [".env", ".env.local", ".env.development", ".env.development.local", ".env.dev"];
/** Values that were copied from an example and never changed. */
export const placeholder = (v: string) =>
  /^(<.*>|\[.*\]|\{.*\}|x{3,}|\*{3,}|\.{3}|change[_-]?(me|this|it).*|replace[_-]?(me|this).*|to[_-]?do|tbd|insert.*here|your[-_ ].*|.*[-_]your[-_].*|.*(your|enter)[-_ ]?(api|secret|key|token|password|id)\b.*|sk[-_](xxx.*|\.\.\.)|placeholder|secret[-_]?key[-_]?here|example)$/i.test(
    v.trim(),
  );

export interface EnvState {
  uses: EnvUse[];
  dirs: string[];
  files(dir: string): EnvFile[];
  example(dir: string): EnvFile | null;
  value(name: string, dir: string): string | undefined;
}
export function envState(p: Project): EnvState {
  const cache = new Map<string, EnvFile | null>(),
    load = (f: string) => {
      if (!cache.has(f)) {
        const t = p.text(f);
        cache.set(f, t === null || !fs.statSync(p.abs(f)).isFile() ? null : parseEnv(t, f));
      }
      return cache.get(f)!;
    };
  const files = (d: string) => [...new Set([d, ""])].flatMap((x) => LOCAL.map((n) => load(inDir(x, n)))).filter((x): x is EnvFile => !!x),
    example = (d: string) => {
      for (const x of [...new Set([d, ""])])
        for (const n of EXAMPLES) {
          const e = load(inDir(x, n));
          if (e) return e;
        }
      return null;
    };
  const uses = envUses(p),
    dirs = [
      ...new Set([
        ...uses.filter((u) => !u.test).map((u) => u.dir),
        ...p
          .named(...EXAMPLES)
          .filter((f) => !isSide(f))
          .map(dirOf),
      ]),
    ];
  // Later files win, as in Vite and Next.js.
  const value = (name: string, d: string) => {
    if (process.env[name] !== undefined) return process.env[name];
    for (const f of files(d).sort((a, b) => LOCAL.indexOf(path.basename(b.file)) - LOCAL.indexOf(path.basename(a.file))))
      if (f.vars.has(name)) return f.vars.get(name)!.value;
    if (!files(d).length)
      for (const x of dirs) for (const f of x === d ? [] : files(x)) if (f.vars.has(name)) return f.vars.get(name)!.value;
    return undefined;
  };
  return { uses, dirs, files, example, value };
}

const copy = (p: Project, from: string, to: string) => ({
  text: `Copy ${from} to ${to}, then fill in your own values`,
  safe: true,
  apply: () => {
    if (exists(p.abs(to))) return `${to} already exists`;
    fs.copyFileSync(p.abs(from), p.abs(to));
    return `Created ${to}. Open it and fill in your own values`;
  },
});
export function checkEnv(p: Project, s: EnvState): Finding[] {
  const out: Finding[] = [],
    optional = new Set(p.config.optionalEnv ?? []),
    list = (a: string[], n = 6) => a.slice(0, n).join(", ") + (a.length > n ? ` and ${a.length - n} more` : "");
  for (const dir of s.dirs) {
    const at = dir ? ` in ${dir}` : "",
      key = (k: string) => `env.${k}${dir ? `:${dir}` : ""}`,
      ex = s.example(dir),
      files = s.files(dir),
      uses = s.uses.filter((u) => u.dir === dir && !u.test && !optional.has(u.name)),
      names = [...new Set(uses.map((u) => u.name))],
      soft = new Set(uses.filter((u) => u.required).map((u) => u.name)),
      need = new Set([...uses.filter((u) => u.hard).map((u) => u.name), ...(dir ? [] : (p.config.requireEnv ?? []))]);
    const own = ex && dirOf(ex.file) === dir,
      target = inDir(dir, ".env"),
      wanted = [...new Set([...need, ...[...soft].filter((n) => ex?.vars.has(n))])];
    if (own && !files.length && wanted.some((n) => s.value(n, dir) === undefined || !need.size))
      out.push({
        id: key("file"),
        level: need.size ? "problem" : "warning",
        scope: "machine",
        title: `There is no .env file${at}`,
        detail: `${path.basename(ex.file)} lists ${ex.vars.size} settings. ${need.size ? `The program stops without ${list([...need], 4)}.` : `Parts of the program need ${list(wanted, 4)}.`}`,
        where: ex.file,
        fix: copy(p, ex.file, target),
      });
    else if (own && !files.length)
      out.push({
        id: key("file"),
        level: "info",
        scope: "machine",
        title: `There is no .env file${at}`,
        detail: `${path.basename(ex.file)} lists ${ex.vars.size} settings. The code seems to have a fallback for all of them.`,
        where: ex.file,
        fix: copy(p, ex.file, target),
      });
    const missing: string[] = [],
      blank: string[] = [],
      first = (n: string) => {
        const u =
          uses.find((x) => x.name === n && x.hard) ?? uses.find((x) => x.name === n && x.required) ?? uses.find((x) => x.name === n);
        return u ? `${u.file}:${u.line}` : undefined;
      };
    for (const n of new Set([
      ...need,
      ...(own && files.length
        ? [...ex.vars.values()].filter((v) => !optional.has(v.name) && (names.includes(v.name) || !names.length)).map((v) => v.name)
        : []),
      ...(!ex ? soft : []),
    ])) {
      const v = s.value(n, dir);
      if (v === undefined) missing.push(n);
      else if ((v === "" && need.has(n)) || placeholder(v)) blank.push(n);
    }
    const must = missing.filter((n) => need.has(n)),
      nice = missing.filter((n) => !need.has(n) && ex?.vars.has(n)),
      maybe = missing.filter((n) => !need.has(n) && !ex);
    if (must.length && !(own && !files.length))
      out.push({
        id: key("missing"),
        level: "problem",
        scope: "machine",
        title: `${must.length === 1 ? `${must[0]} isn't` : `${must.length} settings aren't`} set${at}`,
        detail: `${must.length > 1 ? `${list(must)}. ` : ""}The program stops without ${must.length > 1 ? "them" : "it"}.`,
        where: first(must[0]),
        fix: { text: `Add ${must.length > 1 ? "them" : must[0] + "=…"} to ${files.at(-1)?.file ?? target}` },
        data: { names: must },
      });
    if (maybe.length)
      out.push({
        id: key("maybe"),
        level: "warning",
        scope: "machine",
        title: `${maybe.length === 1 ? `${maybe[0]} isn't` : `${maybe.length} settings aren't`} set${at}`,
        detail: `${maybe.length > 1 ? `${list(maybe)}. ` : ""}The code reads ${maybe.length > 1 ? "them" : "it"} without a fallback, so some parts may not work.`,
        where: first(maybe[0]),
        fix: { text: `Add the ones you need to ${files.at(-1)?.file ?? target}` },
        data: { names: maybe },
      });
    if (nice.length)
      out.push({
        id: key("behind"),
        level: "warning",
        scope: "machine",
        title: `Your .env is older than ${path.basename(ex!.file)}${at}`,
        detail: `Not in your file: ${list(nice)}.`,
        where: ex!.file,
        fix: {
          text: `Add the new lines from ${ex!.file}`,
          safe: true,
          apply: () => {
            const f = p.abs(files[0].file),
              cur = fs.readFileSync(f, "utf8"),
              add = nice
                .map(
                  (n) => `${n}=${/[\s#"']/.test(ex!.vars.get(n)!.value) ? JSON.stringify(ex!.vars.get(n)!.value) : ex!.vars.get(n)!.value}`,
                )
                .join("\n");
            fs.writeFileSync(f, `${cur}${cur.endsWith("\n") || !cur ? "" : "\n"}\n# Added from ${path.basename(ex!.file)}\n${add}\n`);
            return `Added ${nice.length} settings to ${files[0].file}`;
          },
        },
        data: { names: nice },
      });
    if (blank.length)
      out.push({
        id: key("blank"),
        level: need.has(blank[0]) ? "problem" : "warning",
        scope: "machine",
        title: `${blank.length === 1 ? `${blank[0]} still has` : `${blank.length} settings still have`} an empty or example value${at}`,
        detail: blank.length > 1 ? list(blank) : undefined,
        where: files.find((f) => f.vars.has(blank[0]))?.file,
        fix: { text: "Put your real value there." },
        data: { names: blank },
      });
    if (need.size && !missing.length && !blank.length && files.length)
      out.push({
        id: key("ok"),
        level: "ok",
        scope: "machine",
        title: `All required settings are there${at}`,
        detail: `${need.size} checked`,
      });
    // Everyone else who clones the project needs to know about these.
    const undocumented = names.filter(
        (n) => !ex?.vars.has(n) && !s.uses.some((u) => u.name === n && /compose/.test(u.file) && !u.required) && (need.has(n) || !!ex),
      ),
      un = undocumented.filter((n) => need.has(n));
    if (un.length || (ex && undocumented.length))
      out.push({
        id: key("undocumented"),
        level: un.length ? "warning" : "info",
        scope: "repo",
        title: `${undocumented.length} ${undocumented.length === 1 ? "setting is" : "settings are"} used in the code but not listed in ${ex ? path.basename(ex.file) : "any example file"}${at}`,
        detail: `${list(un.length ? un : undocumented)}.`,
        where: first(un[0] ?? undocumented[0]),
        fix: { text: `wontrun env --write  (adds them to ${ex?.file ?? inDir(dir, ".env.example")})` },
        data: { names: undocumented },
      });
    if (own && names.length) {
      const words = (n: string) =>
        p.files.some(
          (f) => f !== ex.file && !/\.env|\.lock$|lock\.(json|yaml)$/.test(f) && (p.text(f)?.length ?? 0) < 5e5 && p.text(f)!?.includes(n),
        );
      const unused = [...ex.vars.keys()].filter((n) => !names.includes(n) && !GIVEN.test(n) && !words(n));
      if (unused.length)
        out.push({
          id: key("unused"),
          level: "info",
          scope: "repo",
          title: `${unused.length} ${unused.length === 1 ? "setting" : "settings"} in ${ex.file} ${unused.length === 1 ? "isn't" : "aren't"} used anywhere`,
          detail: list(unused),
          where: ex.file,
          fix: { text: "Remove them if nothing outside this project needs them." },
        });
    }
    for (const f of files.filter((f) => dirOf(f.file) === dir)) {
      for (const i of f.issues.slice(0, 5))
        out.push({ id: `env.syntax:${f.file}:${i.line}`, level: "warning", scope: "machine", title: i.text, where: `${f.file}:${i.line}` });
      const raw = p.text(f.file) ?? "";
      if (/\r\n/.test(raw) && process.platform !== "win32")
        out.push({
          id: `env.crlf:${f.file}`,
          level: "warning",
          scope: "machine",
          title: `${f.file} has Windows line endings`,
          detail: "When a shell script or Docker loads it, each value gets an invisible extra character at the end.",
          where: f.file,
          fix: {
            text: `Convert it to normal line endings`,
            safe: true,
            apply: () => {
              fs.writeFileSync(p.abs(f.file), fs.readFileSync(p.abs(f.file), "utf8").replace(/\r\n/g, "\n"));
              return `${f.file} converted`;
            },
          },
        });
    }
  }
  // Private settings in Git are worse than a project that doesn't start.
  if (p.git && which("git")) {
    const tracked = run("git", ["ls-files", "--", ".env", "*/.env", ".env.local", "*/.env.local", ".env.production", "*/.env.production"], {
      cwd: p.root,
    })
      .out.split("\n")
      .filter((f) => f && !isSide(f));
    for (const f of tracked) {
      const e = parseEnv(p.text(f) ?? "", f),
        secret = [...e.vars.values()].filter(
          (v) =>
            /(SECRET|TOKEN|PASSWORD|PRIVATE|API_?KEY|CREDENTIAL)/i.test(v.name) &&
            v.value.length > 7 &&
            !placeholder(v.value) &&
            !/^\w[\w-]*:\/\/[^@]*$|^\$|^(true|false|localhost|postgres|password|development)$/i.test(v.value),
        );
      if (secret.length)
        out.push({
          id: `env.tracked:${f}`,
          level: "problem",
          scope: "repo",
          title: `${f} is in Git and seems to contain private values`,
          detail: `${list(secret.map((x) => x.name))}. Anyone who can see the repository can read them.`,
          where: f,
          fix: { text: `git rm --cached ${f}, add it to .gitignore, and replace the values with new ones` },
        });
    }
  }
  return out;
}

/** Writes the settings the code uses into the example file, without any values from the person's own .env. */
export function writeExample(p: Project, s: EnvState): { file: string; added: string[] }[] {
  const out: { file: string; added: string[] }[] = [];
  for (const dir of s.dirs) {
    const ex = s.example(dir),
      file = ex && dirOf(ex.file) === dir ? ex.file : inDir(dir, ".env.example"),
      known = ex?.vars ?? new Map(),
      uses = s.uses.filter((u) => u.dir === dir && !u.test && !known.has(u.name)),
      names = [...new Set(uses.map((u) => u.name))].sort();
    if (!names.length) continue;
    const cur = p.text(file) ?? "",
      line = (n: string) => {
        const u = uses.find((x) => x.name === n && x.required) ?? uses.find((x) => x.name === n)!;
        return `# ${uses.some((x) => x.name === n && x.required) ? "Required" : "Optional"}. Used in ${u.file}:${u.line}\n${n}=`;
      };
    fs.writeFileSync(p.abs(file), `${cur}${cur && !cur.endsWith("\n") ? "\n" : ""}${cur ? "\n" : ""}${names.map(line).join("\n\n")}\n`);
    out.push({ file, added: names });
  }
  return out;
}
