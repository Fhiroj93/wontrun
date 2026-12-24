import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { howTo } from "./install";
import { dirOf, isSide, type Project } from "./project";
import { exists, isDir, LINUX, MAC, read, run, which, WIN, WSL } from "./sys";
import type { Finding } from "./types";

export function checkGit(p: Project): Finding[] {
  const out: Finding[] = [];
  if (!p.git) return out;
  if (!which("git"))
    return [{ id: "git.missing", level: "problem", scope: "machine", title: "Git isn't installed", fix: { text: howTo("git") } }];
  const g = (...a: string[]) => run("git", ["-c", "core.fsmonitor=false", ...a], { cwd: p.root, timeout: 20000 }),
    st = g("rev-parse", "--show-toplevel");
  if (!st.ok && /dubious ownership/.test(st.err))
    return [
      {
        id: "git.owner",
        level: "problem",
        scope: "machine",
        title: "Git refuses this folder, because another user owns it",
        detail: "Build tools that ask Git for the version will fail.",
        fix: { text: `git config --global --add safe.directory "${p.root.replace(/\\/g, "/")}"` },
      },
    ];
  if (p.has(".gitmodules")) {
    const empty = [...(p.text(".gitmodules") ?? "").matchAll(/^\s*path\s*=\s*(.+)$/gm)]
      .map((m) => m[1].trim())
      .filter((d) => {
        try {
          return !fs.readdirSync(p.abs(d)).length;
        } catch {
          return true;
        }
      });
    if (empty.length)
      out.push({
        id: "git.submodules",
        level: "problem",
        scope: "machine",
        title: `${empty.length} Git ${empty.length === 1 ? "submodule is" : "submodules are"} empty`,
        detail: `${empty.slice(0, 4).join(", ")}. A normal clone doesn't download them.`,
        where: ".gitmodules",
        fix: {
          text: "git submodule update --init --recursive",
          command: ["git", "submodule", "update", "--init", "--recursive"],
          cwd: p.root,
          safe: true,
        },
      });
  }
  const attr = p
    .named(".gitattributes")
    .map((f) => p.text(f))
    .join("\n");
  if (/filter=lfs/.test(attr)) {
    let pointer: string | null = null;
    const pats = [...attr.matchAll(/^(\S+)\s.*filter=lfs/gm)].map((m) => m[1].replace(/^\*/, "")),
      cand = p.files.filter((f) => pats.some((x) => f.endsWith(x.replace(/^.*\*/, "")))).slice(0, 200);
    for (const f of cand) {
      try {
        const s = fs.statSync(p.abs(f));
        if (s.size < 400 && /^version https:\/\/git-lfs/.test(fs.readFileSync(p.abs(f), "utf8"))) {
          pointer = f;
          break;
        }
      } catch {
        /* gone */
      }
    }
    if (pointer)
      out.push({
        id: "git.lfs",
        level: "problem",
        scope: "machine",
        title: "Large files weren't downloaded",
        detail: `${pointer} is only a small Git LFS text file, not the real one.${which("git-lfs") ? "" : " Git LFS isn't installed."}`,
        where: pointer,
        fix: which("git-lfs")
          ? { text: "git lfs pull", command: ["git", "lfs", "pull"], cwd: p.root }
          : { text: `${howTo("git-lfs")}, then: git lfs install && git lfs pull` },
      });
  }
  // Scripts with Windows line endings fail with "bad interpreter: ^M".
  const eol = g("ls-files", "--eol").out.split("\n"),
    crlf: string[] = [],
    inrepo: string[] = [];
  for (const l of eol) {
    const m = /^i\/(\S+)\s+w\/(\S+)\s+attr\/(.*?)\s*\t(.+)$/.exec(l);
    if (!m) continue;
    const [, i, w, , f] = m;
    if (
      /\.(bat|cmd|ps1)$/i.test(f) ||
      !/\.(sh|bash|zsh)$|(^|\/)(gradlew|mvnw|entrypoint|docker-entrypoint)[^/]*$|(^|\/)\.husky\/[^/.]+$/.test(f)
    )
      continue;
    if (/crlf|mixed/.test(i)) inrepo.push(f);
    else if (/crlf|mixed/.test(w)) crlf.push(f);
  }
  if (inrepo.length)
    out.push({
      id: "git.crlfrepo",
      level: "problem",
      scope: "repo",
      title: `${inrepo.length} shell ${inrepo.length === 1 ? "script has" : "scripts have"} Windows line endings`,
      detail: `${inrepo.slice(0, 3).join(", ")}. They fail on Linux, macOS and in Docker with "bad interpreter" or "not found".`,
      where: inrepo[0],
      fix: { text: 'Add "*.sh text eol=lf" to .gitattributes, then run: git add --renormalize .' },
    });
  if (crlf.length)
    out.push({
      id: "git.crlf",
      level: "warning",
      scope: "machine",
      title: `Git changed ${crlf.length} shell ${crlf.length === 1 ? "script" : "scripts"} to Windows line endings`,
      detail: `${crlf.slice(0, 3).join(", ")}. They break when Docker or WSL runs them.`,
      where: crlf[0],
      fix: {
        text: 'Add "*.sh text eol=lf" to .gitattributes, then run: git rm --cached -r . && git reset --hard  (commit your work first)',
      },
    });
  const lower = new Map<string, string>(),
    clash: string[] = [];
  for (const f of p.files) {
    const k = f.toLowerCase(),
      o = lower.get(k);
    if (o && o !== f) clash.push(`${o} and ${path.basename(f)}`);
    lower.set(k, f);
  }
  if (clash.length)
    out.push({
      id: "git.case",
      level: "warning",
      scope: "repo",
      title: "Two files have names that differ only in capital letters",
      detail: `${clash[0]}. On Windows and macOS one of them overwrites the other.`,
      fix: { text: "Rename one of them." },
    });
  const bad = p.files.find((f) => /(^|\/)(con|prn|aux|nul|com\d|lpt\d)(\.|\/|$)|[<>:"|?*]|[ .]$/i.test(f));
  if (bad)
    out.push({
      id: "git.winname",
      level: "warning",
      scope: "repo",
      title: `${bad} can't exist on Windows`,
      detail: "Cloning there fails, because the name isn't allowed.",
      where: bad,
      fix: { text: "Rename it." },
    });
  const conflict = p.files
    .filter((f) => /\.(m?[jt]sx?|py|go|rs|rb|php|java|json|ya?ml|toml|css|html|cs|kt)$/.test(f))
    .find((f) => {
      const t = p.text(f);
      return !!t && t.length < 2e6 && /^<{7} \S/m.test(t) && /^>{7} \S/m.test(t) && /^={7}$/m.test(t);
    });
  if (conflict && !isSide(conflict))
    out.push({
      id: "git.conflict",
      level: "problem",
      scope: "repo",
      title: `${conflict} still has merge conflict markers`,
      where: `${conflict}:${p.line(conflict, /^<{7} /m)}`,
      fix: { text: "Open the file, choose the right version and delete the <<<<<<<, ======= and >>>>>>> lines." },
    });
  const lock = p.abs(".git/index.lock");
  try {
    if (Date.now() - fs.statSync(lock).mtimeMs > 600_000)
      out.push({
        id: "git.lock",
        level: "warning",
        scope: "machine",
        title: "An old Git lock file blocks new commits",
        detail: "Git probably crashed. The file is more than ten minutes old.",
        fix: { text: WIN ? "del .git\\index.lock" : "rm .git/index.lock" },
      });
  } catch {
    /* none */
  }
  if (isDir(p.abs(".husky")) && p.has("package.json") && isDir(p.abs("node_modules"))) {
    const h = g("config", "--get", "core.hooksPath").out;
    if (!h)
      out.push({
        id: "git.hooks",
        level: "info",
        scope: "machine",
        title: "The project's Git hooks aren't active",
        detail: "Checks before a commit won't run here.",
        where: ".husky",
        fix: { text: "npx husky" },
      });
  }
  return out;
}

const TOOLS = [
  "docker",
  "docker-compose",
  "make",
  "cmake",
  "ffmpeg",
  "psql",
  "pg_dump",
  "createdb",
  "mysql",
  "redis-cli",
  "sqlite3",
  "jq",
  "curl",
  "wget",
  "unzip",
  "zip",
  "openssl",
  "gh",
  "aws",
  "gcloud",
  "az",
  "kubectl",
  "helm",
  "terraform",
  "stripe",
  "supabase",
  "firebase",
  "ngrok",
  "protoc",
  "convert",
  "magick",
  "pandoc",
  "tesseract",
  "pdftotext",
  "rsync",
  "just",
  "task",
  "watchman",
  "uv",
  "go",
  "cargo",
  "python3",
  "ruby",
  "php",
  "java",
  "mvn",
  "gradle",
  "deno",
  "bun",
  "pnpm",
  "yarn",
  "composer",
];
/** Splits a shell line into the programs it starts. */
export function programs(cmd: string): string[] {
  return cmd
    .replace(/\$\([^)]*\)|`[^`]*`/g, (m) => ` ; ${m.replace(/^\$\(|^`|[)`]$/g, "")} ; `)
    .replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, "Q")
    .split(/&&|\|\||[;|&\n]/)
    .map((c) => {
      const w = c
        .trim()
        .replace(/^[({@!-]+\s*/, "")
        .split(/\s+/);
      let i = 0;
      while (/^\w+=/.test(w[i] ?? "") || /^(sudo|env|exec|time|nohup|then|do|else|if|while|cross-env|dotenv|--)$/.test(w[i] ?? "")) i++;
      return w[i] ?? "";
    })
    .filter((x) => /^[\w.+-]+$/.test(x));
}
export function usedTools(p: Project): Map<string, string> {
  const m = new Map<string, string>(),
    add = (cmd: string, src: string) => {
      for (const t of programs(cmd)) if (TOOLS.includes(t) && !m.has(t)) m.set(t, src);
    };
  for (const f of p.named("package.json")) {
    if (isSide(f)) continue;
    const pkg = p.json<any>(f),
      dev = { ...pkg?.dependencies, ...pkg?.devDependencies };
    for (const [n, c] of Object.entries<string>(pkg?.scripts ?? {}))
      if (typeof c === "string" && !/^(release|deploy|publish|ci|prepublish)/.test(n))
        for (const t of programs(c)) if (TOOLS.includes(t) && !m.has(t) && !dev[t]) m.set(t, `${f} ("${n}")`);
  }
  for (const f of p.named("Makefile", "makefile", "GNUmakefile")) {
    if (isSide(f)) continue;
    m.set("make", m.get("make") ?? f);
    let target = "";
    for (const l of (p.text(f) ?? "").split("\n")) {
      const t = /^([\w.-]+)\s*:(?!=)/.exec(l);
      if (t) target = t[1];
      if (l.startsWith("\t") && !/^(release|deploy|publish|ci|push)/.test(target)) add(l, `${f} (${target})`);
    }
  }
  if (p.has("justfile") || p.has("Justfile")) m.set("just", "justfile");
  if (p.has("Taskfile.yml") || p.has("Taskfile.yaml")) m.set("task", "Taskfile.yml");
  for (const f of p.named("Procfile", "Procfile.dev")) for (const l of (p.text(f) ?? "").split("\n")) add(l.replace(/^\w+:\s*/, ""), f);
  return m;
}
export function checkTools(p: Project, skip: Set<string>): Finding[] {
  const out: Finding[] = [],
    name: Record<string, string> = { uv: "uv", convert: "ImageMagick", magick: "ImageMagick" };
  for (const [t, src] of usedTools(p)) {
    if (
      skip.has(t) ||
      which(t) ||
      (t === "python3" && which("python")) ||
      (t === "convert" && which("magick")) ||
      (t === "docker-compose" && run("docker", ["compose", "version"]).ok)
    )
      continue;
    const how = howTo(t);
    out.push({
      id: `tool.${t}`,
      level: /docker/.test(t) ? "info" : "warning",
      scope: "machine",
      title: `${name[t] ?? t} isn't installed`,
      detail: "A script in the project calls it.",
      where: src,
      ...(how ? { fix: { text: how } } : {}),
    });
  }
  for (const [t, v] of Object.entries(p.config.tools ?? {}))
    if (!which(t) && !skip.has(t))
      out.push({
        id: `tool.${t}`,
        level: "problem",
        scope: "machine",
        title: `${t} isn't installed`,
        where: ".wontrun.json",
        fix: { text: (typeof v === "object" && v.install) || howTo(t) || `Install ${t}` },
      });
  for (const f of p.config.files ?? [])
    if (!p.has(f))
      out.push({
        id: `file.${f}`,
        level: "problem",
        scope: "machine",
        title: `${f} is missing`,
        detail: "The project says it needs this file.",
        where: ".wontrun.json",
      });
  // Commands that only exist in one kind of terminal.
  for (const f of p.named("package.json")) {
    if (isSide(f)) continue;
    const sc = p.json<any>(f)?.scripts ?? {},
      bad: string[] = [],
      why = new Set<string>();
    for (const [n, c] of Object.entries<string>(sc)) {
      if (typeof c !== "string") continue;
      if (/(^|&&\s*|;\s*)[A-Z_][A-Z0-9_]*=\S*\s+\S/.test(c) && !/cross-env|bash -c|sh -c/.test(c)) {
        bad.push(n);
        why.add("NAME=value before a command");
      } else if (programs(c).some((x) => /^(rm|cp|mv|export|source|touch|chmod|cat|grep|sed)$/.test(x))) {
        bad.push(n);
        why.add("rm, cp or similar");
      } else if (/(^|\s)'[^']*'/.test(c) && !/bash -c|sh -c/.test(c)) {
        bad.push(n);
        why.add("single quotes");
      }
    }
    if (bad.length)
      out.push({
        id: `script.windows${dirOf(f) ? ":" + dirOf(f) : ""}`,
        level: WIN ? "warning" : "info",
        scope: "repo",
        title: `${bad.length} npm ${bad.length === 1 ? "script doesn't" : "scripts don't"} work in the normal Windows terminal`,
        detail: `${bad.slice(0, 5).join(", ")}, because of ${[...why].join(" and ")}.`,
        where: f,
        fix: {
          text: WIN
            ? 'Run once: npm config set script-shell "C:\\\\Program Files\\\\Git\\\\bin\\\\bash.exe"'
            : "Use cross-env for variables, and rimraf or shx for file commands.",
        },
      });
  }
  return out;
}

export function checkMachine(p: Project): Finding[] {
  const out: Finding[] = [],
    js = p.named("package.json").length > 0;
  try {
    const s = fs.statfsSync(p.root),
      free = (s.bavail * s.bsize) / 1e9;
    if (free < 2)
      out.push({
        id: "machine.disk",
        level: free < 0.5 ? "problem" : "warning",
        scope: "machine",
        title: `Only ${free.toFixed(1)} GB of disk space is left`,
        detail: "Installs, builds and Docker fail in confusing ways when the disk is full.",
        fix: { text: "Free some space. Docker and package caches are often the largest: docker system prune, npm cache clean --force" },
      });
  } catch {
    /* not supported */
  }
  if (LINUX && js) {
    const w = Number(read("/proc/sys/fs/inotify/max_user_watches")?.trim());
    if (w && w < 60000 && p.files.length > 1500)
      out.push({
        id: "machine.watches",
        level: "warning",
        scope: "machine",
        title: "Linux may run out of file watchers",
        detail: `The limit is ${w}. Dev servers then stop with "ENOSPC: System limit for number of file watchers reached".`,
        fix: { text: "echo fs.inotify.max_user_watches=524288 | sudo tee -a /etc/sysctl.conf && sudo sysctl -p" },
      });
  }
  if (WSL && /^\/mnt\/[a-z]\//.test(p.root))
    out.push({
      id: "machine.wslmount",
      level: "warning",
      scope: "machine",
      title: "The project is on the Windows drive, but you are working in WSL",
      detail: "Everything is much slower there, and dev servers don't notice changed files.",
      fix: { text: `Clone it inside Linux, for example: cd ~ && git clone …` },
    });
  if (/onedrive|dropbox|google ?drive|icloud|com~apple~clouddocs/i.test(p.root))
    out.push({
      id: "machine.sync",
      level: "warning",
      scope: "machine",
      title: "The project is in a folder that is synced to the cloud",
      detail: "Sync programs lock files while packages are being installed. That causes EPERM and EBUSY errors.",
      fix: { text: `Move it to a normal folder, for example ${WIN ? "C:\\code" : "~/code"}` },
    });
  const odd = /[#%?!&]|[^\x20-\x7e]/.exec(p.root)?.[0];
  if (odd && js)
    out.push({
      id: "machine.path",
      level: "warning",
      scope: "machine",
      title: `The folder's path contains "${odd}"`,
      detail: "Some build tools can't handle that and report files as missing.",
      fix: { text: "Use a path with plain letters, numbers and dashes." },
    });
  if (WIN && js && p.root.length > 90) {
    const r = run("reg", ["query", "HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem", "/v", "LongPathsEnabled"]);
    if (!/0x1/.test(r.out))
      out.push({
        id: "machine.longpath",
        level: "warning",
        scope: "machine",
        title: "The path is long, and Windows is limited to 260 characters",
        fix: { text: "Move the project to a shorter path such as C:\\code, or turn on long paths in Windows." },
      });
  }
  if (MAC && process.arch === "x64" && run("sysctl", ["-n", "sysctl.proc_translated"]).out === "1")
    out.push({
      id: "machine.rosetta",
      level: "warning",
      scope: "machine",
      title: "Node.js runs in Intel mode on an Apple Silicon Mac",
      detail: "It is slower, and native packages are installed for the wrong processor.",
      fix: { text: "Install the arm64 version of Node.js, and turn off Rosetta for your terminal." },
    });
  if (!WIN && process.getuid && process.getuid() !== 0) {
    for (const d of ["node_modules", ".venv", "vendor", "target", ".next"]) {
      try {
        if (fs.statSync(p.abs(d)).uid === 0) {
          out.push({
            id: `machine.root:${d}`,
            level: "problem",
            scope: "machine",
            title: `${d} belongs to the administrator (root)`,
            detail: "You can't change it, so installs stop with EACCES. This happens after using sudo or Docker.",
            where: d,
            fix: { text: `sudo chown -R $(id -u):$(id -g) ${d}` },
          });
        }
      } catch {
        /* none */
      }
    }
    try {
      if (js && fs.statSync(path.join(os.homedir(), ".npm")).uid === 0)
        out.push({
          id: "machine.npmcache",
          level: "warning",
          scope: "machine",
          title: "npm's cache belongs to the administrator (root)",
          fix: { text: `sudo chown -R $(id -u):$(id -g) ~/.npm` },
        });
    } catch {
      /* none */
    }
  }
  if (js) {
    const proxy = process.env.NODE_EXTRA_CA_CERTS;
    if (proxy && !exists(proxy))
      out.push({
        id: "machine.cacert",
        level: "warning",
        scope: "machine",
        title: "NODE_EXTRA_CA_CERTS points to a file that doesn't exist",
        detail: proxy,
      });
    if (process.env.NODE_ENV === "production" && p.has("package.json"))
      out.push({
        id: "machine.nodeenv",
        level: "warning",
        scope: "machine",
        title: "NODE_ENV is set to production in this terminal",
        detail: "npm then leaves out development packages, so tools such as vite or tsc are missing.",
        fix: { text: WIN ? "set NODE_ENV=" : "unset NODE_ENV" },
      });
  }
  return out;
}
