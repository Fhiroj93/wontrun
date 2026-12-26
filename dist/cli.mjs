#!/usr/bin/env node
import{createRequire as __r}from'node:module';const require=__r(import.meta.url);
var __create = Object.create;
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __getProtoOf = Object.getPrototypeOf;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __require = /* @__PURE__ */ ((x) => typeof require !== "undefined" ? require : typeof Proxy !== "undefined" ? new Proxy(x, {
  get: (a, b) => (typeof require !== "undefined" ? require : a)[b]
}) : x)(function(x) {
  if (typeof require !== "undefined") return require.apply(this, arguments);
  throw Error('Dynamic require of "' + x + '" is not supported');
});
var __esm = (fn, res, err) => function __init() {
  if (err) throw err[0];
  try {
    return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
  } catch (e) {
    throw err = [e], e;
  }
};
var __commonJS = (cb, mod) => function __require2() {
  try {
    return mod || (0, cb[__getOwnPropNames(cb)[0]])((mod = { exports: {} }).exports, mod), mod.exports;
  } catch (e) {
    throw mod = 0, e;
  }
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from2, except, desc) => {
  if (from2 && typeof from2 === "object" || typeof from2 === "function") {
    for (let key of __getOwnPropNames(from2))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from2[key], enumerable: !(desc = __getOwnPropDesc(from2, key)) || desc.enumerable });
  }
  return to;
};
var __toESM = (mod, isNodeMode, target) => (target = mod != null ? __create(__getProtoOf(mod)) : {}, __copyProps(
  // If the importer is in node compatibility mode or this is not an ESM
  // file that has been converted to a CommonJS file using a Babel-
  // compatible transform (i.e. "__esModule" has not been set), then set
  // "default" to the CommonJS "module.exports" for node compatibility.
  isNodeMode || !mod || !mod.__esModule ? __defProp(target, "default", { value: mod, enumerable: true }) : target,
  mod
));

// src/sys.ts
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
function which(name) {
  if (found.has(name)) return found.get(name);
  const exts = WIN ? path.extname(name) ? [""] : (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").map((e) => e.toLowerCase()) : [""];
  let hit = null;
  outer: for (const raw of (process.env.PATH ?? process.env.Path ?? "").split(path.delimiter)) {
    const dir = raw.replace(/^"|"$/g, "");
    if (!dir || !path.isAbsolute(dir) || /[\\/]node_modules[\\/]\.bin$/.test(dir) || /[\\/]_npx[\\/]/.test(dir) || ignored.some((i) => dir === i || dir.startsWith(i + path.sep)))
      continue;
    for (const e of exts) {
      const p = path.join(dir, name + e);
      try {
        if (!fs.statSync(p).isFile()) continue;
        if (!WIN) fs.accessSync(p, fs.constants.X_OK);
        hit = p;
        break outer;
      } catch {
      }
    }
  }
  if (WIN && hit && /WindowsApps/i.test(hit) && /^python/i.test(name)) {
    try {
      if (fs.lstatSync(hit).size === 0) hit = null;
    } catch {
      hit = null;
    }
  }
  found.set(name, hit);
  return hit;
}
function launch(bin, args) {
  return WIN && /\.(cmd|bat)$/i.test(bin) ? { file: process.env.ComSpec ?? "cmd.exe", args: ["/d", "/s", "/c", `"${[bin, ...args].map(quote).join(" ")}"`], verbatim: true } : { file: bin, args, verbatim: false };
}
async function ahead(commands) {
  early.clear();
  await Promise.all(
    commands.map(async ([name, args, timeout]) => {
      const bin = path.isAbsolute(name) ? name : which(name);
      if (bin) early.set([bin, ...args].join("\0"), await runAsync(bin, args, timeout ?? 15e3));
    })
  );
}
function run(name, args, o = {}) {
  const bin = path.isAbsolute(name) ? name : which(name);
  if (!bin) return { ok: false, out: "", err: "not found", code: null };
  const known = o.cwd || o.env ? void 0 : early.get([bin, ...args].join("\0"));
  if (known) return known;
  const l = launch(bin, args), r = spawnSync(l.file, l.args, {
    cwd: o.cwd ?? NEUTRAL,
    timeout: o.timeout ?? 8e3,
    encoding: "utf8",
    windowsHide: true,
    windowsVerbatimArguments: l.verbatim,
    stdio: ["ignore", "pipe", "pipe"],
    maxBuffer: 32e6,
    env: { ...process.env, ...QUIET, ...o.env }
  });
  return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() || (r.error?.message ?? ""), code: r.status };
}
function runAsync(name, args, timeout = 8e3, cwd = NEUTRAL) {
  const bin = path.isAbsolute(name) ? name : which(name);
  if (!bin) return Promise.resolve({ ok: false, out: "", err: "not found", code: null });
  return new Promise((done) => {
    const l = launch(bin, args);
    let out = "", err = "", over = false;
    const end = (code) => {
      if (over) return;
      over = true;
      clearTimeout(t);
      done({ ok: code === 0, out: out.trim(), err: err.trim(), code });
    };
    const p = spawn(l.file, l.args, {
      cwd,
      windowsHide: true,
      windowsVerbatimArguments: l.verbatim,
      stdio: ["ignore", "pipe", "pipe"],
      env: { ...process.env, ...QUIET }
    }), t = setTimeout(() => {
      p.kill("SIGKILL");
      err += " timed out";
      end(null);
    }, timeout);
    p.stdout.on("data", (d) => out += d);
    p.stderr.on("data", (d) => err += d);
    p.on("error", (e) => {
      err += e.message;
      end(null);
    });
    p.on("close", end);
  });
}
function holderOf(port) {
  if (WIN) {
    const r = run("netstat", ["-ano", "-p", "TCP"]), m = r.out.split(/\r?\n/).map((l2) => l2.trim().split(/\s+/)).find((c2) => c2[0] === "TCP" && c2[1]?.endsWith(":" + port) && /LISTEN|ABH/i.test(c2[3] ?? "")), pid2 = Number(m?.[4]);
    if (!pid2) return null;
    const t = run("tasklist", ["/FI", `PID eq ${pid2}`, "/FO", "CSV", "/NH"]).out;
    return { pid: pid2, name: /^"([^"]+)"/.exec(t)?.[1] ?? "unknown program" };
  }
  const l = which("lsof") ? run("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fpc"]).out : "";
  let pid = Number(/^p(\d+)/m.exec(l)?.[1]), name = /^c(.+)/m.exec(l)?.[1] ?? "";
  if (!pid && which("ss")) {
    const m = /users:\(\("([^"]+)",pid=(\d+)/.exec(run("ss", ["-ltnpH", `sport = :${port}`]).out);
    if (m) {
      name = m[1];
      pid = Number(m[2]);
    }
  }
  if (!pid) return null;
  const command = run("ps", ["-o", "command=", "-p", String(pid)]).out.slice(0, 160);
  return { pid, name, ...command ? { command } : {} };
}
var WIN, MAC, LINUX, WSL, NEUTRAL, QUIET, ignored, ignoreBinsIn, found, quote, early, read, exists, isDir, list, json, listening, openPort, tidyPath;
var init_sys = __esm({
  "src/sys.ts"() {
    "use strict";
    WIN = process.platform === "win32";
    MAC = process.platform === "darwin";
    LINUX = process.platform === "linux";
    WSL = LINUX && /microsoft/i.test(os.release());
    NEUTRAL = os.homedir() || os.tmpdir();
    QUIET = {
      COREPACK_ENABLE_DOWNLOAD_PROMPT: "0",
      COREPACK_ENABLE_PROJECT_SPEC: "0",
      RUSTUP_AUTO_INSTALL: "0",
      GOTOOLCHAIN: "local",
      DOTNET_CLI_TELEMETRY_OPTOUT: "1",
      DOTNET_NOLOGO: "1",
      NO_COLOR: "1",
      NO_UPDATE_NOTIFIER: "1",
      PYTHONDONTWRITEBYTECODE: "1"
    };
    ignored = [];
    ignoreBinsIn = (dirs) => {
      ignored = dirs.map((d) => path.resolve(d));
      found.clear();
    };
    found = /* @__PURE__ */ new Map();
    quote = (a) => /^[\w./:=@%+,-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`;
    early = /* @__PURE__ */ new Map();
    read = (p, max = 4e6) => {
      try {
        const s = fs.statSync(p);
        return s.isFile() && s.size <= max ? fs.readFileSync(p, "utf8").replace(/^\uFEFF/, "") : null;
      } catch {
        return null;
      }
    };
    exists = (p) => {
      try {
        fs.accessSync(p);
        return true;
      } catch {
        return false;
      }
    };
    isDir = (p) => {
      try {
        return fs.statSync(p).isDirectory();
      } catch {
        return false;
      }
    };
    list = (p) => {
      try {
        return fs.readdirSync(p);
      } catch {
        return [];
      }
    };
    json = (p) => {
      const t = read(p, 64e6);
      if (t === null) return null;
      try {
        return JSON.parse(t);
      } catch {
        return null;
      }
    };
    listening = (port, host = "127.0.0.1", timeout = 700) => new Promise((done) => {
      const s = net.connect({ port, host });
      const end = (v) => {
        s.destroy();
        done(v);
      };
      s.setTimeout(timeout, () => end(false));
      s.once("connect", () => end(true));
      s.once("error", () => end(false));
    });
    openPort = async (port) => await listening(port) || await listening(port, "::1");
    tidyPath = (p) => {
      const h = os.homedir();
      return h && p.startsWith(h) ? "~" + p.slice(h.length) : p;
    };
  }
});

// src/install.ts
function howTo(tool) {
  const k = alias[tool] ?? tool, p = P[k];
  if (p) {
    if (MAC && p[0]) return `brew install ${p[0]}`;
    if (WIN && p[1]) return `winget install ${p[1]}`;
    if (LINUX) {
      const i = which("apt-get") ? 2 : which("dnf") ? 3 : which("pacman") ? 4 : which("apk") ? 5 : 2, c2 = ["", "", "sudo apt install", "sudo dnf install", "sudo pacman -S", "sudo apk add"][i];
      if (p[i]) return `${c2} ${p[i]}`;
    }
  }
  return LINK[k] ?? "";
}
function switchTo(tool, v) {
  const major2 = v.split(".")[0], two2 = v.split(".").slice(0, 2).join("."), mise = which("mise"), asdf = which("asdf");
  if (mise) return `mise use ${tool === "nodejs" ? "node" : tool}@${v}`;
  const h = process.env;
  switch (tool) {
    case "node":
      return which("fnm") ? `fnm use --install-if-missing ${v}` : which("volta") ? `volta install node@${v}` : h.NVM_DIR || WIN && h.NVM_HOME ? WIN ? `nvm install ${v} && nvm use ${v}` : `nvm install ${v}` : asdf ? `asdf install nodejs ${v}` : WIN ? `winget install OpenJS.NodeJS${+major2 % 2 ? "" : ".LTS"}` : MAC && which("brew") ? `brew install node@${major2}` : `https://nodejs.org/en/download (choose v${major2}), or install fnm and run: fnm use ${v}`;
    case "python":
      return which("uv") ? `uv python install ${two2}` : which("pyenv") ? `pyenv install ${two2}` : MAC ? `brew install python@${two2}` : WIN ? `winget install Python.Python.${two2}` : which("apt-get") ? `sudo apt install python${two2} python${two2}-venv` : which("dnf") ? `sudo dnf install python${two2}` : "https://www.python.org/downloads/";
    case "java":
      return h.SDKMAN_DIR ? `sdk install java ${major2}-tem` : MAC ? `brew install --cask temurin@${major2}` : WIN ? `winget install EclipseAdoptium.Temurin.${major2}.JDK` : which("apt-get") ? `sudo apt install openjdk-${major2}-jdk` : which("dnf") ? `sudo dnf install java-${major2}-openjdk-devel` : `https://adoptium.net/temurin/releases/?version=${major2}`;
    case "ruby":
      return which("rbenv") ? `rbenv install ${v}` : which("rvm") ? `rvm install ${v}` : howTo("ruby");
    case "rust":
      return which("rustup") ? `rustup toolchain install ${v || "stable"}` : WIN ? "winget install Rustlang.Rustup" : "https://rustup.rs";
    case "go":
      return `https://go.dev/dl/ (choose ${v})`;
    case "dotnet":
      return WIN ? `winget install Microsoft.DotNet.SDK.${major2}` : MAC ? "brew install --cask dotnet-sdk" : `https://dotnet.microsoft.com/download/dotnet/${major2}.0`;
    default:
      return howTo(tool);
  }
}
var P, LINK, alias;
var init_install = __esm({
  "src/install.ts"() {
    "use strict";
    init_sys();
    P = {
      git: ["git", "Git.Git", "git", "git", "git", "git"],
      jq: ["jq", "jqlang.jq", "jq", "jq", "jq", "jq"],
      ffmpeg: ["ffmpeg", "Gyan.FFmpeg", "ffmpeg", "ffmpeg-free", "ffmpeg", "ffmpeg"],
      make: ["make", "ezwinports.make", "make", "make", "make", "make"],
      cmake: ["cmake", "Kitware.CMake", "cmake", "cmake", "cmake", "cmake"],
      curl: ["curl", "cURL.cURL", "curl", "curl", "curl", "curl"],
      wget: ["wget", "JernejSimoncic.Wget", "wget", "wget2", "wget", "wget"],
      unzip: ["unzip", "GnuWin32.UnZip", "unzip", "unzip", "unzip", "unzip"],
      openssl: ["openssl", "ShiningLight.OpenSSL.Light", "openssl", "openssl", "openssl", "openssl"],
      psql: ["libpq", "PostgreSQL.PostgreSQL.17", "postgresql-client", "postgresql", "postgresql", "postgresql-client"],
      pg_config: ["libpq", "PostgreSQL.PostgreSQL.17", "libpq-dev", "libpq-devel", "postgresql-libs", "postgresql-dev"],
      mysql: ["mysql-client", "Oracle.MySQL", "default-mysql-client", "mysql", "mariadb-clients", "mysql-client"],
      mysql_config: ["mysql-client pkg-config", "", "default-libmysqlclient-dev pkg-config", "mysql-devel", "mariadb-libs", "mariadb-dev"],
      "redis-cli": ["redis", "", "redis-tools", "redis", "redis", "redis"],
      sqlite3: ["sqlite", "SQLite.SQLite", "sqlite3", "sqlite", "sqlite", "sqlite"],
      gh: ["gh", "GitHub.cli", "gh", "gh", "github-cli", "github-cli"],
      docker: ["--cask docker", "Docker.DockerDesktop", "docker.io docker-compose-v2", "docker", "docker", "docker"],
      protoc: ["protobuf", "Google.Protobuf", "protobuf-compiler", "protobuf-compiler", "protobuf", "protobuf"],
      magick: ["imagemagick", "ImageMagick.ImageMagick", "imagemagick", "ImageMagick", "imagemagick", "imagemagick"],
      pandoc: ["pandoc", "JohnMacFarlane.Pandoc", "pandoc", "pandoc", "pandoc", "pandoc"],
      "git-lfs": ["git-lfs", "GitHub.GitLFS", "git-lfs", "git-lfs", "git-lfs", "git-lfs"],
      just: ["just", "Casey.Just", "just", "just", "just", "just"],
      task: ["go-task", "Task.Task", "", "", "go-task", "go-task"],
      kubectl: ["kubectl", "Kubernetes.kubectl", "", "", "kubectl", "kubectl"],
      helm: ["helm", "Helm.Helm", "", "helm", "helm", "helm"],
      terraform: ["hashicorp/tap/terraform", "Hashicorp.Terraform", "", "", "terraform", ""],
      aws: ["awscli", "Amazon.AWSCLI", "awscli", "awscli2", "aws-cli", "aws-cli"],
      gcloud: ["--cask google-cloud-sdk", "Google.CloudSDK", "", "", "", ""],
      az: ["azure-cli", "Microsoft.AzureCLI", "", "azure-cli", "azure-cli", ""],
      stripe: ["stripe/stripe-cli/stripe", "Stripe.StripeCli", "", "", "", ""],
      ngrok: ["ngrok", "Ngrok.Ngrok", "", "", "", ""],
      gcc: ["gcc", "", "build-essential", "gcc-c++ make", "base-devel", "build-base"],
      watchman: ["watchman", "", "watchman", "", "", ""],
      pkg_config: ["pkg-config", "", "pkg-config", "pkgconf", "pkgconf", "pkgconf"],
      graphviz: ["graphviz", "Graphviz.Graphviz", "graphviz", "graphviz", "graphviz", "graphviz"],
      tesseract: ["tesseract", "UB-Mannheim.TesseractOCR", "tesseract-ocr", "tesseract", "tesseract", "tesseract-ocr"],
      pdftotext: ["poppler", "oschwartz10612.Poppler", "poppler-utils", "poppler-utils", "poppler", "poppler-utils"],
      rsync: ["rsync", "", "rsync", "rsync", "rsync", "rsync"],
      zip: ["zip", "GnuWin32.Zip", "zip", "zip", "zip", "zip"],
      go: ["go", "GoLang.Go", "golang-go", "golang", "go", "go"],
      ruby: ["ruby", "RubyInstallerTeam.RubyWithDevKit.3.4", "ruby-full", "ruby", "ruby", "ruby"],
      php: ["php", "PHP.PHP.8.4", "php-cli", "php-cli", "php", "php"],
      composer: ["composer", "", "composer", "composer", "composer", "composer"],
      mvn: ["maven", "Apache.Maven", "maven", "maven", "maven", "maven"],
      gradle: ["gradle", "Gradle.Gradle", "gradle", "gradle", "gradle", "gradle"],
      deno: ["deno", "DenoLand.Deno", "", "", "deno", "deno"],
      bun: ["oven-sh/bun/bun", "Oven-sh.Bun", "", "", "", ""],
      uv: ["uv", "astral-sh.uv", "", "uv", "uv", "uv"],
      elixir: ["elixir", "Elixir.Elixir", "elixir", "elixir", "elixir", "elixir"],
      flutter: ["--cask flutter", "Google.Flutter", "", "", "", ""]
    };
    LINK = {
      task: "https://taskfile.dev/installation/",
      kubectl: "https://kubernetes.io/docs/tasks/tools/",
      helm: "https://helm.sh/docs/intro/install/",
      terraform: "https://developer.hashicorp.com/terraform/install",
      gcloud: "https://cloud.google.com/sdk/docs/install",
      az: "https://learn.microsoft.com/cli/azure/install-azure-cli",
      stripe: "https://docs.stripe.com/stripe-cli",
      ngrok: "https://ngrok.com/download",
      deno: "https://deno.com",
      bun: "https://bun.sh",
      uv: "https://docs.astral.sh/uv/",
      flutter: "https://docs.flutter.dev/get-started/install",
      composer: "https://getcomposer.org/download/",
      supabase: "https://supabase.com/docs/guides/cli",
      firebase: "https://firebase.google.com/docs/cli"
    };
    alias = {
      convert: "magick",
      identify: "magick",
      "docker-compose": "docker",
      "g++": "gcc",
      cc: "gcc",
      dot: "graphviz",
      "pkg-config": "pkg_config",
      mysqldump: "mysql",
      pg_dump: "psql",
      createdb: "psql",
      pg_restore: "psql"
    };
  }
});

// node_modules/smol-toml/dist/error.js
function getLineColFromPtr(string, ptr) {
  let lines = string.slice(0, ptr).split(/\r?\n/);
  return [lines.length, lines.pop().length + 1];
}
function makeCodeBlock(string, line, column) {
  let lines = string.split(/\r?\n/);
  let codeblock = "";
  let numberLen = (Math.log10(line + 1) | 0) + 1;
  for (let i = line - 1; i <= line + 1; i++) {
    let l = lines[i - 1];
    if (!l)
      continue;
    codeblock += i.toString().padEnd(numberLen, " ");
    codeblock += ":  ";
    codeblock += l;
    codeblock += "\n";
    if (i === line) {
      codeblock += " ".repeat(numberLen + column + 2);
      codeblock += "^\n";
    }
  }
  return codeblock;
}
var TomlError;
var init_error = __esm({
  "node_modules/smol-toml/dist/error.js"() {
    TomlError = class _TomlError extends Error {
      line;
      column;
      codeblock;
      constructor(message, options) {
        const [line, column] = getLineColFromPtr(options.toml, options.ptr);
        const codeblock = makeCodeBlock(options.toml, line, column);
        super(`Invalid TOML document: ${message}

${codeblock}`, options);
        this.line = line;
        this.column = column;
        this.codeblock = codeblock;
      }
      /** @internal */
      static x(message, ctx, ptr) {
        throw new _TomlError(message, { toml: ctx.s, ptr: ptr ?? ctx.p });
      }
    };
  }
});

// node_modules/smol-toml/dist/primitive.js
function parseString(ctx) {
  let startPtr = ctx.p;
  let c2 = ctx.s.charCodeAt(ctx.p++);
  let first = c2;
  let isLiteral = c2 === 39;
  let isMultiline = c2 === ctx.s.charCodeAt(ctx.p) && c2 === ctx.s.charCodeAt(ctx.p + 1);
  if (isMultiline) {
    if ((c2 = ctx.s.charCodeAt(ctx.p += 2)) === 10)
      ctx.p++;
    else if (c2 === 13 && ctx.s.charCodeAt(ctx.p + 1) === 10)
      ctx.p += 2;
  }
  let parsed = "";
  let sliceStart = ctx.p;
  let state = 0;
  for (; ctx.p < ctx.s.length; ctx.p++) {
    c2 = ctx.s.charCodeAt(ctx.p);
    if (isMultiline && (c2 === 10 || c2 === 13 && ctx.s.charCodeAt(ctx.p + 1) === 10)) {
      state = state && 3;
    } else if (c2 < 32 && c2 !== 9 || c2 === 127) {
      TomlError.x("control characters are not allowed in strings", ctx);
    } else if ((!state || state === 3) && c2 === first && (!isMultiline || ctx.s.charCodeAt(ctx.p + 1) === first && ctx.s.charCodeAt(ctx.p + 2) === first)) {
      if (isMultiline) {
        if (ctx.s.charCodeAt(ctx.p + 3) === first)
          ctx.p++;
        if (ctx.s.charCodeAt(ctx.p + 3) === first)
          ctx.p++;
      }
      if (!state) {
        let s = ctx.s.slice(sliceStart, ctx.p);
        parsed = parsed ? parsed + s : s;
      }
      ctx.p += isMultiline ? 3 : 1;
      return parsed;
    } else if (!state) {
      if (!isLiteral && c2 === 92) {
        parsed += ctx.s.slice(sliceStart, sliceStart = ctx.p);
        state = 1;
      }
    } else if (state === 1) {
      if (c2 === 120 || c2 === 117 || c2 === 85) {
        let errPtr = ctx.p++ - 1;
        let value = 0;
        let len = c2 === 120 ? 2 : c2 === 117 ? 4 : 8;
        for (let j = 0; j < len; j++, ctx.p++) {
          let hex = ctx.s.charCodeAt(ctx.p);
          let digit = (
            /* 0-9 */
            hex >= 48 && hex <= 57 ? hex - 48 : (
              /* A-F */
              hex >= 65 && hex <= 70 ? hex - 65 + 10 : (
                /* a-f */
                hex >= 97 && hex <= 102 ? hex - 97 + 10 : -1
              )
            )
          );
          if (digit < 0)
            TomlError.x("invalid non-hex character in unicode escape", ctx);
          value = value << 4 | digit;
        }
        if (value < 0 || value > 1114111 || value >= 55296 && value <= 57343) {
          TomlError.x("invalid unicode escape", ctx, errPtr);
        }
        parsed += String.fromCodePoint(value);
        sliceStart = ctx.p--;
        state = 0;
      } else if (isMultiline && (c2 === 32 || c2 === 9)) {
        state = 2;
      } else {
        if (c2 === 98)
          parsed += "\b";
        else if (c2 === 116)
          parsed += "	";
        else if (c2 === 110)
          parsed += "\n";
        else if (c2 === 102)
          parsed += "\f";
        else if (c2 === 114)
          parsed += "\r";
        else if (c2 === 101)
          parsed += "\x1B";
        else if (c2 === 34)
          parsed += '"';
        else if (c2 === 92)
          parsed += "\\";
        else
          TomlError.x("unrecognised escape sequence", ctx);
        sliceStart = ctx.p + 1;
        state = 0;
      }
    } else if (c2 !== 32 && c2 !== 9) {
      if (state === 2)
        TomlError.x("invalid escape: only line-ending whitespace may be escaped", ctx, sliceStart);
      state = !isLiteral && c2 === 92 ? 1 : 0;
      sliceStart = ctx.p;
    }
  }
  TomlError.x("unfinished string", ctx, startPtr);
}
var init_primitive = __esm({
  "node_modules/smol-toml/dist/primitive.js"() {
    init_error();
  }
});

// node_modules/smol-toml/dist/date.js
var DATE_TIME_RE, TomlDate;
var init_date = __esm({
  "node_modules/smol-toml/dist/date.js"() {
    DATE_TIME_RE = /^(\d{4}-\d{2}-\d{2})?[Tt ]?(?:(\d{2}):\d{2}(?::\d{2}(?:\.\d+)?)?)?(Z|z|[-+]\d{2}:\d{2})?$/i;
    TomlDate = class _TomlDate extends Date {
      #hasDate = false;
      #hasTime = false;
      #offset = null;
      constructor(date, fasttype, unsafeDelim) {
        let hasDate = true;
        let hasTime = true;
        let offset = "Z";
        let c2;
        if (typeof date === "string") {
          if (fasttype)
            prep: {
              if (fasttype < 3) {
                if (+date.slice(11, 13) > 23) {
                  date = "";
                  break prep;
                }
                if (fasttype === 2) {
                  offset = null;
                  date += "Z";
                } else if ((c2 = date.charCodeAt(date.length - 1)) !== 90 && c2 !== 122) {
                  offset = date.slice(date.length - 6);
                }
                if (unsafeDelim)
                  date = date.slice(0, 10) + "T" + date.slice(11);
              } else if (fasttype === 4) {
                date = +date.slice(0, 2) > 23 ? "" : `0000-01-01T${date}Z`;
              }
              hasDate = fasttype !== 4;
              hasTime = fasttype !== 3;
            }
          else {
            let match = date.match(DATE_TIME_RE);
            if (match) {
              if (!match[1]) {
                hasDate = false;
                date = `0000-01-01T${date}`;
              }
              hasTime = !!match[2];
              hasTime && date[10] === " " && (date = date.replace(" ", "T"));
              if (match[2] && +match[2] > 23) {
                date = "";
              } else {
                offset = match[3] || null;
                if (!offset && hasTime)
                  date += "Z";
              }
            } else {
              date = "";
            }
          }
        }
        super(date);
        if (!isNaN(this.getTime())) {
          this.#hasDate = hasDate;
          this.#hasTime = hasTime;
          this.#offset = offset;
        }
      }
      isDateTime() {
        return this.#hasDate && this.#hasTime;
      }
      isLocal() {
        return !this.#hasDate || !this.#hasTime || !this.#offset;
      }
      isDate() {
        return this.#hasDate && !this.#hasTime;
      }
      isTime() {
        return this.#hasTime && !this.#hasDate;
      }
      isValid() {
        return this.#hasDate || this.#hasTime;
      }
      toISOString() {
        let iso = super.toISOString();
        if (this.isDate())
          return iso.slice(0, 10);
        if (this.isTime())
          return iso.slice(11, 23);
        if (this.#offset === null)
          return iso.slice(0, -1);
        if (this.#offset === "Z" || this.#offset === "z")
          return iso;
        let offset = +this.#offset.slice(1, 3) * 60 + +this.#offset.slice(4, 6);
        offset = this.#offset[0] === "-" ? offset : -offset;
        let offsetDate = new Date(this.getTime() - offset * 6e4);
        return offsetDate.toISOString().slice(0, -1) + this.#offset;
      }
      static wrapAsOffsetDateTime(jsDate, offset = "Z") {
        let date = new _TomlDate(jsDate);
        date.#offset = offset;
        return date;
      }
      static wrapAsLocalDateTime(jsDate) {
        let date = new _TomlDate(jsDate);
        date.#offset = null;
        return date;
      }
      static wrapAsLocalDate(jsDate) {
        let date = new _TomlDate(jsDate);
        date.#hasTime = false;
        date.#offset = null;
        return date;
      }
      static wrapAsLocalTime(jsDate) {
        let date = new _TomlDate(jsDate);
        date.#hasDate = false;
        date.#offset = null;
        return date;
      }
    };
  }
});

// node_modules/smol-toml/dist/extract.js
function isDigit(char, base = 10) {
  return base === 16 ? char > 47 && char < 58 || char > 64 && char < 71 || char > 96 && char < 103 : char > 47 && char < 48 + base;
}
function isEndOfValue(char, delim) {
  return char === 32 || char === 9 || char === 10 || char === 13 || // Structure end or next value delimiter
  delim && (char === delim || char === 44) || // Comment
  char === 35;
}
function extractValue(ctx, end) {
  let errPtr = ctx.p;
  let c2 = ctx.s.charCodeAt(ctx.p);
  if (c2 === 91 || c2 === 123) {
    ctx.d-- || TomlError.x("document contains excessively nested structures. aborting.", ctx);
    let value = c2 === 91 ? parseArray(ctx) : parseInlineTable(ctx);
    ctx.d++;
    return value;
  }
  if (c2 === 34 || c2 === 39) {
    return parseString(ctx);
  }
  if (c2 === 116) {
    if (ctx.s.charCodeAt(++ctx.p) !== 114 || ctx.s.charCodeAt(++ctx.p) !== 117 || ctx.s.charCodeAt(++ctx.p) !== 101)
      TomlError.x("invalid value", ctx, errPtr);
    return ctx.p++, true;
  }
  if (c2 === 102) {
    if (ctx.s.charCodeAt(++ctx.p) !== 97 || ctx.s.charCodeAt(++ctx.p) !== 108 || ctx.s.charCodeAt(++ctx.p) !== 115 || ctx.s.charCodeAt(++ctx.p) !== 101)
      TomlError.x("invalid value", ctx, errPtr);
    return ctx.p++, false;
  }
  if (c2 === 43 || c2 === 45) {
    return parseNumber(ctx, ctx.p, ctx.s.charCodeAt(++ctx.p), 44 - c2, end);
  }
  if (ctx.s.charCodeAt(ctx.p + 4) === 45 && ctx.s.charCodeAt(ctx.p + 7) === 45) {
    return parseDate(ctx, c2, end);
  }
  if (ctx.s.charCodeAt(ctx.p + 2) === 58) {
    return parseTime(ctx, c2, end);
  }
  return parseNumber(ctx, ctx.p, c2, 0, end);
}
function parseNumber(ctx, startPtr, startChr, sign, endChr) {
  let c2 = startChr;
  let state = 0;
  let hasUnderscores = false;
  if (c2 === 105) {
    if (ctx.s.charCodeAt(++ctx.p) !== 110 || ctx.s.charCodeAt(++ctx.p) !== 102)
      TomlError.x("invalid value", ctx, startPtr);
    return ctx.p++, (sign || 1) / 0;
  }
  if (c2 === 110) {
    if (ctx.s.charCodeAt(++ctx.p) !== 97 || ctx.s.charCodeAt(++ctx.p) !== 110)
      TomlError.x("invalid value", ctx, startPtr);
    return ctx.p++, NaN;
  }
  if (c2 === 48) {
    if (++ctx.p >= ctx.s.length || isEndOfValue(c2 = ctx.s.charCodeAt(ctx.p), endChr))
      return ctx.bi === true ? 0n : 0;
    if (!sign) {
      if (c2 === 120)
        return parseIntegerBaseN(ctx, startPtr, 16, endChr);
      else if (c2 === 98)
        return parseIntegerBaseN(ctx, startPtr, 2, endChr);
      else if (c2 === 111)
        return parseIntegerBaseN(ctx, startPtr, 8, endChr);
    }
    if (c2 === 46)
      state = 2;
    else if (c2 === 101 || c2 === 69)
      state = 4;
    else
      TomlError.x("illegal leading zero", ctx, startPtr);
  } else if (!isDigit(c2))
    TomlError.x("invalid value", ctx, startPtr);
  while (++ctx.p < ctx.s.length && (c2 = ctx.s.charCodeAt(ctx.p), !isEndOfValue(c2, endChr))) {
    if (!state)
      state = 1;
    if (c2 === 95) {
      if (!(state & 1))
        TomlError.x("illegal underscore", ctx);
      state += 11;
      hasUnderscores = true;
    } else if (state === 1 && c2 === 46)
      state = 2;
    else if ((state === 1 || state === 3) && (c2 === 101 || c2 === 69))
      state = 4;
    else if (state === 4 && (c2 === 43 || c2 === 45)) {
      state = 6;
    } else if (!isDigit(c2))
      TomlError.x(`illegal character in numeric literal`, ctx);
    else if (state > 9)
      state -= 11;
    else if (!(state & 1))
      state++;
  }
  if (!state) {
    let val = (startChr - 48) * (sign || 1);
    return ctx.bi === true ? BigInt(val) : val;
  }
  if (!(state & 1))
    TomlError.x("unfinished numeric value", ctx, startPtr);
  let str = ctx.s.slice(startPtr, ctx.p);
  if (hasUnderscores)
    str = str.replaceAll("_", "");
  return state > 1 ? parseFloat(str) : parseInteger(ctx, str, 10, startPtr);
}
function parseIntegerBaseN(ctx, startPtr, base, endChr) {
  let c2, underscore = 1;
  while (++ctx.p < ctx.s.length && (c2 = ctx.s.charCodeAt(ctx.p), !isEndOfValue(c2, endChr))) {
    if (c2 === 95) {
      if (underscore & 1)
        TomlError.x("illegal underscore", ctx);
      underscore = 3;
    } else if (!isDigit(c2, base))
      TomlError.x(`illegal character in numeric literal`, ctx);
    else if (underscore & 1)
      underscore--;
  }
  if (underscore & 1)
    TomlError.x("unfinished numeric value", ctx);
  let str = ctx.s.slice(startPtr + 2, ctx.p);
  if (underscore)
    str = str.replaceAll("_", "");
  return parseInteger(ctx, str, base, startPtr);
}
function parseInteger(ctx, str, base, startPtr) {
  if (ctx.bi !== true)
    int: {
      let val = parseInt(str, base);
      if (!Number.isSafeInteger(val)) {
        if (ctx.bi)
          break int;
        TomlError.x("integer value cannot be represented losslessly", ctx, startPtr);
      }
      return val;
    }
  return base === 10 ? BigInt(str) : BigInt((base === 2 ? "0b" : base === 8 ? "0o" : "0x") + str);
}
function parseDate(ctx, c2, endChr) {
  let startPtr = ctx.p++, unsafeSeparator;
  if (!isDigit(c2) || !isDigit(ctx.s.charCodeAt(ctx.p++)) || !isDigit(ctx.s.charCodeAt(ctx.p++)) || !isDigit(ctx.s.charCodeAt(ctx.p++))) {
    return parseNumber(ctx, ctx.p = startPtr, c2, 0, endChr);
  }
  ctx.p += 5;
  if (!isDigit(ctx.s.charCodeAt(ctx.p++)))
    TomlError.x("invalid date-time: date part is malformed", ctx, startPtr);
  if (ctx.p >= ctx.s.length || ((c2 = ctx.s.charCodeAt(ctx.p)) !== 32 || (unsafeSeparator = true, !isDigit(ctx.s.charCodeAt(ctx.p + 1)))) && c2 !== 84 && c2 !== 116) {
    let t2 = ctx.s.slice(startPtr, ctx.p);
    return readDate(ctx, t2, 3, false, startPtr);
  }
  if (ctx.s.charCodeAt(ctx.p += 3) !== 58)
    TomlError.x("invalid date-time: time part is malformed", ctx, startPtr);
  if (ctx.s.charCodeAt(ctx.p += 3) === 58)
    ctx.p += 3;
  if (ctx.s.charCodeAt(ctx.p) === 46)
    while (isDigit(ctx.s.charCodeAt(++ctx.p)))
      ;
  if (c2 = ctx.s.charCodeAt(ctx.p)) {
    if (c2 === 90 || c2 === 122) {
      let t2 = ctx.s.slice(startPtr, ++ctx.p);
      return readDate(ctx, t2, 1, unsafeSeparator, startPtr, "[+00:00]");
    }
    if (c2 === 43 || c2 === 45) {
      let t2 = ctx.s.slice(startPtr, ctx.p += 6);
      return readDate(ctx, t2, 1, unsafeSeparator, startPtr, !ctx.ld && "[" + ctx.s.slice(ctx.p - 6, ctx.p) + "]");
    }
  }
  let t = ctx.s.slice(startPtr, ctx.p);
  return readDate(ctx, t, 2, unsafeSeparator, startPtr);
}
function parseTime(ctx, c2, endChr) {
  let start2 = ctx.p;
  if (!isDigit(c2) || !isDigit(ctx.s.charCodeAt(++ctx.p))) {
    return parseNumber(ctx, --ctx.p, c2, 0, endChr);
  }
  if (ctx.s.charCodeAt(ctx.p += 4) === 58)
    ctx.p += 3;
  if (ctx.s.charCodeAt(ctx.p) === 46)
    while (isDigit(ctx.s.charCodeAt(++ctx.p)))
      ;
  let t = ctx.s.slice(start2, ctx.p);
  return readDate(ctx, t, 4, false, start2);
}
function readDate(ctx, str, type, unsafeDelim, errPtr, temporalSuffix) {
  if (ctx.ld) {
    let date = new TomlDate(str, type, unsafeDelim);
    if (!date.isValid())
      TomlError.x("invalid date", ctx, errPtr);
    return date;
  }
  try {
    if (temporalSuffix)
      str += temporalSuffix;
    switch (type) {
      case 1:
        return Temporal.ZonedDateTime.from(str);
      case 2:
        return Temporal.PlainDateTime.from(str);
      case 3:
        return Temporal.PlainDate.from(str);
      case 4:
        return Temporal.PlainTime.from(str);
    }
  } catch (e) {
    TomlError.x(e instanceof Error ? e.message : "" + e, ctx, errPtr);
  }
}
var init_extract = __esm({
  "node_modules/smol-toml/dist/extract.js"() {
    init_primitive();
    init_struct();
    init_error();
    init_date();
  }
});

// node_modules/smol-toml/dist/util.js
function skipComment(ctx) {
  for (; ctx.p < ctx.s.length; ctx.p++) {
    let c2 = ctx.s.charCodeAt(ctx.p);
    if (c2 === 10)
      break;
    if (c2 === 13 && ctx.s.charCodeAt(ctx.p + 1) === 10) {
      ctx.p++;
      break;
    }
    if (c2 < 32 && c2 !== 9 || c2 === 127) {
      TomlError.x("control characters are not allowed in comments", ctx);
    }
  }
}
function skipVoid(ctx, banNewLines, banComments) {
  let c2;
  while (ctx.p < ctx.s.length) {
    while (ctx.p < ctx.s.length && ((c2 = ctx.s.charCodeAt(ctx.p)) === 32 || c2 === 9 || !banNewLines && (c2 === 10 || c2 === 13 && ctx.s.charCodeAt(ctx.p + 1) === 10)))
      ctx.p++;
    if (banComments || c2 !== 35)
      break;
    skipComment(ctx);
  }
}
var init_util = __esm({
  "node_modules/smol-toml/dist/util.js"() {
    init_error();
  }
});

// node_modules/smol-toml/dist/struct.js
function parseKey(ctx, end = 61) {
  let startPtr;
  let state = 0;
  let parsed = [];
  let sliceStart;
  let c2 = ctx.s.charCodeAt(startPtr = ctx.p);
  do {
    if (c2 === end) {
      if (!state)
        TomlError.x("unexpected end of key", ctx);
      if (state === 1)
        parsed.push(ctx.s.slice(sliceStart, ctx.p));
      return ctx.p++, parsed;
    } else if (c2 === 46) {
      if (!state)
        TomlError.x("illegal empty bare key", ctx);
      if (state === 1)
        parsed.push(ctx.s.slice(sliceStart, ctx.p));
      state = 0;
    } else if (!state && (c2 === 34 || c2 === 39)) {
      if (c2 === ctx.s.charCodeAt(ctx.p + 1) && c2 === ctx.s.charCodeAt(ctx.p + 2))
        TomlError.x("illegal quoted key: multiline strings are not allowed", ctx);
      parsed.push(parseString(ctx));
      state = 2;
      ctx.p--;
    } else if (c2 === 32 || c2 === 9) {
      if (state === 1) {
        parsed.push(ctx.s.slice(sliceStart, ctx.p));
        state = 2;
      }
    } else if (state === 2 || c2 < 48 && c2 !== 45 || c2 > 57 && c2 < 65 || c2 > 90 && c2 < 97 && c2 !== 95 || c2 > 122) {
      TomlError.x("illegal character in key", ctx);
    } else if (!state) {
      state = 1;
      sliceStart = ctx.p;
    }
  } while (c2 = ctx.s.charCodeAt(++ctx.p));
  TomlError.x("incomplete key-value: cannot find end of key", ctx, startPtr);
}
function parseInlineTable(ctx) {
  let startPtr = ctx.p++;
  let res = /* @__PURE__ */ Object.create(null);
  let seen2 = /* @__PURE__ */ new Set();
  let c2;
  while (ctx.p < ctx.s.length) {
    skipVoid(ctx);
    if ((c2 = ctx.s.charCodeAt(ctx.p)) === 125) {
      ctx.p++;
      return res;
    }
    let k;
    let t = res;
    let hasOwn = false;
    let errPtr = ctx.p;
    let key = parseKey(ctx);
    for (let i = 0; i < key.length; i++) {
      if (i)
        t = hasOwn ? t[k] : t[k] = /* @__PURE__ */ Object.create(null);
      k = key[i];
      if ((hasOwn = Object.hasOwn(t, k)) && (typeof t[k] !== "object" || seen2.has(t[k]))) {
        TomlError.x("trying to redefine an already defined value", ctx, errPtr);
      }
      let unsafe = k === "__proto__";
      if (ctx.uk && (unsafe || k === "constructor")) {
        t = ctx.uk !== 1 && TomlError.x("document contains an unsafe property", ctx, errPtr);
        break;
      }
      if (!hasOwn && unsafe) {
        Object.defineProperty(t, k, { enumerable: true, configurable: true, writable: true });
      }
    }
    if (hasOwn) {
      TomlError.x("trying to redefine an already defined value", ctx, errPtr);
    }
    skipVoid(ctx, true, true);
    let value = extractValue(
      ctx,
      125
      /* } */
    );
    if (t && typeof (t[k] = value) === "object")
      seen2.add(value);
    skipVoid(ctx);
    if ((c2 = ctx.s.charCodeAt(ctx.p++)) === 125) {
      return res;
    }
    if (c2 !== 44)
      TomlError.x("expected comma or end of structure", ctx, ctx.p - 1);
  }
  TomlError.x("unfinished table", ctx, startPtr);
}
function parseArray(ctx) {
  let startPtr = ctx.p++;
  let res = [];
  let c2;
  while (ctx.p < ctx.s.length) {
    skipVoid(ctx);
    if ((c2 = ctx.s.charCodeAt(ctx.p)) === 93) {
      ctx.p++;
      return res;
    }
    res.push(extractValue(
      ctx,
      93
      /* ] */
    ));
    skipVoid(ctx);
    if ((c2 = ctx.s.charCodeAt(ctx.p++)) === 93) {
      return res;
    }
    if (c2 !== 44)
      TomlError.x("expected comma or end of structure", ctx, ctx.p - 1);
  }
  TomlError.x("unfinished array", ctx, startPtr);
}
var init_struct = __esm({
  "node_modules/smol-toml/dist/struct.js"() {
    init_primitive();
    init_extract();
    init_util();
    init_error();
  }
});

// node_modules/smol-toml/dist/parse.js
function peekTable(ctx, key, table, meta, type) {
  let t = table;
  let m = meta;
  let k;
  let hasOwn = false;
  let state;
  for (let i = 0; i < key.length; i++) {
    if (i) {
      t = hasOwn ? t[k] : t[k] = /* @__PURE__ */ Object.create(null);
      m = (state = m[k]).c;
      if (type === 0 && (state.t === 1 || state.t === 2)) {
        return null;
      }
      if (state.t === 2) {
        let l = t.length - 1;
        t = t[l];
        m = m[l].c;
      }
    }
    k = key[i];
    if ((hasOwn = Object.hasOwn(t, k)) && m[k]?.t === 0 && m[k]?.d) {
      return null;
    }
    if (!hasOwn) {
      let unsafe = k === "__proto__";
      if (ctx.uk && (unsafe || k === "constructor"))
        return false;
      if (unsafe) {
        Object.defineProperty(t, k, { enumerable: true, configurable: true, writable: true });
        Object.defineProperty(m, k, { enumerable: true, configurable: true, writable: true });
      }
      m[k] = {
        t: i < key.length - 1 && type === 2 ? 3 : type,
        d: false,
        i: 0,
        c: /* @__PURE__ */ Object.create(null)
      };
    }
  }
  state = m[k];
  if (state.t !== type && !(type === 1 && state.t === 3)) {
    return null;
  }
  if (type === 2) {
    if (!state.d) {
      state.d = true;
      t[k] = [];
    }
    t[k].push(t = /* @__PURE__ */ Object.create(null));
    state.c[state.i++] = state = { t: 1, d: false, i: 0, c: /* @__PURE__ */ Object.create(null) };
  }
  if (state.d) {
    return null;
  }
  state.d = true;
  if (type === 1) {
    t = hasOwn ? t[k] : t[k] = /* @__PURE__ */ Object.create(null);
  } else if (type === 0 && hasOwn) {
    return null;
  }
  return [k, t, state.c];
}
function validateTablePeek(ctx, peek, ptr) {
  if (peek === null || ctx.uk === 2)
    TomlError.x(peek === null ? "trying to redefine an already defined table or value" : "document contains an unsafe property", ctx, ptr);
}
function parse(toml, options = {}) {
  let ctx = {
    s: toml,
    p: 0,
    d: options.maxDepth ?? 1e3,
    bi: options.integersAsBigInt ?? false,
    ld: options.useLegacyDate ?? true,
    uk: options.unsafeKeyBehaviour === "throw" ? 2 : options.unsafeKeyBehaviour === "drop" ? 1 : 0
  };
  let res = /* @__PURE__ */ Object.create(null);
  let meta = /* @__PURE__ */ Object.create(null);
  let tmp;
  let skipping = false;
  let tbl = res;
  let m = meta;
  if (toml.charCodeAt(0) === 65279)
    ctx.p++;
  skipVoid(ctx);
  while (ctx.p < toml.length) {
    if (toml.charCodeAt(ctx.p) === 91) {
      let isTableArray = toml.charCodeAt(++ctx.p) === 91;
      tmp = ctx.p += +isTableArray;
      skipping = false;
      let k = parseKey(
        ctx,
        93
        /* ] */
      );
      if (isTableArray) {
        if (toml.charCodeAt(ctx.p) !== 93) {
          TomlError.x("expected end of table array declaration", ctx);
        }
        ctx.p++;
      }
      let p = peekTable(
        ctx,
        k,
        res,
        meta,
        isTableArray ? 2 : 1
        /* Type.EXPLICIT */
      );
      if (!p) {
        validateTablePeek(ctx, p, tmp);
        skipping = true;
      } else {
        m = p[2];
        tbl = p[1];
      }
    } else {
      tmp = ctx.p;
      let k = parseKey(ctx);
      let p = peekTable(
        ctx,
        k,
        tbl,
        m,
        0
        /* Type.DOTTED */
      );
      if (!p && !skipping)
        validateTablePeek(ctx, p, tmp);
      skipVoid(ctx, true, true);
      let v = extractValue(ctx, void 0);
      if (p && !skipping)
        p[1][p[0]] = v;
    }
    skipVoid(ctx, true);
    if (ctx.p < toml.length && (tmp = toml.charCodeAt(ctx.p)) !== 10 && (tmp !== 13 || toml.charCodeAt(ctx.p + 1) !== 10)) {
      TomlError.x("each key-value declaration must be followed by an end-of-line", ctx);
    }
    skipVoid(ctx);
  }
  return res;
}
var init_parse = __esm({
  "node_modules/smol-toml/dist/parse.js"() {
    init_struct();
    init_extract();
    init_util();
    init_error();
  }
});

// node_modules/smol-toml/dist/stringify.js
var HAS_WELLFORMED;
var init_stringify = __esm({
  "node_modules/smol-toml/dist/stringify.js"() {
    HAS_WELLFORMED = !!"".isWellFormed;
  }
});

// node_modules/smol-toml/dist/index.js
var init_dist = __esm({
  "node_modules/smol-toml/dist/index.js"() {
    init_parse();
    init_stringify();
    init_date();
    init_error();
  }
});

// node_modules/yaml/dist/nodes/identity.js
var require_identity = __commonJS({
  "node_modules/yaml/dist/nodes/identity.js"(exports) {
    "use strict";
    var ALIAS = /* @__PURE__ */ Symbol.for("yaml.alias");
    var DOC = /* @__PURE__ */ Symbol.for("yaml.document");
    var MAP = /* @__PURE__ */ Symbol.for("yaml.map");
    var PAIR = /* @__PURE__ */ Symbol.for("yaml.pair");
    var SCALAR = /* @__PURE__ */ Symbol.for("yaml.scalar");
    var SEQ = /* @__PURE__ */ Symbol.for("yaml.seq");
    var NODE_TYPE = /* @__PURE__ */ Symbol.for("yaml.node.type");
    var isAlias = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === ALIAS;
    var isDocument = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === DOC;
    var isMap = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === MAP;
    var isPair = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === PAIR;
    var isScalar = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SCALAR;
    var isSeq = (node) => !!node && typeof node === "object" && node[NODE_TYPE] === SEQ;
    function isCollection(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case MAP:
          case SEQ:
            return true;
        }
      return false;
    }
    function isNode(node) {
      if (node && typeof node === "object")
        switch (node[NODE_TYPE]) {
          case ALIAS:
          case MAP:
          case SCALAR:
          case SEQ:
            return true;
        }
      return false;
    }
    var hasAnchor = (node) => (isScalar(node) || isCollection(node)) && !!node.anchor;
    exports.ALIAS = ALIAS;
    exports.DOC = DOC;
    exports.MAP = MAP;
    exports.NODE_TYPE = NODE_TYPE;
    exports.PAIR = PAIR;
    exports.SCALAR = SCALAR;
    exports.SEQ = SEQ;
    exports.hasAnchor = hasAnchor;
    exports.isAlias = isAlias;
    exports.isCollection = isCollection;
    exports.isDocument = isDocument;
    exports.isMap = isMap;
    exports.isNode = isNode;
    exports.isPair = isPair;
    exports.isScalar = isScalar;
    exports.isSeq = isSeq;
  }
});

// node_modules/yaml/dist/visit.js
var require_visit = __commonJS({
  "node_modules/yaml/dist/visit.js"(exports) {
    "use strict";
    var identity = require_identity();
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP2 = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove node");
    function visit(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = visit_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        visit_(null, node, visitor_, Object.freeze([]));
    }
    visit.BREAK = BREAK;
    visit.SKIP = SKIP2;
    visit.REMOVE = REMOVE;
    function visit_(key, node, visitor, path11) {
      const ctrl = callVisitor(key, node, visitor, path11);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path11, ctrl);
        return visit_(key, ctrl, visitor, path11);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path11 = Object.freeze(path11.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = visit_(i, node.items[i], visitor, path11);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path11 = Object.freeze(path11.concat(node));
          const ck = visit_("key", node.key, visitor, path11);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = visit_("value", node.value, visitor, path11);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    async function visitAsync(node, visitor) {
      const visitor_ = initVisitor(visitor);
      if (identity.isDocument(node)) {
        const cd = await visitAsync_(null, node.contents, visitor_, Object.freeze([node]));
        if (cd === REMOVE)
          node.contents = null;
      } else
        await visitAsync_(null, node, visitor_, Object.freeze([]));
    }
    visitAsync.BREAK = BREAK;
    visitAsync.SKIP = SKIP2;
    visitAsync.REMOVE = REMOVE;
    async function visitAsync_(key, node, visitor, path11) {
      const ctrl = await callVisitor(key, node, visitor, path11);
      if (identity.isNode(ctrl) || identity.isPair(ctrl)) {
        replaceNode(key, path11, ctrl);
        return visitAsync_(key, ctrl, visitor, path11);
      }
      if (typeof ctrl !== "symbol") {
        if (identity.isCollection(node)) {
          path11 = Object.freeze(path11.concat(node));
          for (let i = 0; i < node.items.length; ++i) {
            const ci = await visitAsync_(i, node.items[i], visitor, path11);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              node.items.splice(i, 1);
              i -= 1;
            }
          }
        } else if (identity.isPair(node)) {
          path11 = Object.freeze(path11.concat(node));
          const ck = await visitAsync_("key", node.key, visitor, path11);
          if (ck === BREAK)
            return BREAK;
          else if (ck === REMOVE)
            node.key = null;
          const cv = await visitAsync_("value", node.value, visitor, path11);
          if (cv === BREAK)
            return BREAK;
          else if (cv === REMOVE)
            node.value = null;
        }
      }
      return ctrl;
    }
    function initVisitor(visitor) {
      if (typeof visitor === "object" && (visitor.Collection || visitor.Node || visitor.Value)) {
        return Object.assign({
          Alias: visitor.Node,
          Map: visitor.Node,
          Scalar: visitor.Node,
          Seq: visitor.Node
        }, visitor.Value && {
          Map: visitor.Value,
          Scalar: visitor.Value,
          Seq: visitor.Value
        }, visitor.Collection && {
          Map: visitor.Collection,
          Seq: visitor.Collection
        }, visitor);
      }
      return visitor;
    }
    function callVisitor(key, node, visitor, path11) {
      if (typeof visitor === "function")
        return visitor(key, node, path11);
      if (identity.isMap(node))
        return visitor.Map?.(key, node, path11);
      if (identity.isSeq(node))
        return visitor.Seq?.(key, node, path11);
      if (identity.isPair(node))
        return visitor.Pair?.(key, node, path11);
      if (identity.isScalar(node))
        return visitor.Scalar?.(key, node, path11);
      if (identity.isAlias(node))
        return visitor.Alias?.(key, node, path11);
      return void 0;
    }
    function replaceNode(key, path11, node) {
      const parent = path11[path11.length - 1];
      if (identity.isCollection(parent)) {
        parent.items[key] = node;
      } else if (identity.isPair(parent)) {
        if (key === "key")
          parent.key = node;
        else
          parent.value = node;
      } else if (identity.isDocument(parent)) {
        parent.contents = node;
      } else {
        const pt = identity.isAlias(parent) ? "alias" : "scalar";
        throw new Error(`Cannot replace node with ${pt} parent`);
      }
    }
    exports.visit = visit;
    exports.visitAsync = visitAsync;
  }
});

// node_modules/yaml/dist/doc/directives.js
var require_directives = __commonJS({
  "node_modules/yaml/dist/doc/directives.js"(exports) {
    "use strict";
    var identity = require_identity();
    var visit = require_visit();
    var escapeChars = {
      "!": "%21",
      ",": "%2C",
      "[": "%5B",
      "]": "%5D",
      "{": "%7B",
      "}": "%7D"
    };
    var escapeTagName = (tn) => tn.replace(/[!,[\]{}]/g, (ch) => escapeChars[ch]);
    var Directives = class _Directives {
      constructor(yaml2, tags) {
        this.docStart = null;
        this.docEnd = false;
        this.yaml = Object.assign({}, _Directives.defaultYaml, yaml2);
        this.tags = Object.assign({}, _Directives.defaultTags, tags);
      }
      clone() {
        const copy2 = new _Directives(this.yaml, this.tags);
        copy2.docStart = this.docStart;
        return copy2;
      }
      /**
       * During parsing, get a Directives instance for the current document and
       * update the stream state according to the current version's spec.
       */
      atDocument() {
        const res = new _Directives(this.yaml, this.tags);
        switch (this.yaml.version) {
          case "1.1":
            this.atNextDocument = true;
            break;
          case "1.2":
            this.atNextDocument = false;
            this.yaml = {
              explicit: _Directives.defaultYaml.explicit,
              version: "1.2"
            };
            this.tags = Object.assign({}, _Directives.defaultTags);
            break;
        }
        return res;
      }
      /**
       * @param onError - May be called even if the action was successful
       * @returns `true` on success
       */
      add(line, onError) {
        if (this.atNextDocument) {
          this.yaml = { explicit: _Directives.defaultYaml.explicit, version: "1.1" };
          this.tags = Object.assign({}, _Directives.defaultTags);
          this.atNextDocument = false;
        }
        const parts2 = line.trim().split(/[ \t]+/);
        const name = parts2.shift();
        switch (name) {
          case "%TAG": {
            if (parts2.length !== 2) {
              onError(0, "%TAG directive should contain exactly two parts");
              if (parts2.length < 2)
                return false;
            }
            const [handle, prefix] = parts2;
            this.tags[handle] = prefix;
            return true;
          }
          case "%YAML": {
            this.yaml.explicit = true;
            if (parts2.length !== 1) {
              onError(0, "%YAML directive should contain exactly one part");
              return false;
            }
            const [version2] = parts2;
            if (version2 === "1.1" || version2 === "1.2") {
              this.yaml.version = version2;
              return true;
            } else {
              const isValid = /^\d+\.\d+$/.test(version2);
              onError(6, `Unsupported YAML version ${version2}`, isValid);
              return false;
            }
          }
          default:
            onError(0, `Unknown directive ${name}`, true);
            return false;
        }
      }
      /**
       * Resolves a tag, matching handles to those defined in %TAG directives.
       *
       * @returns Resolved tag, which may also be the non-specific tag `'!'` or a
       *   `'!local'` tag, or `null` if unresolvable.
       */
      tagName(source, onError) {
        if (source === "!")
          return "!";
        if (source[0] !== "!") {
          onError(`Not a valid tag: ${source}`);
          return null;
        }
        if (source[1] === "<") {
          const verbatim = source.slice(2, -1);
          if (verbatim === "!" || verbatim === "!!") {
            onError(`Verbatim tags aren't resolved, so ${source} is invalid.`);
            return null;
          }
          if (source[source.length - 1] !== ">")
            onError("Verbatim tags must end with a >");
          return verbatim;
        }
        const [, handle, suffix] = source.match(/^(.*!)([^!]*)$/s);
        if (!suffix)
          onError(`The ${source} tag has no suffix`);
        const prefix = this.tags[handle];
        if (prefix) {
          try {
            return prefix + decodeURIComponent(suffix);
          } catch (error) {
            onError(String(error));
            return null;
          }
        }
        if (handle === "!")
          return source;
        onError(`Could not resolve tag: ${source}`);
        return null;
      }
      /**
       * Given a fully resolved tag, returns its printable string form,
       * taking into account current tag prefixes and defaults.
       */
      tagString(tag) {
        for (const [handle, prefix] of Object.entries(this.tags)) {
          if (tag.startsWith(prefix))
            return handle + escapeTagName(tag.substring(prefix.length));
        }
        return tag[0] === "!" ? tag : `!<${tag}>`;
      }
      toString(doc) {
        const lines = this.yaml.explicit ? [`%YAML ${this.yaml.version || "1.2"}`] : [];
        const tagEntries = Object.entries(this.tags);
        let tagNames;
        if (doc && tagEntries.length > 0 && identity.isNode(doc.contents)) {
          const tags = {};
          visit.visit(doc.contents, (_key, node) => {
            if (identity.isNode(node) && node.tag)
              tags[node.tag] = true;
          });
          tagNames = Object.keys(tags);
        } else
          tagNames = [];
        for (const [handle, prefix] of tagEntries) {
          if (handle === "!!" && prefix === "tag:yaml.org,2002:")
            continue;
          if (!doc || tagNames.some((tn) => tn.startsWith(prefix)))
            lines.push(`%TAG ${handle} ${prefix}`);
        }
        return lines.join("\n");
      }
    };
    Directives.defaultYaml = { explicit: false, version: "1.2" };
    Directives.defaultTags = { "!!": "tag:yaml.org,2002:" };
    exports.Directives = Directives;
  }
});

// node_modules/yaml/dist/doc/anchors.js
var require_anchors = __commonJS({
  "node_modules/yaml/dist/doc/anchors.js"(exports) {
    "use strict";
    var identity = require_identity();
    var visit = require_visit();
    function anchorIsValid(anchor) {
      if (/[\x00-\x19\s,[\]{}]/.test(anchor)) {
        const sa = JSON.stringify(anchor);
        const msg = `Anchor must not contain whitespace or control characters: ${sa}`;
        throw new Error(msg);
      }
      return true;
    }
    function anchorNames(root) {
      const anchors = /* @__PURE__ */ new Set();
      visit.visit(root, {
        Value(_key, node) {
          if (node.anchor)
            anchors.add(node.anchor);
        }
      });
      return anchors;
    }
    function findNewAnchor(prefix, exclude) {
      for (let i = 1; true; ++i) {
        const name = `${prefix}${i}`;
        if (!exclude.has(name))
          return name;
      }
    }
    function createNodeAnchors(doc, prefix) {
      const aliasObjects = [];
      const sourceObjects = /* @__PURE__ */ new Map();
      let prevAnchors = null;
      return {
        onAnchor: (source) => {
          aliasObjects.push(source);
          prevAnchors ?? (prevAnchors = anchorNames(doc));
          const anchor = findNewAnchor(prefix, prevAnchors);
          prevAnchors.add(anchor);
          return anchor;
        },
        /**
         * With circular references, the source node is only resolved after all
         * of its child nodes are. This is why anchors are set only after all of
         * the nodes have been created.
         */
        setAnchors: () => {
          for (const source of aliasObjects) {
            const ref = sourceObjects.get(source);
            if (typeof ref === "object" && ref.anchor && (identity.isScalar(ref.node) || identity.isCollection(ref.node))) {
              ref.node.anchor = ref.anchor;
            } else {
              const error = new Error("Failed to resolve repeated object (this should not happen)");
              error.source = source;
              throw error;
            }
          }
        },
        sourceObjects
      };
    }
    exports.anchorIsValid = anchorIsValid;
    exports.anchorNames = anchorNames;
    exports.createNodeAnchors = createNodeAnchors;
    exports.findNewAnchor = findNewAnchor;
  }
});

// node_modules/yaml/dist/doc/applyReviver.js
var require_applyReviver = __commonJS({
  "node_modules/yaml/dist/doc/applyReviver.js"(exports) {
    "use strict";
    function applyReviver(reviver, obj, key, val) {
      if (val && typeof val === "object") {
        if (Array.isArray(val)) {
          for (let i = 0, len = val.length; i < len; ++i) {
            const v0 = val[i];
            const v1 = applyReviver(reviver, val, String(i), v0);
            if (v1 === void 0)
              delete val[i];
            else if (v1 !== v0)
              val[i] = v1;
          }
        } else if (val instanceof Map) {
          for (const k of Array.from(val.keys())) {
            const v0 = val.get(k);
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              val.delete(k);
            else if (v1 !== v0)
              val.set(k, v1);
          }
        } else if (val instanceof Set) {
          for (const v0 of Array.from(val)) {
            const v1 = applyReviver(reviver, val, v0, v0);
            if (v1 === void 0)
              val.delete(v0);
            else if (v1 !== v0) {
              val.delete(v0);
              val.add(v1);
            }
          }
        } else {
          for (const [k, v0] of Object.entries(val)) {
            const v1 = applyReviver(reviver, val, k, v0);
            if (v1 === void 0)
              delete val[k];
            else if (v1 !== v0)
              val[k] = v1;
          }
        }
      }
      return reviver.call(obj, key, val);
    }
    exports.applyReviver = applyReviver;
  }
});

// node_modules/yaml/dist/nodes/toJS.js
var require_toJS = __commonJS({
  "node_modules/yaml/dist/nodes/toJS.js"(exports) {
    "use strict";
    var identity = require_identity();
    function toJS(value, arg, ctx) {
      if (Array.isArray(value))
        return value.map((v, i) => toJS(v, String(i), ctx));
      if (value && typeof value.toJSON === "function") {
        if (!ctx || !identity.hasAnchor(value))
          return value.toJSON(arg, ctx);
        const data = { aliasCount: 0, count: 1, res: void 0 };
        ctx.anchors.set(value, data);
        ctx.onCreate = (res2) => {
          data.res = res2;
          delete ctx.onCreate;
        };
        const res = value.toJSON(arg, ctx);
        if (ctx.onCreate)
          ctx.onCreate(res);
        return res;
      }
      if (typeof value === "bigint" && !ctx?.keep)
        return Number(value);
      return value;
    }
    exports.toJS = toJS;
  }
});

// node_modules/yaml/dist/nodes/Node.js
var require_Node = __commonJS({
  "node_modules/yaml/dist/nodes/Node.js"(exports) {
    "use strict";
    var applyReviver = require_applyReviver();
    var identity = require_identity();
    var toJS = require_toJS();
    var NodeBase = class {
      constructor(type) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: type });
      }
      /** Create a copy of this node.  */
      clone() {
        const copy2 = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (this.range)
          copy2.range = this.range.slice();
        return copy2;
      }
      /** A plain JavaScript representation of this node. */
      toJS(doc, { mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        if (!identity.isDocument(doc))
          throw new TypeError("A document argument is required");
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc,
          keep: true,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this, "", ctx);
        if (typeof onAnchor === "function")
          for (const { count: count2, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count2);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
    };
    exports.NodeBase = NodeBase;
  }
});

// node_modules/yaml/dist/nodes/Alias.js
var require_Alias = __commonJS({
  "node_modules/yaml/dist/nodes/Alias.js"(exports) {
    "use strict";
    var anchors = require_anchors();
    var visit = require_visit();
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var Alias = class extends Node.NodeBase {
      constructor(source) {
        super(identity.ALIAS);
        this.source = source;
        Object.defineProperty(this, "tag", {
          set() {
            throw new Error("Alias nodes cannot have tags");
          }
        });
      }
      /**
       * Resolve the value of this alias within `doc`, finding the last
       * instance of the `source` anchor before this node.
       */
      resolve(doc, ctx) {
        if (ctx?.maxAliasCount === 0)
          throw new ReferenceError("Alias resolution is disabled");
        let nodes;
        if (ctx?.aliasResolveCache) {
          nodes = ctx.aliasResolveCache;
        } else {
          nodes = [];
          visit.visit(doc, {
            Node: (_key, node) => {
              if (identity.isAlias(node) || identity.hasAnchor(node))
                nodes.push(node);
            }
          });
          if (ctx)
            ctx.aliasResolveCache = nodes;
        }
        let found2 = void 0;
        for (const node of nodes) {
          if (node === this)
            break;
          if (node.anchor === this.source)
            found2 = node;
        }
        if (found2 && ctx) {
          const { anchors: anchors2, doc: doc2, maxAliasCount } = ctx;
          let data = anchors2.get(found2);
          if (!data) {
            toJS.toJS(found2, null, ctx);
            data = anchors2.get(found2);
          }
          if (data?.res === void 0) {
            const msg = "This should not happen: Alias anchor was not resolved?";
            throw new ReferenceError(msg);
          }
          if (maxAliasCount >= 0) {
            data.count += 1;
            if (data.aliasCount === 0)
              data.aliasCount = getAliasCount(doc2, found2, anchors2);
            if (data.count * data.aliasCount > maxAliasCount) {
              const msg = "Excessive alias count indicates a resource exhaustion attack";
              throw new ReferenceError(msg);
            }
          }
        }
        return found2;
      }
      toJSON(_arg, ctx) {
        if (!ctx)
          return { source: this.source };
        const source = this.resolve(ctx.doc, ctx);
        if (!source) {
          const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
          throw new ReferenceError(msg);
        }
        return ctx.anchors.get(source).res;
      }
      toString(ctx, _onComment, _onChompKeep) {
        const src = `*${this.source}`;
        if (ctx) {
          anchors.anchorIsValid(this.source);
          if (ctx.options.verifyAliasOrder && !ctx.anchors.has(this.source)) {
            const msg = `Unresolved alias (the anchor must be set before the alias): ${this.source}`;
            throw new Error(msg);
          }
          if (ctx.implicitKey)
            return `${src} `;
        }
        return src;
      }
    };
    function getAliasCount(doc, node, anchors2) {
      if (identity.isAlias(node)) {
        const source = node.resolve(doc);
        const anchor = anchors2 && source && anchors2.get(source);
        return anchor ? anchor.count * anchor.aliasCount : 0;
      } else if (identity.isCollection(node)) {
        let count2 = 0;
        for (const item of node.items) {
          const c2 = getAliasCount(doc, item, anchors2);
          if (c2 > count2)
            count2 = c2;
        }
        return count2;
      } else if (identity.isPair(node)) {
        const kc = getAliasCount(doc, node.key, anchors2);
        const vc = getAliasCount(doc, node.value, anchors2);
        return Math.max(kc, vc);
      }
      return 1;
    }
    exports.Alias = Alias;
  }
});

// node_modules/yaml/dist/nodes/Scalar.js
var require_Scalar = __commonJS({
  "node_modules/yaml/dist/nodes/Scalar.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Node = require_Node();
    var toJS = require_toJS();
    var isScalarValue = (value) => !value || typeof value !== "function" && typeof value !== "object";
    var Scalar = class extends Node.NodeBase {
      constructor(value) {
        super(identity.SCALAR);
        this.value = value;
      }
      toJSON(arg, ctx) {
        return ctx?.keep ? this.value : toJS.toJS(this.value, arg, ctx);
      }
      toString() {
        return String(this.value);
      }
    };
    Scalar.BLOCK_FOLDED = "BLOCK_FOLDED";
    Scalar.BLOCK_LITERAL = "BLOCK_LITERAL";
    Scalar.PLAIN = "PLAIN";
    Scalar.QUOTE_DOUBLE = "QUOTE_DOUBLE";
    Scalar.QUOTE_SINGLE = "QUOTE_SINGLE";
    exports.Scalar = Scalar;
    exports.isScalarValue = isScalarValue;
  }
});

// node_modules/yaml/dist/doc/createNode.js
var require_createNode = __commonJS({
  "node_modules/yaml/dist/doc/createNode.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var defaultTagPrefix = "tag:yaml.org,2002:";
    function findTagObject(value, tagName, tags) {
      if (tagName) {
        const match = tags.filter((t) => t.tag === tagName);
        const tagObj = match.find((t) => !t.format) ?? match[0];
        if (!tagObj)
          throw new Error(`Tag ${tagName} not found`);
        return tagObj;
      }
      return tags.find((t) => t.identify?.(value) && !t.format);
    }
    function createNode(value, tagName, ctx) {
      if (identity.isDocument(value))
        value = value.contents;
      if (identity.isNode(value))
        return value;
      if (identity.isPair(value)) {
        const map = ctx.schema[identity.MAP].createNode?.(ctx.schema, null, ctx);
        map.items.push(value);
        return map;
      }
      if (value instanceof String || value instanceof Number || value instanceof Boolean || typeof BigInt !== "undefined" && value instanceof BigInt) {
        value = value.valueOf();
      }
      const { aliasDuplicateObjects, onAnchor, onTagObj, schema, sourceObjects } = ctx;
      let ref = void 0;
      if (aliasDuplicateObjects && value && typeof value === "object") {
        ref = sourceObjects.get(value);
        if (ref) {
          ref.anchor ?? (ref.anchor = onAnchor(value));
          return new Alias.Alias(ref.anchor);
        } else {
          ref = { anchor: null, node: null };
          sourceObjects.set(value, ref);
        }
      }
      if (tagName?.startsWith("!!"))
        tagName = defaultTagPrefix + tagName.slice(2);
      let tagObj = findTagObject(value, tagName, schema.tags);
      if (!tagObj) {
        if (value && typeof value.toJSON === "function") {
          value = value.toJSON();
        }
        if (!value || typeof value !== "object") {
          const node2 = new Scalar.Scalar(value);
          if (ref)
            ref.node = node2;
          return node2;
        }
        tagObj = value instanceof Map ? schema[identity.MAP] : Symbol.iterator in Object(value) ? schema[identity.SEQ] : schema[identity.MAP];
      }
      if (onTagObj) {
        onTagObj(tagObj);
        delete ctx.onTagObj;
      }
      const node = tagObj?.createNode ? tagObj.createNode(ctx.schema, value, ctx) : typeof tagObj?.nodeClass?.from === "function" ? tagObj.nodeClass.from(ctx.schema, value, ctx) : new Scalar.Scalar(value);
      if (tagName)
        node.tag = tagName;
      else if (!tagObj.default)
        node.tag = tagObj.tag;
      if (ref)
        ref.node = node;
      return node;
    }
    exports.createNode = createNode;
  }
});

// node_modules/yaml/dist/nodes/Collection.js
var require_Collection = __commonJS({
  "node_modules/yaml/dist/nodes/Collection.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var identity = require_identity();
    var Node = require_Node();
    function collectionFromPath(schema, path11, value) {
      let v = value;
      for (let i = path11.length - 1; i >= 0; --i) {
        const k = path11[i];
        if (typeof k === "number" && Number.isInteger(k) && k >= 0) {
          const a = [];
          a[k] = v;
          v = a;
        } else {
          v = /* @__PURE__ */ new Map([[k, v]]);
        }
      }
      return createNode.createNode(v, void 0, {
        aliasDuplicateObjects: false,
        keepUndefined: false,
        onAnchor: () => {
          throw new Error("This should not happen, please report a bug.");
        },
        schema,
        sourceObjects: /* @__PURE__ */ new Map()
      });
    }
    var isEmptyPath = (path11) => path11 == null || typeof path11 === "object" && !!path11[Symbol.iterator]().next().done;
    var Collection = class extends Node.NodeBase {
      constructor(type, schema) {
        super(type);
        Object.defineProperty(this, "schema", {
          value: schema,
          configurable: true,
          enumerable: false,
          writable: true
        });
      }
      /**
       * Create a copy of this collection.
       *
       * @param schema - If defined, overwrites the original's schema
       */
      clone(schema) {
        const copy2 = Object.create(Object.getPrototypeOf(this), Object.getOwnPropertyDescriptors(this));
        if (schema)
          copy2.schema = schema;
        copy2.items = copy2.items.map((it) => identity.isNode(it) || identity.isPair(it) ? it.clone(schema) : it);
        if (this.range)
          copy2.range = this.range.slice();
        return copy2;
      }
      /**
       * Adds a value to the collection. For `!!map` and `!!omap` the value must
       * be a Pair instance or a `{ key, value }` object, which may not have a key
       * that already exists in the map.
       */
      addIn(path11, value) {
        if (isEmptyPath(path11))
          this.add(value);
        else {
          const [key, ...rest] = path11;
          const node = this.get(key, true);
          if (identity.isCollection(node))
            node.addIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
      /**
       * Removes a value from the collection.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path11) {
        const [key, ...rest] = path11;
        if (rest.length === 0)
          return this.delete(key);
        const node = this.get(key, true);
        if (identity.isCollection(node))
          return node.deleteIn(rest);
        else
          throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path11, keepScalar) {
        const [key, ...rest] = path11;
        const node = this.get(key, true);
        if (rest.length === 0)
          return !keepScalar && identity.isScalar(node) ? node.value : node;
        else
          return identity.isCollection(node) ? node.getIn(rest, keepScalar) : void 0;
      }
      hasAllNullValues(allowScalar) {
        return this.items.every((node) => {
          if (!identity.isPair(node))
            return false;
          const n2 = node.value;
          return n2 == null || allowScalar && identity.isScalar(n2) && n2.value == null && !n2.commentBefore && !n2.comment && !n2.tag;
        });
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       */
      hasIn(path11) {
        const [key, ...rest] = path11;
        if (rest.length === 0)
          return this.has(key);
        const node = this.get(key, true);
        return identity.isCollection(node) ? node.hasIn(rest) : false;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path11, value) {
        const [key, ...rest] = path11;
        if (rest.length === 0) {
          this.set(key, value);
        } else {
          const node = this.get(key, true);
          if (identity.isCollection(node))
            node.setIn(rest, value);
          else if (node === void 0 && this.schema)
            this.set(key, collectionFromPath(this.schema, rest, value));
          else
            throw new Error(`Expected YAML collection at ${key}. Remaining path: ${rest}`);
        }
      }
    };
    exports.Collection = Collection;
    exports.collectionFromPath = collectionFromPath;
    exports.isEmptyPath = isEmptyPath;
  }
});

// node_modules/yaml/dist/stringify/stringifyComment.js
var require_stringifyComment = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyComment.js"(exports) {
    "use strict";
    var stringifyComment = (str) => str.replace(/^(?!$)(?: $)?/gm, "#");
    function indentComment(comment, indent) {
      if (/^\n+$/.test(comment))
        return comment.substring(1);
      return indent ? comment.replace(/^(?! *$)/gm, indent) : comment;
    }
    var lineComment = (str, indent, comment) => str.endsWith("\n") ? indentComment(comment, indent) : comment.includes("\n") ? "\n" + indentComment(comment, indent) : (str.endsWith(" ") ? "" : " ") + comment;
    exports.indentComment = indentComment;
    exports.lineComment = lineComment;
    exports.stringifyComment = stringifyComment;
  }
});

// node_modules/yaml/dist/stringify/foldFlowLines.js
var require_foldFlowLines = __commonJS({
  "node_modules/yaml/dist/stringify/foldFlowLines.js"(exports) {
    "use strict";
    var FOLD_FLOW = "flow";
    var FOLD_BLOCK = "block";
    var FOLD_QUOTED = "quoted";
    function foldFlowLines(text, indent, mode = "flow", { indentAtStart, lineWidth = 80, minContentWidth = 20, onFold, onOverflow } = {}) {
      if (!lineWidth || lineWidth < 0)
        return text;
      if (lineWidth < minContentWidth)
        minContentWidth = 0;
      const endStep = Math.max(1 + minContentWidth, 1 + lineWidth - indent.length);
      if (text.length <= endStep)
        return text;
      const folds = [];
      const escapedFolds = {};
      let end = lineWidth - indent.length;
      if (typeof indentAtStart === "number") {
        if (indentAtStart > lineWidth - Math.max(2, minContentWidth))
          folds.push(0);
        else
          end = lineWidth - indentAtStart;
      }
      let split = void 0;
      let prev = void 0;
      let overflow = false;
      let i = -1;
      let escStart = -1;
      let escEnd = -1;
      if (mode === FOLD_BLOCK) {
        i = consumeMoreIndentedLines(text, i, indent.length);
        if (i !== -1)
          end = i + endStep;
      }
      for (let ch; ch = text[i += 1]; ) {
        if (mode === FOLD_QUOTED && ch === "\\") {
          escStart = i;
          switch (text[i + 1]) {
            case "x":
              i += 3;
              break;
            case "u":
              i += 5;
              break;
            case "U":
              i += 9;
              break;
            default:
              i += 1;
          }
          escEnd = i;
        }
        if (ch === "\n") {
          if (mode === FOLD_BLOCK)
            i = consumeMoreIndentedLines(text, i, indent.length);
          end = i + indent.length + endStep;
          split = void 0;
        } else {
          if (ch === " " && prev && prev !== " " && prev !== "\n" && prev !== "	") {
            const next = text[i + 1];
            if (next && next !== " " && next !== "\n" && next !== "	")
              split = i;
          }
          if (i >= end) {
            if (split) {
              folds.push(split);
              end = split + endStep;
              split = void 0;
            } else if (mode === FOLD_QUOTED) {
              while (prev === " " || prev === "	") {
                prev = ch;
                ch = text[i += 1];
                overflow = true;
              }
              const j = i > escEnd + 1 ? i - 2 : escStart - 1;
              if (escapedFolds[j])
                return text;
              folds.push(j);
              escapedFolds[j] = true;
              end = j + endStep;
              split = void 0;
            } else {
              overflow = true;
            }
          }
        }
        prev = ch;
      }
      if (overflow && onOverflow)
        onOverflow();
      if (folds.length === 0)
        return text;
      if (onFold)
        onFold();
      let res = text.slice(0, folds[0]);
      for (let i2 = 0; i2 < folds.length; ++i2) {
        const fold = folds[i2];
        const end2 = folds[i2 + 1] || text.length;
        if (fold === 0)
          res = `
${indent}${text.slice(0, end2)}`;
        else {
          if (mode === FOLD_QUOTED && escapedFolds[fold])
            res += `${text[fold]}\\`;
          res += `
${indent}${text.slice(fold + 1, end2)}`;
        }
      }
      return res;
    }
    function consumeMoreIndentedLines(text, i, indent) {
      let end = i;
      let start2 = i + 1;
      let ch = text[start2];
      while (ch === " " || ch === "	") {
        if (i < start2 + indent) {
          ch = text[++i];
        } else {
          do {
            ch = text[++i];
          } while (ch && ch !== "\n");
          end = i;
          start2 = i + 1;
          ch = text[start2];
        }
      }
      return end;
    }
    exports.FOLD_BLOCK = FOLD_BLOCK;
    exports.FOLD_FLOW = FOLD_FLOW;
    exports.FOLD_QUOTED = FOLD_QUOTED;
    exports.foldFlowLines = foldFlowLines;
  }
});

// node_modules/yaml/dist/stringify/stringifyString.js
var require_stringifyString = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyString.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var foldFlowLines = require_foldFlowLines();
    var getFoldOptions = (ctx, isBlock) => ({
      indentAtStart: isBlock ? ctx.indent.length : ctx.indentAtStart,
      lineWidth: ctx.options.lineWidth,
      minContentWidth: ctx.options.minContentWidth
    });
    var containsDocumentMarker = (str) => /^(%|---|\.\.\.)/m.test(str);
    function lineLengthOverLimit(str, lineWidth, indentLength) {
      if (!lineWidth || lineWidth < 0)
        return false;
      const limit = lineWidth - indentLength;
      const strLen = str.length;
      if (strLen <= limit)
        return false;
      for (let i = 0, start2 = 0; i < strLen; ++i) {
        if (str[i] === "\n") {
          if (i - start2 > limit)
            return true;
          start2 = i + 1;
          if (strLen - start2 <= limit)
            return false;
        }
      }
      return true;
    }
    function doubleQuotedString(value, ctx) {
      const json2 = JSON.stringify(value);
      if (ctx.options.doubleQuotedAsJSON)
        return json2;
      const { implicitKey } = ctx;
      const minMultiLineLength = ctx.options.doubleQuotedMinMultiLineLength;
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      let str = "";
      let start2 = 0;
      for (let i = 0, ch = json2[i]; ch; ch = json2[++i]) {
        if (ch === " " && json2[i + 1] === "\\" && json2[i + 2] === "n") {
          str += json2.slice(start2, i) + "\\ ";
          i += 1;
          start2 = i;
          ch = "\\";
        }
        if (ch === "\\")
          switch (json2[i + 1]) {
            case "u":
              {
                str += json2.slice(start2, i);
                const code = json2.substr(i + 2, 4);
                switch (code) {
                  case "0000":
                    str += "\\0";
                    break;
                  case "0007":
                    str += "\\a";
                    break;
                  case "000b":
                    str += "\\v";
                    break;
                  case "001b":
                    str += "\\e";
                    break;
                  case "0085":
                    str += "\\N";
                    break;
                  case "00a0":
                    str += "\\_";
                    break;
                  case "2028":
                    str += "\\L";
                    break;
                  case "2029":
                    str += "\\P";
                    break;
                  default:
                    if (code.substr(0, 2) === "00")
                      str += "\\x" + code.substr(2);
                    else
                      str += json2.substr(i, 6);
                }
                i += 5;
                start2 = i + 1;
              }
              break;
            case "n":
              if (implicitKey || json2[i + 2] === '"' || json2.length < minMultiLineLength) {
                i += 1;
              } else {
                str += json2.slice(start2, i) + "\n\n";
                while (json2[i + 2] === "\\" && json2[i + 3] === "n" && json2[i + 4] !== '"') {
                  str += "\n";
                  i += 2;
                }
                str += indent;
                if (json2[i + 2] === " ")
                  str += "\\";
                i += 1;
                start2 = i + 1;
              }
              break;
            default:
              i += 1;
          }
      }
      str = start2 ? str + json2.slice(start2) : json2;
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_QUOTED, getFoldOptions(ctx, false));
    }
    function singleQuotedString(value, ctx) {
      if (ctx.options.singleQuote === false || ctx.implicitKey && value.includes("\n") || /[ \t]\n|\n[ \t]/.test(value))
        return doubleQuotedString(value, ctx);
      const indent = ctx.indent || (containsDocumentMarker(value) ? "  " : "");
      const res = "'" + value.replace(/'/g, "''").replace(/\n+/g, `$&
${indent}`) + "'";
      return ctx.implicitKey ? res : foldFlowLines.foldFlowLines(res, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function quotedString(value, ctx) {
      const { singleQuote } = ctx.options;
      let qs;
      if (singleQuote === false)
        qs = doubleQuotedString;
      else {
        const hasDouble = value.includes('"');
        const hasSingle = value.includes("'");
        if (hasDouble && !hasSingle)
          qs = singleQuotedString;
        else if (hasSingle && !hasDouble)
          qs = doubleQuotedString;
        else
          qs = singleQuote ? singleQuotedString : doubleQuotedString;
      }
      return qs(value, ctx);
    }
    var blockEndNewlines;
    try {
      blockEndNewlines = new RegExp("(^|(?<!\n))\n+(?!\n|$)", "g");
    } catch {
      blockEndNewlines = /\n+(?!\n|$)/g;
    }
    function blockString({ comment, type, value }, ctx, onComment, onChompKeep) {
      const { blockQuote, commentString, lineWidth } = ctx.options;
      if (!blockQuote || /\n[\t ]+$/.test(value)) {
        return quotedString(value, ctx);
      }
      const indent = ctx.indent || (ctx.forceBlockIndent || containsDocumentMarker(value) ? "  " : "");
      const literal = blockQuote === "literal" ? true : blockQuote === "folded" || type === Scalar.Scalar.BLOCK_FOLDED ? false : type === Scalar.Scalar.BLOCK_LITERAL ? true : !lineLengthOverLimit(value, lineWidth, indent.length);
      if (!value)
        return literal ? "|\n" : ">\n";
      let chomp;
      let endStart;
      for (endStart = value.length; endStart > 0; --endStart) {
        const ch = value[endStart - 1];
        if (ch !== "\n" && ch !== "	" && ch !== " ")
          break;
      }
      let end = value.substring(endStart);
      const endNlPos = end.indexOf("\n");
      if (endNlPos === -1) {
        chomp = "-";
      } else if (value === end || endNlPos !== end.length - 1) {
        chomp = "+";
        if (onChompKeep)
          onChompKeep();
      } else {
        chomp = "";
      }
      if (end) {
        value = value.slice(0, -end.length);
        if (end[end.length - 1] === "\n")
          end = end.slice(0, -1);
        end = end.replace(blockEndNewlines, `$&${indent}`);
      }
      let startWithSpace = false;
      let startEnd;
      let startNlPos = -1;
      for (startEnd = 0; startEnd < value.length; ++startEnd) {
        const ch = value[startEnd];
        if (ch === " ")
          startWithSpace = true;
        else if (ch === "\n")
          startNlPos = startEnd;
        else
          break;
      }
      let start2 = value.substring(0, startNlPos < startEnd ? startNlPos + 1 : startEnd);
      if (start2) {
        value = value.substring(start2.length);
        start2 = start2.replace(/\n+/g, `$&${indent}`);
      }
      const indentSize = indent ? "2" : "1";
      let header = (startWithSpace ? indentSize : "") + chomp;
      if (comment) {
        header += " " + commentString(comment.replace(/ ?[\r\n]+/g, " "));
        if (onComment)
          onComment();
      }
      if (!literal) {
        const foldedValue = value.replace(/\n+/g, "\n$&").replace(/(?:^|\n)([\t ].*)(?:([\n\t ]*)\n(?![\n\t ]))?/g, "$1$2").replace(/\n+/g, `$&${indent}`);
        let literalFallback = false;
        const foldOptions = getFoldOptions(ctx, true);
        if (blockQuote !== "folded" && type !== Scalar.Scalar.BLOCK_FOLDED) {
          foldOptions.onOverflow = () => {
            literalFallback = true;
          };
        }
        const body = foldFlowLines.foldFlowLines(`${start2}${foldedValue}${end}`, indent, foldFlowLines.FOLD_BLOCK, foldOptions);
        if (!literalFallback)
          return `>${header}
${indent}${body}`;
      }
      value = value.replace(/\n+/g, `$&${indent}`);
      return `|${header}
${indent}${start2}${value}${end}`;
    }
    function plainString(item, ctx, onComment, onChompKeep) {
      const { type, value } = item;
      const { actualString, implicitKey, indent, indentStep, inFlow } = ctx;
      if (implicitKey && value.includes("\n") || inFlow && /[[\]{},]/.test(value)) {
        return quotedString(value, ctx);
      }
      if (/^[\n\t ,[\]{}#&*!|>'"%@`]|^[?-]$|^[?-][ \t]|[\n:][ \t]|[ \t]\n|[\n\t ]#|[\n\t :]$/.test(value)) {
        return implicitKey || inFlow || !value.includes("\n") ? quotedString(value, ctx) : blockString(item, ctx, onComment, onChompKeep);
      }
      if (!implicitKey && !inFlow && type !== Scalar.Scalar.PLAIN && value.includes("\n")) {
        return blockString(item, ctx, onComment, onChompKeep);
      }
      if (containsDocumentMarker(value)) {
        if (indent === "") {
          ctx.forceBlockIndent = true;
          return blockString(item, ctx, onComment, onChompKeep);
        } else if (implicitKey && indent === indentStep) {
          return quotedString(value, ctx);
        }
      }
      const str = value.replace(/\n+/g, `$&
${indent}`);
      if (actualString) {
        const test = (tag) => tag.default && tag.tag !== "tag:yaml.org,2002:str" && tag.test?.test(str);
        const { compat, tags } = ctx.doc.schema;
        if (tags.some(test) || compat?.some(test))
          return quotedString(value, ctx);
      }
      return implicitKey ? str : foldFlowLines.foldFlowLines(str, indent, foldFlowLines.FOLD_FLOW, getFoldOptions(ctx, false));
    }
    function stringifyString(item, ctx, onComment, onChompKeep) {
      const { implicitKey, inFlow } = ctx;
      const ss = typeof item.value === "string" ? item : Object.assign({}, item, { value: String(item.value) });
      let { type } = item;
      if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
        if (/[\x00-\x08\x0b-\x1f\x7f-\x9f\u{D800}-\u{DFFF}]/u.test(ss.value))
          type = Scalar.Scalar.QUOTE_DOUBLE;
      }
      const _stringify = (_type) => {
        switch (_type) {
          case Scalar.Scalar.BLOCK_FOLDED:
          case Scalar.Scalar.BLOCK_LITERAL:
            return implicitKey || inFlow ? quotedString(ss.value, ctx) : blockString(ss, ctx, onComment, onChompKeep);
          case Scalar.Scalar.QUOTE_DOUBLE:
            return doubleQuotedString(ss.value, ctx);
          case Scalar.Scalar.QUOTE_SINGLE:
            return singleQuotedString(ss.value, ctx);
          case Scalar.Scalar.PLAIN:
            return plainString(ss, ctx, onComment, onChompKeep);
          default:
            return null;
        }
      };
      let res = _stringify(type);
      if (res === null) {
        const { defaultKeyType, defaultStringType } = ctx.options;
        const t = implicitKey && defaultKeyType || defaultStringType;
        res = _stringify(t);
        if (res === null)
          throw new Error(`Unsupported default string type ${t}`);
      }
      return res;
    }
    exports.stringifyString = stringifyString;
  }
});

// node_modules/yaml/dist/stringify/stringify.js
var require_stringify = __commonJS({
  "node_modules/yaml/dist/stringify/stringify.js"(exports) {
    "use strict";
    var anchors = require_anchors();
    var identity = require_identity();
    var stringifyComment = require_stringifyComment();
    var stringifyString = require_stringifyString();
    function createStringifyContext(doc, options) {
      const opt = Object.assign({
        blockQuote: true,
        commentString: stringifyComment.stringifyComment,
        defaultKeyType: null,
        defaultStringType: "PLAIN",
        directives: null,
        doubleQuotedAsJSON: false,
        doubleQuotedMinMultiLineLength: 40,
        falseStr: "false",
        flowCollectionPadding: true,
        indentSeq: true,
        lineWidth: 80,
        minContentWidth: 20,
        nullStr: "null",
        simpleKeys: false,
        singleQuote: null,
        trailingComma: false,
        trueStr: "true",
        verifyAliasOrder: true
      }, doc.schema.toStringOptions, options);
      let inFlow;
      switch (opt.collectionStyle) {
        case "block":
          inFlow = false;
          break;
        case "flow":
          inFlow = true;
          break;
        default:
          inFlow = null;
      }
      return {
        anchors: /* @__PURE__ */ new Set(),
        doc,
        flowCollectionPadding: opt.flowCollectionPadding ? " " : "",
        indent: "",
        indentStep: typeof opt.indent === "number" ? " ".repeat(opt.indent) : "  ",
        inFlow,
        options: opt
      };
    }
    function getTagObject(tags, item) {
      if (item.tag) {
        const match = tags.filter((t) => t.tag === item.tag);
        if (match.length > 0)
          return match.find((t) => t.format === item.format) ?? match[0];
      }
      let tagObj = void 0;
      let obj;
      if (identity.isScalar(item)) {
        obj = item.value;
        let match = tags.filter((t) => t.identify?.(obj));
        if (match.length > 1) {
          const testMatch = match.filter((t) => t.test);
          if (testMatch.length > 0)
            match = testMatch;
        }
        tagObj = match.find((t) => t.format === item.format) ?? match.find((t) => !t.format);
      } else {
        obj = item;
        tagObj = tags.find((t) => t.nodeClass && obj instanceof t.nodeClass);
      }
      if (!tagObj) {
        const name = obj?.constructor?.name ?? (obj === null ? "null" : typeof obj);
        throw new Error(`Tag not resolved for ${name} value`);
      }
      return tagObj;
    }
    function stringifyProps(node, tagObj, { anchors: anchors$1, doc }) {
      if (!doc.directives)
        return "";
      const props = [];
      const anchor = (identity.isScalar(node) || identity.isCollection(node)) && node.anchor;
      if (anchor && anchors.anchorIsValid(anchor)) {
        anchors$1.add(anchor);
        props.push(`&${anchor}`);
      }
      const tag = node.tag ?? (tagObj.default ? null : tagObj.tag);
      if (tag)
        props.push(doc.directives.tagString(tag));
      return props.join(" ");
    }
    function stringify2(item, ctx, onComment, onChompKeep) {
      if (identity.isPair(item))
        return item.toString(ctx, onComment, onChompKeep);
      if (identity.isAlias(item)) {
        if (ctx.doc.directives)
          return item.toString(ctx);
        if (ctx.resolvedAliases?.has(item)) {
          throw new TypeError(`Cannot stringify circular structure without alias nodes`);
        } else {
          if (ctx.resolvedAliases)
            ctx.resolvedAliases.add(item);
          else
            ctx.resolvedAliases = /* @__PURE__ */ new Set([item]);
          item = item.resolve(ctx.doc);
        }
      }
      let tagObj = void 0;
      const node = identity.isNode(item) ? item : ctx.doc.createNode(item, { onTagObj: (o) => tagObj = o });
      tagObj ?? (tagObj = getTagObject(ctx.doc.schema.tags, node));
      const props = stringifyProps(node, tagObj, ctx);
      if (props.length > 0)
        ctx.indentAtStart = (ctx.indentAtStart ?? 0) + props.length + 1;
      const str = typeof tagObj.stringify === "function" ? tagObj.stringify(node, ctx, onComment, onChompKeep) : identity.isScalar(node) ? stringifyString.stringifyString(node, ctx, onComment, onChompKeep) : node.toString(ctx, onComment, onChompKeep);
      if (!props)
        return str;
      return identity.isScalar(node) || str[0] === "{" || str[0] === "[" ? `${props} ${str}` : `${props}
${ctx.indent}${str}`;
    }
    exports.createStringifyContext = createStringifyContext;
    exports.stringify = stringify2;
  }
});

// node_modules/yaml/dist/stringify/stringifyPair.js
var require_stringifyPair = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyPair.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var stringify2 = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyPair({ key, value }, ctx, onComment, onChompKeep) {
      const { allNullValues, doc, indent, indentStep, options: { commentString, indentSeq, simpleKeys } } = ctx;
      let keyComment = identity.isNode(key) && key.comment || null;
      if (simpleKeys) {
        if (keyComment) {
          throw new Error("With simple keys, key nodes cannot have comments");
        }
        if (identity.isCollection(key) || !identity.isNode(key) && typeof key === "object") {
          const msg = "With simple keys, collection cannot be used as a key value";
          throw new Error(msg);
        }
      }
      let explicitKey = !simpleKeys && (!key || keyComment && value == null && !ctx.inFlow || identity.isCollection(key) || (identity.isScalar(key) ? key.type === Scalar.Scalar.BLOCK_FOLDED || key.type === Scalar.Scalar.BLOCK_LITERAL : typeof key === "object"));
      ctx = Object.assign({}, ctx, {
        allNullValues: false,
        implicitKey: !explicitKey && (simpleKeys || !allNullValues),
        indent: indent + indentStep
      });
      let keyCommentDone = false;
      let chompKeep = false;
      let str = stringify2.stringify(key, ctx, () => keyCommentDone = true, () => chompKeep = true);
      if (!explicitKey && !ctx.inFlow && str.length > 1024) {
        if (simpleKeys)
          throw new Error("With simple keys, single line scalar must not span more than 1024 characters");
        explicitKey = true;
      }
      if (ctx.inFlow) {
        if (allNullValues || value == null) {
          if (keyCommentDone && onComment)
            onComment();
          return str === "" ? "?" : explicitKey ? `? ${str}` : str;
        }
      } else if (allNullValues && !simpleKeys || value == null && explicitKey) {
        str = `? ${str}`;
        if (keyComment && !keyCommentDone) {
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        } else if (chompKeep && onChompKeep)
          onChompKeep();
        return str;
      }
      if (keyCommentDone)
        keyComment = null;
      if (explicitKey) {
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
        str = `? ${str}
${indent}:`;
      } else {
        str = `${str}:`;
        if (keyComment)
          str += stringifyComment.lineComment(str, ctx.indent, commentString(keyComment));
      }
      let vsb, vcb, valueComment;
      if (identity.isNode(value)) {
        vsb = !!value.spaceBefore;
        vcb = value.commentBefore;
        valueComment = value.comment;
      } else {
        vsb = false;
        vcb = null;
        valueComment = null;
        if (value && typeof value === "object")
          value = doc.createNode(value);
      }
      ctx.implicitKey = false;
      if (!explicitKey && !keyComment && identity.isScalar(value))
        ctx.indentAtStart = str.length + 1;
      chompKeep = false;
      if (!indentSeq && indentStep.length >= 2 && !ctx.inFlow && !explicitKey && identity.isSeq(value) && !value.flow && !value.tag && !value.anchor) {
        ctx.indent = ctx.indent.substring(2);
      }
      let valueCommentDone = false;
      const valueStr = stringify2.stringify(value, ctx, () => valueCommentDone = true, () => chompKeep = true);
      let ws = " ";
      if (keyComment || vsb || vcb) {
        ws = vsb ? "\n" : "";
        if (vcb) {
          const cs = commentString(vcb);
          ws += `
${stringifyComment.indentComment(cs, ctx.indent)}`;
        }
        if (valueStr === "" && !ctx.inFlow) {
          if (ws === "\n" && valueComment)
            ws = "\n\n";
        } else {
          ws += `
${ctx.indent}`;
        }
      } else if (!explicitKey && identity.isCollection(value)) {
        const vs0 = valueStr[0];
        const nl0 = valueStr.indexOf("\n");
        const hasNewline = nl0 !== -1;
        const flow = ctx.inFlow ?? value.flow ?? value.items.length === 0;
        if (hasNewline || !flow) {
          let hasPropsLine = false;
          if (hasNewline && (vs0 === "&" || vs0 === "!")) {
            let sp0 = valueStr.indexOf(" ");
            if (vs0 === "&" && sp0 !== -1 && sp0 < nl0 && valueStr[sp0 + 1] === "!") {
              sp0 = valueStr.indexOf(" ", sp0 + 1);
            }
            if (sp0 === -1 || nl0 < sp0)
              hasPropsLine = true;
          }
          if (!hasPropsLine)
            ws = `
${ctx.indent}`;
        }
      } else if (valueStr === "" || valueStr[0] === "\n") {
        ws = "";
      }
      str += ws + valueStr;
      if (ctx.inFlow) {
        if (valueCommentDone && onComment)
          onComment();
      } else if (valueComment && !valueCommentDone) {
        str += stringifyComment.lineComment(str, ctx.indent, commentString(valueComment));
      } else if (chompKeep && onChompKeep) {
        onChompKeep();
      }
      return str;
    }
    exports.stringifyPair = stringifyPair;
  }
});

// node_modules/yaml/dist/log.js
var require_log = __commonJS({
  "node_modules/yaml/dist/log.js"(exports) {
    "use strict";
    var node_process = __require("process");
    function debug(logLevel, ...messages) {
      if (logLevel === "debug")
        console.log(...messages);
    }
    function warn(logLevel, warning) {
      if (logLevel === "debug" || logLevel === "warn") {
        if (typeof node_process.emitWarning === "function")
          node_process.emitWarning(warning);
        else
          console.warn(warning);
      }
    }
    exports.debug = debug;
    exports.warn = warn;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/merge.js
var require_merge = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/merge.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var MERGE_KEY = "<<";
    var merge = {
      identify: (value) => value === MERGE_KEY || typeof value === "symbol" && value.description === MERGE_KEY,
      default: "key",
      tag: "tag:yaml.org,2002:merge",
      test: /^<<$/,
      resolve: () => Object.assign(new Scalar.Scalar(Symbol(MERGE_KEY)), {
        addToJSMap: addMergeToJSMap
      }),
      stringify: () => MERGE_KEY
    };
    var isMergeKey = (ctx, key) => (merge.identify(key) || identity.isScalar(key) && (!key.type || key.type === Scalar.Scalar.PLAIN) && merge.identify(key.value)) && ctx?.doc.schema.tags.some((tag) => tag.tag === merge.tag && tag.default);
    function addMergeToJSMap(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (identity.isSeq(source))
        for (const it of source.items)
          mergeValue(ctx, map, it);
      else if (Array.isArray(source))
        for (const it of source)
          mergeValue(ctx, map, it);
      else
        mergeValue(ctx, map, source);
    }
    function mergeValue(ctx, map, value) {
      const source = resolveAliasValue(ctx, value);
      if (!identity.isMap(source))
        throw new Error("Merge sources must be maps or map aliases");
      const srcMap = source.toJSON(null, ctx, Map);
      for (const [key, value2] of srcMap) {
        if (map instanceof Map) {
          if (!map.has(key))
            map.set(key, value2);
        } else if (map instanceof Set) {
          map.add(key);
        } else if (!Object.prototype.hasOwnProperty.call(map, key)) {
          Object.defineProperty(map, key, {
            value: value2,
            writable: true,
            enumerable: true,
            configurable: true
          });
        }
      }
      return map;
    }
    function resolveAliasValue(ctx, value) {
      return ctx && identity.isAlias(value) ? value.resolve(ctx.doc, ctx) : value;
    }
    exports.addMergeToJSMap = addMergeToJSMap;
    exports.isMergeKey = isMergeKey;
    exports.merge = merge;
  }
});

// node_modules/yaml/dist/nodes/addPairToJSMap.js
var require_addPairToJSMap = __commonJS({
  "node_modules/yaml/dist/nodes/addPairToJSMap.js"(exports) {
    "use strict";
    var log = require_log();
    var merge = require_merge();
    var stringify2 = require_stringify();
    var identity = require_identity();
    var toJS = require_toJS();
    function addPairToJSMap(ctx, map, { key, value }) {
      if (identity.isNode(key) && key.addToJSMap)
        key.addToJSMap(ctx, map, value);
      else if (merge.isMergeKey(ctx, key))
        merge.addMergeToJSMap(ctx, map, value);
      else {
        const jsKey = toJS.toJS(key, "", ctx);
        if (map instanceof Map) {
          map.set(jsKey, toJS.toJS(value, jsKey, ctx));
        } else if (map instanceof Set) {
          map.add(jsKey);
        } else {
          const stringKey = stringifyKey(key, jsKey, ctx);
          const jsValue = toJS.toJS(value, stringKey, ctx);
          if (stringKey in map)
            Object.defineProperty(map, stringKey, {
              value: jsValue,
              writable: true,
              enumerable: true,
              configurable: true
            });
          else
            map[stringKey] = jsValue;
        }
      }
      return map;
    }
    function stringifyKey(key, jsKey, ctx) {
      if (jsKey === null)
        return "";
      if (typeof jsKey !== "object")
        return String(jsKey);
      if (identity.isNode(key) && ctx?.doc) {
        const strCtx = stringify2.createStringifyContext(ctx.doc, {});
        strCtx.anchors = /* @__PURE__ */ new Set();
        for (const node of ctx.anchors.keys())
          strCtx.anchors.add(node.anchor);
        strCtx.inFlow = true;
        strCtx.inStringifyKey = true;
        const strKey = key.toString(strCtx);
        if (!ctx.mapKeyWarned) {
          let jsonStr = JSON.stringify(strKey);
          if (jsonStr.length > 40)
            jsonStr = jsonStr.substring(0, 36) + '..."';
          log.warn(ctx.doc.options.logLevel, `Keys with collection values will be stringified due to JS Object restrictions: ${jsonStr}. Set mapAsMap: true to use object keys.`);
          ctx.mapKeyWarned = true;
        }
        return strKey;
      }
      return JSON.stringify(jsKey);
    }
    exports.addPairToJSMap = addPairToJSMap;
  }
});

// node_modules/yaml/dist/nodes/Pair.js
var require_Pair = __commonJS({
  "node_modules/yaml/dist/nodes/Pair.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var stringifyPair = require_stringifyPair();
    var addPairToJSMap = require_addPairToJSMap();
    var identity = require_identity();
    function createPair(key, value, ctx) {
      const k = createNode.createNode(key, void 0, ctx);
      const v = createNode.createNode(value, void 0, ctx);
      return new Pair(k, v);
    }
    var Pair = class _Pair {
      constructor(key, value = null) {
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.PAIR });
        this.key = key;
        this.value = value;
      }
      clone(schema) {
        let { key, value } = this;
        if (identity.isNode(key))
          key = key.clone(schema);
        if (identity.isNode(value))
          value = value.clone(schema);
        return new _Pair(key, value);
      }
      toJSON(_, ctx) {
        const pair = ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        return addPairToJSMap.addPairToJSMap(ctx, pair, this);
      }
      toString(ctx, onComment, onChompKeep) {
        return ctx?.doc ? stringifyPair.stringifyPair(this, ctx, onComment, onChompKeep) : JSON.stringify(this);
      }
    };
    exports.Pair = Pair;
    exports.createPair = createPair;
  }
});

// node_modules/yaml/dist/stringify/stringifyCollection.js
var require_stringifyCollection = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyCollection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var stringify2 = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyCollection(collection, ctx, options) {
      const flow = ctx.inFlow ?? collection.flow;
      const stringify3 = flow ? stringifyFlowCollection : stringifyBlockCollection;
      return stringify3(collection, ctx, options);
    }
    function stringifyBlockCollection({ comment, items }, ctx, { blockItemPrefix, flowChars, itemIndent, onChompKeep, onComment }) {
      const { indent, options: { commentString } } = ctx;
      const itemCtx = Object.assign({}, ctx, { indent: itemIndent, type: null });
      let chompKeep = false;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment2 = null;
        if (identity.isNode(item)) {
          if (!chompKeep && item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, chompKeep);
          if (item.comment)
            comment2 = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (!chompKeep && ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, chompKeep);
          }
        }
        chompKeep = false;
        let str2 = stringify2.stringify(item, itemCtx, () => comment2 = null, () => chompKeep = true);
        if (comment2)
          str2 += stringifyComment.lineComment(str2, itemIndent, commentString(comment2));
        if (chompKeep && comment2)
          chompKeep = false;
        lines.push(blockItemPrefix + str2);
      }
      let str;
      if (lines.length === 0) {
        str = flowChars.start + flowChars.end;
      } else {
        str = lines[0];
        for (let i = 1; i < lines.length; ++i) {
          const line = lines[i];
          str += line ? `
${indent}${line}` : "\n";
        }
      }
      if (comment) {
        str += "\n" + stringifyComment.indentComment(commentString(comment), indent);
        if (onComment)
          onComment();
      } else if (chompKeep && onChompKeep)
        onChompKeep();
      return str;
    }
    function stringifyFlowCollection({ items }, ctx, { flowChars, itemIndent }) {
      const { indent, indentStep, flowCollectionPadding: fcPadding, options: { commentString } } = ctx;
      itemIndent += indentStep;
      const itemCtx = Object.assign({}, ctx, {
        indent: itemIndent,
        inFlow: true,
        type: null
      });
      let reqNewline = false;
      let linesAtValue = 0;
      const lines = [];
      for (let i = 0; i < items.length; ++i) {
        const item = items[i];
        let comment = null;
        if (identity.isNode(item)) {
          if (item.spaceBefore)
            lines.push("");
          addCommentBefore(ctx, lines, item.commentBefore, false);
          if (item.comment)
            comment = item.comment;
        } else if (identity.isPair(item)) {
          const ik = identity.isNode(item.key) ? item.key : null;
          if (ik) {
            if (ik.spaceBefore)
              lines.push("");
            addCommentBefore(ctx, lines, ik.commentBefore, false);
            if (ik.comment)
              reqNewline = true;
          }
          const iv = identity.isNode(item.value) ? item.value : null;
          if (iv) {
            if (iv.comment)
              comment = iv.comment;
            if (iv.commentBefore)
              reqNewline = true;
          } else if (item.value == null && ik?.comment) {
            comment = ik.comment;
          }
        }
        if (comment)
          reqNewline = true;
        let str = stringify2.stringify(item, itemCtx, () => comment = null);
        reqNewline || (reqNewline = lines.length > linesAtValue || str.includes("\n"));
        if (i < items.length - 1) {
          str += ",";
        } else if (ctx.options.trailingComma) {
          if (ctx.options.lineWidth > 0) {
            reqNewline || (reqNewline = lines.reduce((sum2, line) => sum2 + line.length + 2, 2) + (str.length + 2) > ctx.options.lineWidth);
          }
          if (reqNewline) {
            str += ",";
          }
        }
        if (comment)
          str += stringifyComment.lineComment(str, itemIndent, commentString(comment));
        lines.push(str);
        linesAtValue = lines.length;
      }
      const { start: start2, end } = flowChars;
      if (lines.length === 0) {
        return start2 + end;
      } else {
        if (!reqNewline) {
          const len = lines.reduce((sum2, line) => sum2 + line.length + 2, 2);
          reqNewline = ctx.options.lineWidth > 0 && len > ctx.options.lineWidth;
        }
        if (reqNewline) {
          let str = start2;
          for (const line of lines)
            str += line ? `
${indentStep}${indent}${line}` : "\n";
          return `${str}
${indent}${end}`;
        } else {
          return `${start2}${fcPadding}${lines.join(" ")}${fcPadding}${end}`;
        }
      }
    }
    function addCommentBefore({ indent, options: { commentString } }, lines, comment, chompKeep) {
      if (comment && chompKeep)
        comment = comment.replace(/^\n+/, "");
      if (comment) {
        const ic = stringifyComment.indentComment(commentString(comment), indent);
        lines.push(ic.trimStart());
      }
    }
    exports.stringifyCollection = stringifyCollection;
  }
});

// node_modules/yaml/dist/nodes/YAMLMap.js
var require_YAMLMap = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLMap.js"(exports) {
    "use strict";
    var stringifyCollection = require_stringifyCollection();
    var addPairToJSMap = require_addPairToJSMap();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    function findPair(items, key) {
      const k = identity.isScalar(key) ? key.value : key;
      for (const it of items) {
        if (identity.isPair(it)) {
          if (it.key === key || it.key === k)
            return it;
          if (identity.isScalar(it.key) && it.key.value === k)
            return it;
        }
      }
      return void 0;
    }
    var YAMLMap = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:map";
      }
      constructor(schema) {
        super(identity.MAP, schema);
        this.items = [];
      }
      /**
       * A generic collection parsing method that can be extended
       * to other node classes that inherit from YAMLMap
       */
      static from(schema, obj, ctx) {
        const { keepUndefined, replacer } = ctx;
        const map = new this(schema);
        const add = (key, value) => {
          if (typeof replacer === "function")
            value = replacer.call(obj, key, value);
          else if (Array.isArray(replacer) && !replacer.includes(key))
            return;
          if (value !== void 0 || keepUndefined)
            map.items.push(Pair.createPair(key, value, ctx));
        };
        if (obj instanceof Map) {
          for (const [key, value] of obj)
            add(key, value);
        } else if (obj && typeof obj === "object") {
          for (const key of Object.keys(obj))
            add(key, obj[key]);
        }
        if (typeof schema.sortMapEntries === "function") {
          map.items.sort(schema.sortMapEntries);
        }
        return map;
      }
      /**
       * Adds a value to the collection.
       *
       * @param overwrite - If not set `true`, using a key that is already in the
       *   collection will throw. Otherwise, overwrites the previous value.
       */
      add(pair, overwrite) {
        let _pair;
        if (identity.isPair(pair))
          _pair = pair;
        else if (!pair || typeof pair !== "object" || !("key" in pair)) {
          _pair = new Pair.Pair(pair, pair?.value);
        } else
          _pair = new Pair.Pair(pair.key, pair.value);
        const prev = findPair(this.items, _pair.key);
        const sortEntries = this.schema?.sortMapEntries;
        if (prev) {
          if (!overwrite)
            throw new Error(`Key ${_pair.key} already set`);
          if (identity.isScalar(prev.value) && Scalar.isScalarValue(_pair.value))
            prev.value.value = _pair.value;
          else
            prev.value = _pair.value;
        } else if (sortEntries) {
          const i = this.items.findIndex((item) => sortEntries(_pair, item) < 0);
          if (i === -1)
            this.items.push(_pair);
          else
            this.items.splice(i, 0, _pair);
        } else {
          this.items.push(_pair);
        }
      }
      delete(key) {
        const it = findPair(this.items, key);
        if (!it)
          return false;
        const del = this.items.splice(this.items.indexOf(it), 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const it = findPair(this.items, key);
        const node = it?.value;
        return (!keepScalar && identity.isScalar(node) ? node.value : node) ?? void 0;
      }
      has(key) {
        return !!findPair(this.items, key);
      }
      set(key, value) {
        this.add(new Pair.Pair(key, value), true);
      }
      /**
       * @param ctx - Conversion context, originally set in Document#toJS()
       * @param {Class} Type - If set, forces the returned collection type
       * @returns Instance of Type, Map, or Object
       */
      toJSON(_, ctx, Type) {
        const map = Type ? new Type() : ctx?.mapAsMap ? /* @__PURE__ */ new Map() : {};
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const item of this.items)
          addPairToJSMap.addPairToJSMap(ctx, map, item);
        return map;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        for (const item of this.items) {
          if (!identity.isPair(item))
            throw new Error(`Map items must all be pairs; found ${JSON.stringify(item)} instead`);
        }
        if (!ctx.allNullValues && this.hasAllNullValues(false))
          ctx = Object.assign({}, ctx, { allNullValues: true });
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "",
          flowChars: { start: "{", end: "}" },
          itemIndent: ctx.indent || "",
          onChompKeep,
          onComment
        });
      }
    };
    exports.YAMLMap = YAMLMap;
    exports.findPair = findPair;
  }
});

// node_modules/yaml/dist/schema/common/map.js
var require_map = __commonJS({
  "node_modules/yaml/dist/schema/common/map.js"(exports) {
    "use strict";
    var identity = require_identity();
    var YAMLMap = require_YAMLMap();
    var map = {
      collection: "map",
      default: true,
      nodeClass: YAMLMap.YAMLMap,
      tag: "tag:yaml.org,2002:map",
      resolve(map2, onError) {
        if (!identity.isMap(map2))
          onError("Expected a mapping for this tag");
        return map2;
      },
      createNode: (schema, obj, ctx) => YAMLMap.YAMLMap.from(schema, obj, ctx)
    };
    exports.map = map;
  }
});

// node_modules/yaml/dist/nodes/YAMLSeq.js
var require_YAMLSeq = __commonJS({
  "node_modules/yaml/dist/nodes/YAMLSeq.js"(exports) {
    "use strict";
    var createNode = require_createNode();
    var stringifyCollection = require_stringifyCollection();
    var Collection = require_Collection();
    var identity = require_identity();
    var Scalar = require_Scalar();
    var toJS = require_toJS();
    var YAMLSeq = class extends Collection.Collection {
      static get tagName() {
        return "tag:yaml.org,2002:seq";
      }
      constructor(schema) {
        super(identity.SEQ, schema);
        this.items = [];
      }
      add(value) {
        this.items.push(value);
      }
      /**
       * Removes a value from the collection.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       *
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return false;
        const del = this.items.splice(idx, 1);
        return del.length > 0;
      }
      get(key, keepScalar) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          return void 0;
        const it = this.items[idx];
        return !keepScalar && identity.isScalar(it) ? it.value : it;
      }
      /**
       * Checks if the collection includes a value with the key `key`.
       *
       * `key` must contain a representation of an integer for this to succeed.
       * It may be wrapped in a `Scalar`.
       */
      has(key) {
        const idx = asItemIndex(key);
        return typeof idx === "number" && idx < this.items.length;
      }
      /**
       * Sets a value in this collection. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       *
       * If `key` does not contain a representation of an integer, this will throw.
       * It may be wrapped in a `Scalar`.
       */
      set(key, value) {
        const idx = asItemIndex(key);
        if (typeof idx !== "number")
          throw new Error(`Expected a valid index, not ${key}.`);
        const prev = this.items[idx];
        if (identity.isScalar(prev) && Scalar.isScalarValue(value))
          prev.value = value;
        else
          this.items[idx] = value;
      }
      toJSON(_, ctx) {
        const seq = [];
        if (ctx?.onCreate)
          ctx.onCreate(seq);
        let i = 0;
        for (const item of this.items)
          seq.push(toJS.toJS(item, String(i++), ctx));
        return seq;
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        return stringifyCollection.stringifyCollection(this, ctx, {
          blockItemPrefix: "- ",
          flowChars: { start: "[", end: "]" },
          itemIndent: (ctx.indent || "") + "  ",
          onChompKeep,
          onComment
        });
      }
      static from(schema, obj, ctx) {
        const { replacer } = ctx;
        const seq = new this(schema);
        if (obj && Symbol.iterator in Object(obj)) {
          let i = 0;
          for (let it of obj) {
            if (typeof replacer === "function") {
              const key = obj instanceof Set ? it : String(i++);
              it = replacer.call(obj, key, it);
            }
            seq.items.push(createNode.createNode(it, void 0, ctx));
          }
        }
        return seq;
      }
    };
    function asItemIndex(key) {
      let idx = identity.isScalar(key) ? key.value : key;
      if (idx && typeof idx === "string")
        idx = Number(idx);
      return typeof idx === "number" && Number.isInteger(idx) && idx >= 0 ? idx : null;
    }
    exports.YAMLSeq = YAMLSeq;
  }
});

// node_modules/yaml/dist/schema/common/seq.js
var require_seq = __commonJS({
  "node_modules/yaml/dist/schema/common/seq.js"(exports) {
    "use strict";
    var identity = require_identity();
    var YAMLSeq = require_YAMLSeq();
    var seq = {
      collection: "seq",
      default: true,
      nodeClass: YAMLSeq.YAMLSeq,
      tag: "tag:yaml.org,2002:seq",
      resolve(seq2, onError) {
        if (!identity.isSeq(seq2))
          onError("Expected a sequence for this tag");
        return seq2;
      },
      createNode: (schema, obj, ctx) => YAMLSeq.YAMLSeq.from(schema, obj, ctx)
    };
    exports.seq = seq;
  }
});

// node_modules/yaml/dist/schema/common/string.js
var require_string = __commonJS({
  "node_modules/yaml/dist/schema/common/string.js"(exports) {
    "use strict";
    var stringifyString = require_stringifyString();
    var string = {
      identify: (value) => typeof value === "string",
      default: true,
      tag: "tag:yaml.org,2002:str",
      resolve: (str) => str,
      stringify(item, ctx, onComment, onChompKeep) {
        ctx = Object.assign({ actualString: true }, ctx);
        return stringifyString.stringifyString(item, ctx, onComment, onChompKeep);
      }
    };
    exports.string = string;
  }
});

// node_modules/yaml/dist/schema/common/null.js
var require_null = __commonJS({
  "node_modules/yaml/dist/schema/common/null.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var nullTag = {
      identify: (value) => value == null,
      createNode: () => new Scalar.Scalar(null),
      default: true,
      tag: "tag:yaml.org,2002:null",
      test: /^(?:~|[Nn]ull|NULL)?$/,
      resolve: () => new Scalar.Scalar(null),
      stringify: ({ source }, ctx) => typeof source === "string" && nullTag.test.test(source) ? source : ctx.options.nullStr
    };
    exports.nullTag = nullTag;
  }
});

// node_modules/yaml/dist/schema/core/bool.js
var require_bool = __commonJS({
  "node_modules/yaml/dist/schema/core/bool.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var boolTag = {
      identify: (value) => typeof value === "boolean",
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:[Tt]rue|TRUE|[Ff]alse|FALSE)$/,
      resolve: (str) => new Scalar.Scalar(str[0] === "t" || str[0] === "T"),
      stringify({ source, value }, ctx) {
        if (source && boolTag.test.test(source)) {
          const sv = source[0] === "t" || source[0] === "T";
          if (value === sv)
            return source;
        }
        return value ? ctx.options.trueStr : ctx.options.falseStr;
      }
    };
    exports.boolTag = boolTag;
  }
});

// node_modules/yaml/dist/stringify/stringifyNumber.js
var require_stringifyNumber = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyNumber.js"(exports) {
    "use strict";
    function stringifyNumber({ format, minFractionDigits, tag, value }) {
      if (typeof value === "bigint")
        return String(value);
      const num = typeof value === "number" ? value : Number(value);
      if (!isFinite(num))
        return isNaN(num) ? ".nan" : num < 0 ? "-.inf" : ".inf";
      let n2 = Object.is(value, -0) ? "-0" : JSON.stringify(value);
      if (!format && minFractionDigits && (!tag || tag === "tag:yaml.org,2002:float") && /^-?\d/.test(n2) && !n2.includes("e")) {
        let i = n2.indexOf(".");
        if (i < 0) {
          i = n2.length;
          n2 += ".";
        }
        let d = minFractionDigits - (n2.length - i - 1);
        while (d-- > 0)
          n2 += "0";
      }
      return n2;
    }
    exports.stringifyNumber = stringifyNumber;
  }
});

// node_modules/yaml/dist/schema/core/float.js
var require_float = __commonJS({
  "node_modules/yaml/dist/schema/core/float.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+(?:\.[0-9]*)?)[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:\.[0-9]+|[0-9]+\.[0-9]*)$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str));
        const dot = str.indexOf(".");
        if (dot !== -1 && str[str.length - 1] === "0")
          node.minFractionDigits = str.length - dot - 1;
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports.float = float;
    exports.floatExp = floatExp;
    exports.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/core/int.js
var require_int = __commonJS({
  "node_modules/yaml/dist/schema/core/int.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    var intResolve = (str, offset, radix, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str.substring(offset), radix);
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value) && value >= 0)
        return prefix + value.toString(radix);
      return stringifyNumber.stringifyNumber(node);
    }
    var intOct = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^0o[0-7]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 8, opt),
      stringify: (node) => intStringify(node, 8, "0o")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: (value) => intIdentify(value) && value >= 0,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^0x[0-9a-fA-F]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports.int = int;
    exports.intHex = intHex;
    exports.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/core/schema.js
var require_schema = __commonJS({
  "node_modules/yaml/dist/schema/core/schema.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.boolTag,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float
    ];
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/json/schema.js
var require_schema2 = __commonJS({
  "node_modules/yaml/dist/schema/json/schema.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var map = require_map();
    var seq = require_seq();
    function intIdentify(value) {
      return typeof value === "bigint" || Number.isInteger(value);
    }
    var stringifyJSON = ({ value }) => JSON.stringify(value);
    var jsonScalars = [
      {
        identify: (value) => typeof value === "string",
        default: true,
        tag: "tag:yaml.org,2002:str",
        resolve: (str) => str,
        stringify: stringifyJSON
      },
      {
        identify: (value) => value == null,
        createNode: () => new Scalar.Scalar(null),
        default: true,
        tag: "tag:yaml.org,2002:null",
        test: /^null$/,
        resolve: () => null,
        stringify: stringifyJSON
      },
      {
        identify: (value) => typeof value === "boolean",
        default: true,
        tag: "tag:yaml.org,2002:bool",
        test: /^true$|^false$/,
        resolve: (str) => str === "true",
        stringify: stringifyJSON
      },
      {
        identify: intIdentify,
        default: true,
        tag: "tag:yaml.org,2002:int",
        test: /^-?(?:0|[1-9][0-9]*)$/,
        resolve: (str, _onError, { intAsBigInt }) => intAsBigInt ? BigInt(str) : parseInt(str, 10),
        stringify: ({ value }) => intIdentify(value) ? value.toString() : JSON.stringify(value)
      },
      {
        identify: (value) => typeof value === "number",
        default: true,
        tag: "tag:yaml.org,2002:float",
        test: /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]*)?(?:[eE][-+]?[0-9]+)?$/,
        resolve: (str) => parseFloat(str),
        stringify: stringifyJSON
      }
    ];
    var jsonError = {
      default: true,
      tag: "",
      test: /^/,
      resolve(str, onError) {
        onError(`Unresolved plain scalar ${JSON.stringify(str)}`);
        return str;
      }
    };
    var schema = [map.map, seq.seq].concat(jsonScalars, jsonError);
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/binary.js
var require_binary = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/binary.js"(exports) {
    "use strict";
    var node_buffer = __require("buffer");
    var Scalar = require_Scalar();
    var stringifyString = require_stringifyString();
    var binary = {
      identify: (value) => value instanceof Uint8Array,
      // Buffer inherits from Uint8Array
      default: false,
      tag: "tag:yaml.org,2002:binary",
      /**
       * Returns a Buffer in node and an Uint8Array in browsers
       *
       * To use the resulting buffer as an image, you'll want to do something like:
       *
       *   const blob = new Blob([buffer], { type: 'image/jpeg' })
       *   document.querySelector('#photo').src = URL.createObjectURL(blob)
       */
      resolve(src, onError) {
        if (typeof node_buffer.Buffer === "function") {
          return node_buffer.Buffer.from(src, "base64");
        } else if (typeof atob === "function") {
          const str = atob(src.replace(/[\n\r]/g, ""));
          const buffer = new Uint8Array(str.length);
          for (let i = 0; i < str.length; ++i)
            buffer[i] = str.charCodeAt(i);
          return buffer;
        } else {
          onError("This environment does not support reading binary tags; either Buffer or atob is required");
          return src;
        }
      },
      stringify({ comment, type, value }, ctx, onComment, onChompKeep) {
        if (!value)
          return "";
        const buf = value;
        let str;
        if (typeof node_buffer.Buffer === "function") {
          str = buf instanceof node_buffer.Buffer ? buf.toString("base64") : node_buffer.Buffer.from(buf.buffer).toString("base64");
        } else if (typeof btoa === "function") {
          let s = "";
          for (let i = 0; i < buf.length; ++i)
            s += String.fromCharCode(buf[i]);
          str = btoa(s);
        } else {
          throw new Error("This environment does not support writing binary tags; either Buffer or btoa is required");
        }
        type ?? (type = Scalar.Scalar.BLOCK_LITERAL);
        if (type !== Scalar.Scalar.QUOTE_DOUBLE) {
          const lineWidth = Math.max(ctx.options.lineWidth - ctx.indent.length, ctx.options.minContentWidth);
          const n2 = Math.ceil(str.length / lineWidth);
          const lines = new Array(n2);
          for (let i = 0, o = 0; i < n2; ++i, o += lineWidth) {
            lines[i] = str.substr(o, lineWidth);
          }
          str = lines.join(type === Scalar.Scalar.BLOCK_LITERAL ? "\n" : " ");
        }
        return stringifyString.stringifyString({ comment, type, value: str }, ctx, onComment, onChompKeep);
      }
    };
    exports.binary = binary;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/pairs.js
var require_pairs = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/pairs.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLSeq = require_YAMLSeq();
    function resolvePairs(seq, onError) {
      if (identity.isSeq(seq)) {
        for (let i = 0; i < seq.items.length; ++i) {
          let item = seq.items[i];
          if (identity.isPair(item))
            continue;
          else if (identity.isMap(item)) {
            if (item.items.length > 1)
              onError("Each pair must have its own sequence indicator");
            const pair = item.items[0] || new Pair.Pair(new Scalar.Scalar(null));
            if (item.commentBefore)
              pair.key.commentBefore = pair.key.commentBefore ? `${item.commentBefore}
${pair.key.commentBefore}` : item.commentBefore;
            if (item.comment) {
              const cn = pair.value ?? pair.key;
              cn.comment = cn.comment ? `${item.comment}
${cn.comment}` : item.comment;
            }
            item = pair;
          }
          seq.items[i] = identity.isPair(item) ? item : new Pair.Pair(item);
        }
      } else
        onError("Expected a sequence for this tag");
      return seq;
    }
    function createPairs(schema, iterable, ctx) {
      const { replacer } = ctx;
      const pairs2 = new YAMLSeq.YAMLSeq(schema);
      pairs2.tag = "tag:yaml.org,2002:pairs";
      let i = 0;
      if (iterable && Symbol.iterator in Object(iterable))
        for (let it of iterable) {
          if (typeof replacer === "function")
            it = replacer.call(iterable, String(i++), it);
          let key, value;
          if (Array.isArray(it)) {
            if (it.length === 2) {
              key = it[0];
              value = it[1];
            } else
              throw new TypeError(`Expected [key, value] tuple: ${it}`);
          } else if (it && it instanceof Object) {
            const keys = Object.keys(it);
            if (keys.length === 1) {
              key = keys[0];
              value = it[key];
            } else {
              throw new TypeError(`Expected tuple with one key, not ${keys.length} keys`);
            }
          } else {
            key = it;
          }
          pairs2.items.push(Pair.createPair(key, value, ctx));
        }
      return pairs2;
    }
    var pairs = {
      collection: "seq",
      default: false,
      tag: "tag:yaml.org,2002:pairs",
      resolve: resolvePairs,
      createNode: createPairs
    };
    exports.createPairs = createPairs;
    exports.pairs = pairs;
    exports.resolvePairs = resolvePairs;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/omap.js
var require_omap = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/omap.js"(exports) {
    "use strict";
    var identity = require_identity();
    var toJS = require_toJS();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var pairs = require_pairs();
    var YAMLOMap = class _YAMLOMap extends YAMLSeq.YAMLSeq {
      constructor() {
        super();
        this.add = YAMLMap.YAMLMap.prototype.add.bind(this);
        this.delete = YAMLMap.YAMLMap.prototype.delete.bind(this);
        this.get = YAMLMap.YAMLMap.prototype.get.bind(this);
        this.has = YAMLMap.YAMLMap.prototype.has.bind(this);
        this.set = YAMLMap.YAMLMap.prototype.set.bind(this);
        this.tag = _YAMLOMap.tag;
      }
      /**
       * If `ctx` is given, the return type is actually `Map<unknown, unknown>`,
       * but TypeScript won't allow widening the signature of a child method.
       */
      toJSON(_, ctx) {
        if (!ctx)
          return super.toJSON(_);
        const map = /* @__PURE__ */ new Map();
        if (ctx?.onCreate)
          ctx.onCreate(map);
        for (const pair of this.items) {
          let key, value;
          if (identity.isPair(pair)) {
            key = toJS.toJS(pair.key, "", ctx);
            value = toJS.toJS(pair.value, key, ctx);
          } else {
            key = toJS.toJS(pair, "", ctx);
          }
          if (map.has(key))
            throw new Error("Ordered maps must not include duplicate keys");
          map.set(key, value);
        }
        return map;
      }
      static from(schema, iterable, ctx) {
        const pairs$1 = pairs.createPairs(schema, iterable, ctx);
        const omap2 = new this();
        omap2.items = pairs$1.items;
        return omap2;
      }
    };
    YAMLOMap.tag = "tag:yaml.org,2002:omap";
    var omap = {
      collection: "seq",
      identify: (value) => value instanceof Map,
      nodeClass: YAMLOMap,
      default: false,
      tag: "tag:yaml.org,2002:omap",
      resolve(seq, onError) {
        const pairs$1 = pairs.resolvePairs(seq, onError);
        const seenKeys = [];
        for (const { key } of pairs$1.items) {
          if (identity.isScalar(key)) {
            if (seenKeys.includes(key.value)) {
              onError(`Ordered maps must not include duplicate keys: ${key.value}`);
            } else {
              seenKeys.push(key.value);
            }
          }
        }
        return Object.assign(new YAMLOMap(), pairs$1);
      },
      createNode: (schema, iterable, ctx) => YAMLOMap.from(schema, iterable, ctx)
    };
    exports.YAMLOMap = YAMLOMap;
    exports.omap = omap;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/bool.js
var require_bool2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/bool.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    function boolStringify({ value, source }, ctx) {
      const boolObj = value ? trueTag : falseTag;
      if (source && boolObj.test.test(source))
        return source;
      return value ? ctx.options.trueStr : ctx.options.falseStr;
    }
    var trueTag = {
      identify: (value) => value === true,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:Y|y|[Yy]es|YES|[Tt]rue|TRUE|[Oo]n|ON)$/,
      resolve: () => new Scalar.Scalar(true),
      stringify: boolStringify
    };
    var falseTag = {
      identify: (value) => value === false,
      default: true,
      tag: "tag:yaml.org,2002:bool",
      test: /^(?:N|n|[Nn]o|NO|[Ff]alse|FALSE|[Oo]ff|OFF)$/,
      resolve: () => new Scalar.Scalar(false),
      stringify: boolStringify
    };
    exports.falseTag = falseTag;
    exports.trueTag = trueTag;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/float.js
var require_float2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/float.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var stringifyNumber = require_stringifyNumber();
    var floatNaN = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^(?:[-+]?\.(?:inf|Inf|INF)|\.nan|\.NaN|\.NAN)$/,
      resolve: (str) => str.slice(-3).toLowerCase() === "nan" ? NaN : str[0] === "-" ? Number.NEGATIVE_INFINITY : Number.POSITIVE_INFINITY,
      stringify: stringifyNumber.stringifyNumber
    };
    var floatExp = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "EXP",
      test: /^[-+]?(?:[0-9][0-9_]*)?(?:\.[0-9_]*)?[eE][-+]?[0-9]+$/,
      resolve: (str) => parseFloat(str.replace(/_/g, "")),
      stringify(node) {
        const num = Number(node.value);
        return isFinite(num) ? num.toExponential() : stringifyNumber.stringifyNumber(node);
      }
    };
    var float = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      test: /^[-+]?(?:[0-9][0-9_]*)?\.[0-9_]*$/,
      resolve(str) {
        const node = new Scalar.Scalar(parseFloat(str.replace(/_/g, "")));
        const dot = str.indexOf(".");
        if (dot !== -1) {
          const f2 = str.substring(dot + 1).replace(/_/g, "");
          if (f2[f2.length - 1] === "0")
            node.minFractionDigits = f2.length;
        }
        return node;
      },
      stringify: stringifyNumber.stringifyNumber
    };
    exports.float = float;
    exports.floatExp = floatExp;
    exports.floatNaN = floatNaN;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/int.js
var require_int2 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/int.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    var intIdentify = (value) => typeof value === "bigint" || Number.isInteger(value);
    function intResolve(str, offset, radix, { intAsBigInt }) {
      const sign = str[0];
      if (sign === "-" || sign === "+")
        offset += 1;
      str = str.substring(offset).replace(/_/g, "");
      if (intAsBigInt) {
        switch (radix) {
          case 2:
            str = `0b${str}`;
            break;
          case 8:
            str = `0o${str}`;
            break;
          case 16:
            str = `0x${str}`;
            break;
        }
        const n3 = BigInt(str);
        return sign === "-" ? BigInt(-1) * n3 : n3;
      }
      const n2 = parseInt(str, radix);
      return sign === "-" ? -1 * n2 : n2;
    }
    function intStringify(node, radix, prefix) {
      const { value } = node;
      if (intIdentify(value)) {
        const str = value.toString(radix);
        return value < 0 ? "-" + prefix + str.substr(1) : prefix + str;
      }
      return stringifyNumber.stringifyNumber(node);
    }
    var intBin = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "BIN",
      test: /^[-+]?0b[0-1_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 2, opt),
      stringify: (node) => intStringify(node, 2, "0b")
    };
    var intOct = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "OCT",
      test: /^[-+]?0[0-7_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 1, 8, opt),
      stringify: (node) => intStringify(node, 8, "0")
    };
    var int = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      test: /^[-+]?[0-9][0-9_]*$/,
      resolve: (str, _onError, opt) => intResolve(str, 0, 10, opt),
      stringify: stringifyNumber.stringifyNumber
    };
    var intHex = {
      identify: intIdentify,
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "HEX",
      test: /^[-+]?0x[0-9a-fA-F_]+$/,
      resolve: (str, _onError, opt) => intResolve(str, 2, 16, opt),
      stringify: (node) => intStringify(node, 16, "0x")
    };
    exports.int = int;
    exports.intBin = intBin;
    exports.intHex = intHex;
    exports.intOct = intOct;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/set.js
var require_set = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/set.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSet = class _YAMLSet extends YAMLMap.YAMLMap {
      constructor(schema) {
        super(schema);
        this.tag = _YAMLSet.tag;
      }
      add(key) {
        let pair;
        if (identity.isPair(key))
          pair = key;
        else if (key && typeof key === "object" && "key" in key && "value" in key && key.value === null)
          pair = new Pair.Pair(key.key, null);
        else
          pair = new Pair.Pair(key, null);
        const prev = YAMLMap.findPair(this.items, pair.key);
        if (!prev)
          this.items.push(pair);
      }
      /**
       * If `keepPair` is `true`, returns the Pair matching `key`.
       * Otherwise, returns the value of that Pair's key.
       */
      get(key, keepPair) {
        const pair = YAMLMap.findPair(this.items, key);
        return !keepPair && identity.isPair(pair) ? identity.isScalar(pair.key) ? pair.key.value : pair.key : pair;
      }
      set(key, value) {
        if (typeof value !== "boolean")
          throw new Error(`Expected boolean value for set(key, value) in a YAML set, not ${typeof value}`);
        const prev = YAMLMap.findPair(this.items, key);
        if (prev && !value) {
          this.items.splice(this.items.indexOf(prev), 1);
        } else if (!prev && value) {
          this.items.push(new Pair.Pair(key));
        }
      }
      toJSON(_, ctx) {
        return super.toJSON(_, ctx, Set);
      }
      toString(ctx, onComment, onChompKeep) {
        if (!ctx)
          return JSON.stringify(this);
        if (this.hasAllNullValues(true))
          return super.toString(Object.assign({}, ctx, { allNullValues: true }), onComment, onChompKeep);
        else
          throw new Error("Set items must all have null values");
      }
      static from(schema, iterable, ctx) {
        const { replacer } = ctx;
        const set2 = new this(schema);
        if (iterable && Symbol.iterator in Object(iterable))
          for (let value of iterable) {
            if (typeof replacer === "function")
              value = replacer.call(iterable, value, value);
            set2.items.push(Pair.createPair(value, null, ctx));
          }
        return set2;
      }
    };
    YAMLSet.tag = "tag:yaml.org,2002:set";
    var set = {
      collection: "map",
      identify: (value) => value instanceof Set,
      nodeClass: YAMLSet,
      default: false,
      tag: "tag:yaml.org,2002:set",
      createNode: (schema, iterable, ctx) => YAMLSet.from(schema, iterable, ctx),
      resolve(map, onError) {
        if (identity.isMap(map)) {
          if (map.hasAllNullValues(true))
            return Object.assign(new YAMLSet(), map);
          else
            onError("Set items must all have null values");
        } else
          onError("Expected a mapping for this tag");
        return map;
      }
    };
    exports.YAMLSet = YAMLSet;
    exports.set = set;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/timestamp.js
var require_timestamp = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/timestamp.js"(exports) {
    "use strict";
    var stringifyNumber = require_stringifyNumber();
    function parseSexagesimal(str, asBigInt) {
      const sign = str[0];
      const parts2 = sign === "-" || sign === "+" ? str.substring(1) : str;
      const num = (n2) => asBigInt ? BigInt(n2) : Number(n2);
      const res = parts2.replace(/_/g, "").split(":").reduce((res2, p) => res2 * num(60) + num(p), num(0));
      return sign === "-" ? num(-1) * res : res;
    }
    function stringifySexagesimal(node) {
      let { value } = node;
      let num = (n2) => n2;
      if (typeof value === "bigint")
        num = (n2) => BigInt(n2);
      else if (isNaN(value) || !isFinite(value))
        return stringifyNumber.stringifyNumber(node);
      let sign = "";
      if (value < 0) {
        sign = "-";
        value *= num(-1);
      }
      const _60 = num(60);
      const parts2 = [value % _60];
      if (value < 60) {
        parts2.unshift(0);
      } else {
        value = (value - parts2[0]) / _60;
        parts2.unshift(value % _60);
        if (value >= 60) {
          value = (value - parts2[0]) / _60;
          parts2.unshift(value);
        }
      }
      return sign + parts2.map((n2) => String(n2).padStart(2, "0")).join(":").replace(/000000\d*$/, "");
    }
    var intTime = {
      identify: (value) => typeof value === "bigint" || Number.isInteger(value),
      default: true,
      tag: "tag:yaml.org,2002:int",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+$/,
      resolve: (str, _onError, { intAsBigInt }) => parseSexagesimal(str, intAsBigInt),
      stringify: stringifySexagesimal
    };
    var floatTime = {
      identify: (value) => typeof value === "number",
      default: true,
      tag: "tag:yaml.org,2002:float",
      format: "TIME",
      test: /^[-+]?[0-9][0-9_]*(?::[0-5]?[0-9])+\.[0-9_]*$/,
      resolve: (str) => parseSexagesimal(str, false),
      stringify: stringifySexagesimal
    };
    var timestamp = {
      identify: (value) => value instanceof Date,
      default: true,
      tag: "tag:yaml.org,2002:timestamp",
      // If the time zone is omitted, the timestamp is assumed to be specified in UTC. The time part
      // may be omitted altogether, resulting in a date format. In such a case, the time part is
      // assumed to be 00:00:00Z (start of day, UTC).
      test: RegExp("^([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})(?:(?:t|T|[ \\t]+)([0-9]{1,2}):([0-9]{1,2}):([0-9]{1,2}(\\.[0-9]+)?)(?:[ \\t]*(Z|[-+][012]?[0-9](?::[0-9]{2})?))?)?$"),
      resolve(str) {
        const match = str.match(timestamp.test);
        if (!match)
          throw new Error("!!timestamp expects a date, starting with yyyy-mm-dd");
        const [, year, month, day, hour, minute, second] = match.map(Number);
        const millisec = match[7] ? Number((match[7] + "00").substr(1, 3)) : 0;
        let date = Date.UTC(year, month - 1, day, hour || 0, minute || 0, second || 0, millisec);
        const tz = match[8];
        if (tz && tz !== "Z") {
          let d = parseSexagesimal(tz, false);
          if (Math.abs(d) < 30)
            d *= 60;
          date -= 6e4 * d;
        }
        return new Date(date);
      },
      stringify: ({ value }) => value?.toISOString().replace(/(T00:00:00)?\.000Z$/, "") ?? ""
    };
    exports.floatTime = floatTime;
    exports.intTime = intTime;
    exports.timestamp = timestamp;
  }
});

// node_modules/yaml/dist/schema/yaml-1.1/schema.js
var require_schema3 = __commonJS({
  "node_modules/yaml/dist/schema/yaml-1.1/schema.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var binary = require_binary();
    var bool = require_bool2();
    var float = require_float2();
    var int = require_int2();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var set = require_set();
    var timestamp = require_timestamp();
    var schema = [
      map.map,
      seq.seq,
      string.string,
      _null.nullTag,
      bool.trueTag,
      bool.falseTag,
      int.intBin,
      int.intOct,
      int.int,
      int.intHex,
      float.floatNaN,
      float.floatExp,
      float.float,
      binary.binary,
      merge.merge,
      omap.omap,
      pairs.pairs,
      set.set,
      timestamp.intTime,
      timestamp.floatTime,
      timestamp.timestamp
    ];
    exports.schema = schema;
  }
});

// node_modules/yaml/dist/schema/tags.js
var require_tags = __commonJS({
  "node_modules/yaml/dist/schema/tags.js"(exports) {
    "use strict";
    var map = require_map();
    var _null = require_null();
    var seq = require_seq();
    var string = require_string();
    var bool = require_bool();
    var float = require_float();
    var int = require_int();
    var schema = require_schema();
    var schema$1 = require_schema2();
    var binary = require_binary();
    var merge = require_merge();
    var omap = require_omap();
    var pairs = require_pairs();
    var schema$2 = require_schema3();
    var set = require_set();
    var timestamp = require_timestamp();
    var schemas = /* @__PURE__ */ new Map([
      ["core", schema.schema],
      ["failsafe", [map.map, seq.seq, string.string]],
      ["json", schema$1.schema],
      ["yaml11", schema$2.schema],
      ["yaml-1.1", schema$2.schema]
    ]);
    var tagsByName = {
      binary: binary.binary,
      bool: bool.boolTag,
      float: float.float,
      floatExp: float.floatExp,
      floatNaN: float.floatNaN,
      floatTime: timestamp.floatTime,
      int: int.int,
      intHex: int.intHex,
      intOct: int.intOct,
      intTime: timestamp.intTime,
      map: map.map,
      merge: merge.merge,
      null: _null.nullTag,
      omap: omap.omap,
      pairs: pairs.pairs,
      seq: seq.seq,
      set: set.set,
      timestamp: timestamp.timestamp
    };
    var coreKnownTags = {
      "tag:yaml.org,2002:binary": binary.binary,
      "tag:yaml.org,2002:merge": merge.merge,
      "tag:yaml.org,2002:omap": omap.omap,
      "tag:yaml.org,2002:pairs": pairs.pairs,
      "tag:yaml.org,2002:set": set.set,
      "tag:yaml.org,2002:timestamp": timestamp.timestamp
    };
    function getTags(customTags, schemaName, addMergeTag) {
      const schemaTags = schemas.get(schemaName);
      if (schemaTags && !customTags) {
        return addMergeTag && !schemaTags.includes(merge.merge) ? schemaTags.concat(merge.merge) : schemaTags.slice();
      }
      let tags = schemaTags;
      if (!tags) {
        if (Array.isArray(customTags))
          tags = [];
        else {
          const keys = Array.from(schemas.keys()).filter((key) => key !== "yaml11").map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown schema "${schemaName}"; use one of ${keys} or define customTags array`);
        }
      }
      if (Array.isArray(customTags)) {
        for (const tag of customTags)
          tags = tags.concat(tag);
      } else if (typeof customTags === "function") {
        tags = customTags(tags.slice());
      }
      if (addMergeTag)
        tags = tags.concat(merge.merge);
      return tags.reduce((tags2, tag) => {
        const tagObj = typeof tag === "string" ? tagsByName[tag] : tag;
        if (!tagObj) {
          const tagName = JSON.stringify(tag);
          const keys = Object.keys(tagsByName).map((key) => JSON.stringify(key)).join(", ");
          throw new Error(`Unknown custom tag ${tagName}; use one of ${keys}`);
        }
        if (!tags2.includes(tagObj))
          tags2.push(tagObj);
        return tags2;
      }, []);
    }
    exports.coreKnownTags = coreKnownTags;
    exports.getTags = getTags;
  }
});

// node_modules/yaml/dist/schema/Schema.js
var require_Schema = __commonJS({
  "node_modules/yaml/dist/schema/Schema.js"(exports) {
    "use strict";
    var identity = require_identity();
    var map = require_map();
    var seq = require_seq();
    var string = require_string();
    var tags = require_tags();
    var sortMapEntriesByKey = (a, b) => a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
    var Schema = class _Schema {
      constructor({ compat, customTags, merge, resolveKnownTags, schema, sortMapEntries, toStringDefaults }) {
        this.compat = Array.isArray(compat) ? tags.getTags(compat, "compat") : compat ? tags.getTags(null, compat) : null;
        this.name = typeof schema === "string" && schema || "core";
        this.knownTags = resolveKnownTags ? tags.coreKnownTags : {};
        this.tags = tags.getTags(customTags, this.name, merge);
        this.toStringOptions = toStringDefaults ?? null;
        Object.defineProperty(this, identity.MAP, { value: map.map });
        Object.defineProperty(this, identity.SCALAR, { value: string.string });
        Object.defineProperty(this, identity.SEQ, { value: seq.seq });
        this.sortMapEntries = typeof sortMapEntries === "function" ? sortMapEntries : sortMapEntries === true ? sortMapEntriesByKey : null;
      }
      clone() {
        const copy2 = Object.create(_Schema.prototype, Object.getOwnPropertyDescriptors(this));
        copy2.tags = this.tags.slice();
        return copy2;
      }
    };
    exports.Schema = Schema;
  }
});

// node_modules/yaml/dist/stringify/stringifyDocument.js
var require_stringifyDocument = __commonJS({
  "node_modules/yaml/dist/stringify/stringifyDocument.js"(exports) {
    "use strict";
    var identity = require_identity();
    var stringify2 = require_stringify();
    var stringifyComment = require_stringifyComment();
    function stringifyDocument(doc, options) {
      const lines = [];
      let hasDirectives = options.directives === true;
      if (options.directives !== false && doc.directives) {
        const dir = doc.directives.toString(doc);
        if (dir) {
          lines.push(dir);
          hasDirectives = true;
        } else if (doc.directives.docStart)
          hasDirectives = true;
      }
      if (hasDirectives)
        lines.push("---");
      const ctx = stringify2.createStringifyContext(doc, options);
      const { commentString } = ctx.options;
      if (doc.commentBefore) {
        if (lines.length !== 1)
          lines.unshift("");
        const cs = commentString(doc.commentBefore);
        lines.unshift(stringifyComment.indentComment(cs, ""));
      }
      let chompKeep = false;
      let contentComment = null;
      if (doc.contents) {
        if (identity.isNode(doc.contents)) {
          if (doc.contents.spaceBefore && hasDirectives)
            lines.push("");
          if (doc.contents.commentBefore) {
            const cs = commentString(doc.contents.commentBefore);
            lines.push(stringifyComment.indentComment(cs, ""));
          }
          ctx.forceBlockIndent = !!doc.comment;
          contentComment = doc.contents.comment;
        }
        const onChompKeep = contentComment ? void 0 : () => chompKeep = true;
        let body = stringify2.stringify(doc.contents, ctx, () => contentComment = null, onChompKeep);
        if (contentComment)
          body += stringifyComment.lineComment(body, "", commentString(contentComment));
        if ((body[0] === "|" || body[0] === ">") && lines[lines.length - 1] === "---") {
          lines[lines.length - 1] = `--- ${body}`;
        } else
          lines.push(body);
      } else {
        lines.push(stringify2.stringify(doc.contents, ctx));
      }
      if (doc.directives?.docEnd) {
        if (doc.comment) {
          const cs = commentString(doc.comment);
          if (cs.includes("\n")) {
            lines.push("...");
            lines.push(stringifyComment.indentComment(cs, ""));
          } else {
            lines.push(`... ${cs}`);
          }
        } else {
          lines.push("...");
        }
      } else {
        let dc = doc.comment;
        if (dc && chompKeep)
          dc = dc.replace(/^\n+/, "");
        if (dc) {
          if ((!chompKeep || contentComment) && lines[lines.length - 1] !== "")
            lines.push("");
          lines.push(stringifyComment.indentComment(commentString(dc), ""));
        }
      }
      return lines.join("\n") + "\n";
    }
    exports.stringifyDocument = stringifyDocument;
  }
});

// node_modules/yaml/dist/doc/Document.js
var require_Document = __commonJS({
  "node_modules/yaml/dist/doc/Document.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var Collection = require_Collection();
    var identity = require_identity();
    var Pair = require_Pair();
    var toJS = require_toJS();
    var Schema = require_Schema();
    var stringifyDocument = require_stringifyDocument();
    var anchors = require_anchors();
    var applyReviver = require_applyReviver();
    var createNode = require_createNode();
    var directives = require_directives();
    var Document = class _Document {
      constructor(value, replacer, options) {
        this.commentBefore = null;
        this.comment = null;
        this.errors = [];
        this.warnings = [];
        Object.defineProperty(this, identity.NODE_TYPE, { value: identity.DOC });
        let _replacer = null;
        if (typeof replacer === "function" || Array.isArray(replacer)) {
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const opt = Object.assign({
          intAsBigInt: false,
          keepSourceTokens: false,
          logLevel: "warn",
          prettyErrors: true,
          strict: true,
          stringKeys: false,
          uniqueKeys: true,
          version: "1.2"
        }, options);
        this.options = opt;
        let { version: version2 } = opt;
        if (options?._directives) {
          this.directives = options._directives.atDocument();
          if (this.directives.yaml.explicit)
            version2 = this.directives.yaml.version;
        } else
          this.directives = new directives.Directives({ version: version2 });
        this.setSchema(version2, options);
        this.contents = value === void 0 ? null : this.createNode(value, _replacer, options);
      }
      /**
       * Create a deep copy of this Document and its contents.
       *
       * Custom Node values that inherit from `Object` still refer to their original instances.
       */
      clone() {
        const copy2 = Object.create(_Document.prototype, {
          [identity.NODE_TYPE]: { value: identity.DOC }
        });
        copy2.commentBefore = this.commentBefore;
        copy2.comment = this.comment;
        copy2.errors = this.errors.slice();
        copy2.warnings = this.warnings.slice();
        copy2.options = Object.assign({}, this.options);
        if (this.directives)
          copy2.directives = this.directives.clone();
        copy2.schema = this.schema.clone();
        copy2.contents = identity.isNode(this.contents) ? this.contents.clone(copy2.schema) : this.contents;
        if (this.range)
          copy2.range = this.range.slice();
        return copy2;
      }
      /** Adds a value to the document. */
      add(value) {
        if (assertCollection(this.contents))
          this.contents.add(value);
      }
      /** Adds a value to the document. */
      addIn(path11, value) {
        if (assertCollection(this.contents))
          this.contents.addIn(path11, value);
      }
      /**
       * Create a new `Alias` node, ensuring that the target `node` has the required anchor.
       *
       * If `node` already has an anchor, `name` is ignored.
       * Otherwise, the `node.anchor` value will be set to `name`,
       * or if an anchor with that name is already present in the document,
       * `name` will be used as a prefix for a new unique anchor.
       * If `name` is undefined, the generated anchor will use 'a' as a prefix.
       */
      createAlias(node, name) {
        if (!node.anchor) {
          const prev = anchors.anchorNames(this);
          node.anchor = // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          !name || prev.has(name) ? anchors.findNewAnchor(name || "a", prev) : name;
        }
        return new Alias.Alias(node.anchor);
      }
      createNode(value, replacer, options) {
        let _replacer = void 0;
        if (typeof replacer === "function") {
          value = replacer.call({ "": value }, "", value);
          _replacer = replacer;
        } else if (Array.isArray(replacer)) {
          const keyToStr = (v) => typeof v === "number" || v instanceof String || v instanceof Number;
          const asStr = replacer.filter(keyToStr).map(String);
          if (asStr.length > 0)
            replacer = replacer.concat(asStr);
          _replacer = replacer;
        } else if (options === void 0 && replacer) {
          options = replacer;
          replacer = void 0;
        }
        const { aliasDuplicateObjects, anchorPrefix, flow, keepUndefined, onTagObj, tag } = options ?? {};
        const { onAnchor, setAnchors, sourceObjects } = anchors.createNodeAnchors(
          this,
          // eslint-disable-next-line @typescript-eslint/prefer-nullish-coalescing
          anchorPrefix || "a"
        );
        const ctx = {
          aliasDuplicateObjects: aliasDuplicateObjects ?? true,
          keepUndefined: keepUndefined ?? false,
          onAnchor,
          onTagObj,
          replacer: _replacer,
          schema: this.schema,
          sourceObjects
        };
        const node = createNode.createNode(value, tag, ctx);
        if (flow && identity.isCollection(node))
          node.flow = true;
        setAnchors();
        return node;
      }
      /**
       * Convert a key and a value into a `Pair` using the current schema,
       * recursively wrapping all values as `Scalar` or `Collection` nodes.
       */
      createPair(key, value, options = {}) {
        const k = this.createNode(key, null, options);
        const v = this.createNode(value, null, options);
        return new Pair.Pair(k, v);
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      delete(key) {
        return assertCollection(this.contents) ? this.contents.delete(key) : false;
      }
      /**
       * Removes a value from the document.
       * @returns `true` if the item was found and removed.
       */
      deleteIn(path11) {
        if (Collection.isEmptyPath(path11)) {
          if (this.contents == null)
            return false;
          this.contents = null;
          return true;
        }
        return assertCollection(this.contents) ? this.contents.deleteIn(path11) : false;
      }
      /**
       * Returns item at `key`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      get(key, keepScalar) {
        return identity.isCollection(this.contents) ? this.contents.get(key, keepScalar) : void 0;
      }
      /**
       * Returns item at `path`, or `undefined` if not found. By default unwraps
       * scalar values from their surrounding node; to disable set `keepScalar` to
       * `true` (collections are always returned intact).
       */
      getIn(path11, keepScalar) {
        if (Collection.isEmptyPath(path11))
          return !keepScalar && identity.isScalar(this.contents) ? this.contents.value : this.contents;
        return identity.isCollection(this.contents) ? this.contents.getIn(path11, keepScalar) : void 0;
      }
      /**
       * Checks if the document includes a value with the key `key`.
       */
      has(key) {
        return identity.isCollection(this.contents) ? this.contents.has(key) : false;
      }
      /**
       * Checks if the document includes a value at `path`.
       */
      hasIn(path11) {
        if (Collection.isEmptyPath(path11))
          return this.contents !== void 0;
        return identity.isCollection(this.contents) ? this.contents.hasIn(path11) : false;
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      set(key, value) {
        if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, [key], value);
        } else if (assertCollection(this.contents)) {
          this.contents.set(key, value);
        }
      }
      /**
       * Sets a value in this document. For `!!set`, `value` needs to be a
       * boolean to add/remove the item from the set.
       */
      setIn(path11, value) {
        if (Collection.isEmptyPath(path11)) {
          this.contents = value;
        } else if (this.contents == null) {
          this.contents = Collection.collectionFromPath(this.schema, Array.from(path11), value);
        } else if (assertCollection(this.contents)) {
          this.contents.setIn(path11, value);
        }
      }
      /**
       * Change the YAML version and schema used by the document.
       * A `null` version disables support for directives, explicit tags, anchors, and aliases.
       * It also requires the `schema` option to be given as a `Schema` instance value.
       *
       * Overrides all previously set schema options.
       */
      setSchema(version2, options = {}) {
        if (typeof version2 === "number")
          version2 = String(version2);
        let opt;
        switch (version2) {
          case "1.1":
            if (this.directives)
              this.directives.yaml.version = "1.1";
            else
              this.directives = new directives.Directives({ version: "1.1" });
            opt = { resolveKnownTags: false, schema: "yaml-1.1" };
            break;
          case "1.2":
          case "next":
            if (this.directives)
              this.directives.yaml.version = version2;
            else
              this.directives = new directives.Directives({ version: version2 });
            opt = { resolveKnownTags: true, schema: "core" };
            break;
          case null:
            if (this.directives)
              delete this.directives;
            opt = null;
            break;
          default: {
            const sv = JSON.stringify(version2);
            throw new Error(`Expected '1.1', '1.2' or null as first argument, but found: ${sv}`);
          }
        }
        if (options.schema instanceof Object)
          this.schema = options.schema;
        else if (opt)
          this.schema = new Schema.Schema(Object.assign(opt, options));
        else
          throw new Error(`With a null YAML version, the { schema: Schema } option is required`);
      }
      // json & jsonArg are only used from toJSON()
      toJS({ json: json2, jsonArg, mapAsMap, maxAliasCount, onAnchor, reviver } = {}) {
        const ctx = {
          anchors: /* @__PURE__ */ new Map(),
          doc: this,
          keep: !json2,
          mapAsMap: mapAsMap === true,
          mapKeyWarned: false,
          maxAliasCount: typeof maxAliasCount === "number" ? maxAliasCount : 100
        };
        const res = toJS.toJS(this.contents, jsonArg ?? "", ctx);
        if (typeof onAnchor === "function")
          for (const { count: count2, res: res2 } of ctx.anchors.values())
            onAnchor(res2, count2);
        return typeof reviver === "function" ? applyReviver.applyReviver(reviver, { "": res }, "", res) : res;
      }
      /**
       * A JSON representation of the document `contents`.
       *
       * @param jsonArg Used by `JSON.stringify` to indicate the array index or
       *   property name.
       */
      toJSON(jsonArg, onAnchor) {
        return this.toJS({ json: true, jsonArg, mapAsMap: false, onAnchor });
      }
      /** A YAML representation of the document. */
      toString(options = {}) {
        if (this.errors.length > 0)
          throw new Error("Document with errors cannot be stringified");
        if ("indent" in options && (!Number.isInteger(options.indent) || Number(options.indent) <= 0)) {
          const s = JSON.stringify(options.indent);
          throw new Error(`"indent" option must be a positive integer, not ${s}`);
        }
        return stringifyDocument.stringifyDocument(this, options);
      }
    };
    function assertCollection(contents) {
      if (identity.isCollection(contents))
        return true;
      throw new Error("Expected a YAML collection as document contents");
    }
    exports.Document = Document;
  }
});

// node_modules/yaml/dist/errors.js
var require_errors = __commonJS({
  "node_modules/yaml/dist/errors.js"(exports) {
    "use strict";
    var YAMLError = class extends Error {
      constructor(name, pos, code, message) {
        super();
        this.name = name;
        this.code = code;
        this.message = message;
        this.pos = pos;
      }
    };
    var YAMLParseError = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLParseError", pos, code, message);
      }
    };
    var YAMLWarning = class extends YAMLError {
      constructor(pos, code, message) {
        super("YAMLWarning", pos, code, message);
      }
    };
    var prettifyError = (src, lc) => (error) => {
      if (error.pos[0] === -1)
        return;
      error.linePos = error.pos.map((pos) => lc.linePos(pos));
      const { line, col } = error.linePos[0];
      error.message += ` at line ${line}, column ${col}`;
      let ci = col - 1;
      let lineStr = src.substring(lc.lineStarts[line - 1], lc.lineStarts[line]).replace(/[\n\r]+$/, "");
      if (ci >= 60 && lineStr.length > 80) {
        const trimStart = Math.min(ci - 39, lineStr.length - 79);
        lineStr = "\u2026" + lineStr.substring(trimStart);
        ci -= trimStart - 1;
      }
      if (lineStr.length > 80)
        lineStr = lineStr.substring(0, 79) + "\u2026";
      if (line > 1 && /^ *$/.test(lineStr.substring(0, ci))) {
        let prev = src.substring(lc.lineStarts[line - 2], lc.lineStarts[line - 1]);
        if (prev.length > 80)
          prev = prev.substring(0, 79) + "\u2026\n";
        lineStr = prev + lineStr;
      }
      if (/[^ ]/.test(lineStr)) {
        let count2 = 1;
        const end = error.linePos[1];
        if (end?.line === line && end.col > col) {
          count2 = Math.max(1, Math.min(end.col - col, 80 - ci));
        }
        const pointer = " ".repeat(ci) + "^".repeat(count2);
        error.message += `:

${lineStr}
${pointer}
`;
      }
    };
    exports.YAMLError = YAMLError;
    exports.YAMLParseError = YAMLParseError;
    exports.YAMLWarning = YAMLWarning;
    exports.prettifyError = prettifyError;
  }
});

// node_modules/yaml/dist/compose/resolve-props.js
var require_resolve_props = __commonJS({
  "node_modules/yaml/dist/compose/resolve-props.js"(exports) {
    "use strict";
    function resolveProps(tokens, { flow, indicator, next, offset, onError, parentIndent, startOnNewline }) {
      let spaceBefore = false;
      let atNewline = startOnNewline;
      let hasSpace = startOnNewline;
      let comment = "";
      let commentSep = "";
      let hasNewline = false;
      let reqSpace = false;
      let tab = null;
      let anchor = null;
      let tag = null;
      let newlineAfterProp = null;
      let comma = null;
      let found2 = null;
      let start2 = null;
      for (const token of tokens) {
        if (reqSpace) {
          if (token.type !== "space" && token.type !== "newline" && token.type !== "comma")
            onError(token.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
          reqSpace = false;
        }
        if (tab) {
          if (atNewline && token.type !== "comment" && token.type !== "newline") {
            onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
          }
          tab = null;
        }
        switch (token.type) {
          case "space":
            if (!flow && (indicator !== "doc-start" || next?.type !== "flow-collection") && token.source.includes("	")) {
              tab = token;
            }
            hasSpace = true;
            break;
          case "comment": {
            if (!hasSpace)
              onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
            const cb = token.source.substring(1) || " ";
            if (!comment)
              comment = cb;
            else
              comment += commentSep + cb;
            commentSep = "";
            atNewline = false;
            break;
          }
          case "newline":
            if (atNewline) {
              if (comment)
                comment += token.source;
              else if (!found2 || indicator !== "seq-item-ind")
                spaceBefore = true;
            } else
              commentSep += token.source;
            atNewline = true;
            hasNewline = true;
            if (anchor || tag)
              newlineAfterProp = token;
            hasSpace = true;
            break;
          case "anchor":
            if (anchor)
              onError(token, "MULTIPLE_ANCHORS", "A node can have at most one anchor");
            if (token.source.endsWith(":"))
              onError(token.offset + token.source.length - 1, "BAD_ALIAS", "Anchor ending in : is ambiguous", true);
            anchor = token;
            start2 ?? (start2 = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          case "tag": {
            if (tag)
              onError(token, "MULTIPLE_TAGS", "A node can have at most one tag");
            tag = token;
            start2 ?? (start2 = token.offset);
            atNewline = false;
            hasSpace = false;
            reqSpace = true;
            break;
          }
          case indicator:
            if (anchor || tag)
              onError(token, "BAD_PROP_ORDER", `Anchors and tags must be after the ${token.source} indicator`);
            if (found2)
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.source} in ${flow ?? "collection"}`);
            found2 = token;
            atNewline = indicator === "seq-item-ind" || indicator === "explicit-key-ind";
            hasSpace = false;
            break;
          case "comma":
            if (flow) {
              if (comma)
                onError(token, "UNEXPECTED_TOKEN", `Unexpected , in ${flow}`);
              comma = token;
              atNewline = false;
              hasSpace = false;
              break;
            }
          // else fallthrough
          default:
            onError(token, "UNEXPECTED_TOKEN", `Unexpected ${token.type} token`);
            atNewline = false;
            hasSpace = false;
        }
      }
      const last = tokens[tokens.length - 1];
      const end = last ? last.offset + last.source.length : offset;
      if (reqSpace && next && next.type !== "space" && next.type !== "newline" && next.type !== "comma" && (next.type !== "scalar" || next.source !== "")) {
        onError(next.offset, "MISSING_CHAR", "Tags and anchors must be separated from the next token by white space");
      }
      if (tab && (atNewline && tab.indent <= parentIndent || next?.type === "block-map" || next?.type === "block-seq"))
        onError(tab, "TAB_AS_INDENT", "Tabs are not allowed as indentation");
      return {
        comma,
        found: found2,
        spaceBefore,
        comment,
        hasNewline,
        anchor,
        tag,
        newlineAfterProp,
        end,
        start: start2 ?? end
      };
    }
    exports.resolveProps = resolveProps;
  }
});

// node_modules/yaml/dist/compose/util-contains-newline.js
var require_util_contains_newline = __commonJS({
  "node_modules/yaml/dist/compose/util-contains-newline.js"(exports) {
    "use strict";
    function containsNewline(key) {
      if (!key)
        return null;
      switch (key.type) {
        case "alias":
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          if (key.source.includes("\n"))
            return true;
          if (key.end) {
            for (const st of key.end)
              if (st.type === "newline")
                return true;
          }
          return false;
        case "flow-collection":
          for (const it of key.items) {
            for (const st of it.start)
              if (st.type === "newline")
                return true;
            if (it.sep) {
              for (const st of it.sep)
                if (st.type === "newline")
                  return true;
            }
            if (containsNewline(it.key) || containsNewline(it.value))
              return true;
          }
          return false;
        default:
          return true;
      }
    }
    exports.containsNewline = containsNewline;
  }
});

// node_modules/yaml/dist/compose/util-flow-indent-check.js
var require_util_flow_indent_check = __commonJS({
  "node_modules/yaml/dist/compose/util-flow-indent-check.js"(exports) {
    "use strict";
    var utilContainsNewline = require_util_contains_newline();
    function flowIndentCheck(indent, fc, onError) {
      if (fc?.type === "flow-collection") {
        const end = fc.end[0];
        if (end.indent === indent && (end.source === "]" || end.source === "}") && utilContainsNewline.containsNewline(fc)) {
          const msg = "Flow end indicator should be more indented than parent";
          onError(end, "BAD_INDENT", msg, true);
        }
      }
    }
    exports.flowIndentCheck = flowIndentCheck;
  }
});

// node_modules/yaml/dist/compose/util-map-includes.js
var require_util_map_includes = __commonJS({
  "node_modules/yaml/dist/compose/util-map-includes.js"(exports) {
    "use strict";
    var identity = require_identity();
    function mapIncludes(ctx, items, search) {
      const { uniqueKeys } = ctx.options;
      if (uniqueKeys === false)
        return false;
      const isEqual = typeof uniqueKeys === "function" ? uniqueKeys : (a, b) => a === b || identity.isScalar(a) && identity.isScalar(b) && a.value === b.value;
      return items.some((pair) => isEqual(pair.key, search));
    }
    exports.mapIncludes = mapIncludes;
  }
});

// node_modules/yaml/dist/compose/resolve-block-map.js
var require_resolve_block_map = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-map.js"(exports) {
    "use strict";
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    var utilMapIncludes = require_util_map_includes();
    var startColMsg = "All mapping items must start at the same column";
    function resolveBlockMap({ composeNode, composeEmptyNode }, ctx, bm, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLMap.YAMLMap;
      const map = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      let offset = bm.offset;
      let commentEnd = null;
      for (const collItem of bm.items) {
        const { start: start2, key, sep, value } = collItem;
        const keyProps = resolveProps.resolveProps(start2, {
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: bm.indent,
          startOnNewline: true
        });
        const implicitKey = !keyProps.found;
        if (implicitKey) {
          if (key) {
            if (key.type === "block-seq")
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "A block sequence may not be used as an implicit map key");
            else if ("indent" in key && key.indent !== bm.indent)
              onError(offset, "BAD_INDENT", startColMsg);
          }
          if (!keyProps.anchor && !keyProps.tag && !sep) {
            commentEnd = keyProps.end;
            if (keyProps.comment) {
              if (map.comment)
                map.comment += "\n" + keyProps.comment;
              else
                map.comment = keyProps.comment;
            }
            continue;
          }
          if (keyProps.newlineAfterProp || utilContainsNewline.containsNewline(key)) {
            onError(key ?? start2[start2.length - 1], "MULTILINE_IMPLICIT_KEY", "Implicit keys need to be on a single line");
          }
        } else if (keyProps.found?.indent !== bm.indent) {
          onError(offset, "BAD_INDENT", startColMsg);
        }
        ctx.atKey = true;
        const keyStart = keyProps.end;
        const keyNode = key ? composeNode(ctx, key, keyProps, onError) : composeEmptyNode(ctx, keyStart, start2, null, keyProps, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bm.indent, key, onError);
        ctx.atKey = false;
        if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
          onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
        const valueProps = resolveProps.resolveProps(sep ?? [], {
          indicator: "map-value-ind",
          next: value,
          offset: keyNode.range[2],
          onError,
          parentIndent: bm.indent,
          startOnNewline: !key || key.type === "block-scalar"
        });
        offset = valueProps.end;
        if (valueProps.found) {
          if (implicitKey) {
            if (value?.type === "block-map" && !valueProps.hasNewline)
              onError(offset, "BLOCK_AS_IMPLICIT_KEY", "Nested mappings are not allowed in compact mappings");
            if (ctx.options.strict && keyProps.start < valueProps.found.offset - 1024)
              onError(keyNode.range, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit block mapping key");
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : composeEmptyNode(ctx, offset, sep, null, valueProps, onError);
          if (ctx.schema.compat)
            utilFlowIndentCheck.flowIndentCheck(bm.indent, value, onError);
          offset = valueNode.range[2];
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        } else {
          if (implicitKey)
            onError(keyNode.range, "MISSING_CHAR", "Implicit map keys need to be followed by map values");
          if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          map.items.push(pair);
        }
      }
      if (commentEnd && commentEnd < offset)
        onError(commentEnd, "IMPOSSIBLE", "Map comment with trailing content");
      map.range = [bm.offset, offset, commentEnd ?? offset];
      return map;
    }
    exports.resolveBlockMap = resolveBlockMap;
  }
});

// node_modules/yaml/dist/compose/resolve-block-seq.js
var require_resolve_block_seq = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-seq.js"(exports) {
    "use strict";
    var YAMLSeq = require_YAMLSeq();
    var resolveProps = require_resolve_props();
    var utilFlowIndentCheck = require_util_flow_indent_check();
    function resolveBlockSeq({ composeNode, composeEmptyNode }, ctx, bs, onError, tag) {
      const NodeClass = tag?.nodeClass ?? YAMLSeq.YAMLSeq;
      const seq = new NodeClass(ctx.schema);
      if (ctx.atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = bs.offset;
      let commentEnd = null;
      for (const { start: start2, value } of bs.items) {
        const props = resolveProps.resolveProps(start2, {
          indicator: "seq-item-ind",
          next: value,
          offset,
          onError,
          parentIndent: bs.indent,
          startOnNewline: true
        });
        if (!props.found) {
          if (props.anchor || props.tag || value) {
            if (value?.type === "block-seq")
              onError(props.end, "BAD_INDENT", "All sequence items must start at the same column");
            else
              onError(offset, "MISSING_CHAR", "Sequence item without - indicator");
          } else {
            commentEnd = props.end;
            if (props.comment)
              seq.comment = props.comment;
            continue;
          }
        }
        const node = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, start2, null, props, onError);
        if (ctx.schema.compat)
          utilFlowIndentCheck.flowIndentCheck(bs.indent, value, onError);
        offset = node.range[2];
        seq.items.push(node);
      }
      seq.range = [bs.offset, offset, commentEnd ?? offset];
      return seq;
    }
    exports.resolveBlockSeq = resolveBlockSeq;
  }
});

// node_modules/yaml/dist/compose/resolve-end.js
var require_resolve_end = __commonJS({
  "node_modules/yaml/dist/compose/resolve-end.js"(exports) {
    "use strict";
    function resolveEnd(end, offset, reqSpace, onError) {
      let comment = "";
      if (end) {
        let hasSpace = false;
        let sep = "";
        for (const token of end) {
          const { source, type } = token;
          switch (type) {
            case "space":
              hasSpace = true;
              break;
            case "comment": {
              if (reqSpace && !hasSpace)
                onError(token, "MISSING_CHAR", "Comments must be separated from other tokens by white space characters");
              const cb = source.substring(1) || " ";
              if (!comment)
                comment = cb;
              else
                comment += sep + cb;
              sep = "";
              break;
            }
            case "newline":
              if (comment)
                sep += source;
              hasSpace = true;
              break;
            default:
              onError(token, "UNEXPECTED_TOKEN", `Unexpected ${type} at node end`);
          }
          offset += source.length;
        }
      }
      return { comment, offset };
    }
    exports.resolveEnd = resolveEnd;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-collection.js
var require_resolve_flow_collection = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-collection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Pair = require_Pair();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    var utilContainsNewline = require_util_contains_newline();
    var utilMapIncludes = require_util_map_includes();
    var blockMsg = "Block collections are not allowed within flow collections";
    var isBlock = (token) => token && (token.type === "block-map" || token.type === "block-seq");
    function resolveFlowCollection({ composeNode, composeEmptyNode }, ctx, fc, onError, tag) {
      const isMap = fc.start.source === "{";
      const fcName = isMap ? "flow map" : "flow sequence";
      const NodeClass = tag?.nodeClass ?? (isMap ? YAMLMap.YAMLMap : YAMLSeq.YAMLSeq);
      const coll = new NodeClass(ctx.schema);
      coll.flow = true;
      const atRoot = ctx.atRoot;
      if (atRoot)
        ctx.atRoot = false;
      if (ctx.atKey)
        ctx.atKey = false;
      let offset = fc.offset + fc.start.source.length;
      for (let i = 0; i < fc.items.length; ++i) {
        const collItem = fc.items[i];
        const { start: start2, key, sep, value } = collItem;
        const props = resolveProps.resolveProps(start2, {
          flow: fcName,
          indicator: "explicit-key-ind",
          next: key ?? sep?.[0],
          offset,
          onError,
          parentIndent: fc.indent,
          startOnNewline: false
        });
        if (!props.found) {
          if (!props.anchor && !props.tag && !sep && !value) {
            if (i === 0 && props.comma)
              onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
            else if (i < fc.items.length - 1)
              onError(props.start, "UNEXPECTED_TOKEN", `Unexpected empty item in ${fcName}`);
            if (props.comment) {
              if (coll.comment)
                coll.comment += "\n" + props.comment;
              else
                coll.comment = props.comment;
            }
            offset = props.end;
            continue;
          }
          if (!isMap && ctx.options.strict && utilContainsNewline.containsNewline(key))
            onError(
              key,
              // checked by containsNewline()
              "MULTILINE_IMPLICIT_KEY",
              "Implicit keys of flow sequence pairs need to be on a single line"
            );
        }
        if (i === 0) {
          if (props.comma)
            onError(props.comma, "UNEXPECTED_TOKEN", `Unexpected , in ${fcName}`);
        } else {
          if (!props.comma)
            onError(props.start, "MISSING_CHAR", `Missing , between ${fcName} items`);
          if (props.comment) {
            let prevItemComment = "";
            loop: for (const st of start2) {
              switch (st.type) {
                case "comma":
                case "space":
                  break;
                case "comment":
                  prevItemComment = st.source.substring(1);
                  break loop;
                default:
                  break loop;
              }
            }
            if (prevItemComment) {
              let prev = coll.items[coll.items.length - 1];
              if (identity.isPair(prev))
                prev = prev.value ?? prev.key;
              if (prev.comment)
                prev.comment += "\n" + prevItemComment;
              else
                prev.comment = prevItemComment;
              props.comment = props.comment.substring(prevItemComment.length + 1);
            }
          }
        }
        if (!isMap && !sep && !props.found) {
          const valueNode = value ? composeNode(ctx, value, props, onError) : composeEmptyNode(ctx, props.end, sep, null, props, onError);
          coll.items.push(valueNode);
          offset = valueNode.range[2];
          if (isBlock(value))
            onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
        } else {
          ctx.atKey = true;
          const keyStart = props.end;
          const keyNode = key ? composeNode(ctx, key, props, onError) : composeEmptyNode(ctx, keyStart, start2, null, props, onError);
          if (isBlock(key))
            onError(keyNode.range, "BLOCK_IN_FLOW", blockMsg);
          ctx.atKey = false;
          const valueProps = resolveProps.resolveProps(sep ?? [], {
            flow: fcName,
            indicator: "map-value-ind",
            next: value,
            offset: keyNode.range[2],
            onError,
            parentIndent: fc.indent,
            startOnNewline: false
          });
          if (valueProps.found) {
            if (!isMap && !props.found && ctx.options.strict) {
              if (sep)
                for (const st of sep) {
                  if (st === valueProps.found)
                    break;
                  if (st.type === "newline") {
                    onError(st, "MULTILINE_IMPLICIT_KEY", "Implicit keys of flow sequence pairs need to be on a single line");
                    break;
                  }
                }
              if (props.start < valueProps.found.offset - 1024)
                onError(valueProps.found, "KEY_OVER_1024_CHARS", "The : indicator must be at most 1024 chars after the start of an implicit flow sequence key");
            }
          } else if (value) {
            if ("source" in value && value.source?.[0] === ":")
              onError(value, "MISSING_CHAR", `Missing space after : in ${fcName}`);
            else
              onError(valueProps.start, "MISSING_CHAR", `Missing , or : between ${fcName} items`);
          }
          const valueNode = value ? composeNode(ctx, value, valueProps, onError) : valueProps.found ? composeEmptyNode(ctx, valueProps.end, sep, null, valueProps, onError) : null;
          if (valueNode) {
            if (isBlock(value))
              onError(valueNode.range, "BLOCK_IN_FLOW", blockMsg);
          } else if (valueProps.comment) {
            if (keyNode.comment)
              keyNode.comment += "\n" + valueProps.comment;
            else
              keyNode.comment = valueProps.comment;
          }
          const pair = new Pair.Pair(keyNode, valueNode);
          if (ctx.options.keepSourceTokens)
            pair.srcToken = collItem;
          if (isMap) {
            const map = coll;
            if (utilMapIncludes.mapIncludes(ctx, map.items, keyNode))
              onError(keyStart, "DUPLICATE_KEY", "Map keys must be unique");
            map.items.push(pair);
          } else {
            const map = new YAMLMap.YAMLMap(ctx.schema);
            map.flow = true;
            map.items.push(pair);
            const endRange = (valueNode ?? keyNode).range;
            map.range = [keyNode.range[0], endRange[1], endRange[2]];
            coll.items.push(map);
          }
          offset = valueNode ? valueNode.range[2] : valueProps.end;
        }
      }
      const expectedEnd = isMap ? "}" : "]";
      const [ce, ...ee] = fc.end;
      let cePos = offset;
      if (ce?.source === expectedEnd)
        cePos = ce.offset + ce.source.length;
      else {
        const name = fcName[0].toUpperCase() + fcName.substring(1);
        const msg = atRoot ? `${name} must end with a ${expectedEnd}` : `${name} in block collection must be sufficiently indented and end with a ${expectedEnd}`;
        onError(offset, atRoot ? "MISSING_CHAR" : "BAD_INDENT", msg);
        if (ce && ce.source.length !== 1)
          ee.unshift(ce);
      }
      if (ee.length > 0) {
        const end = resolveEnd.resolveEnd(ee, cePos, ctx.options.strict, onError);
        if (end.comment) {
          if (coll.comment)
            coll.comment += "\n" + end.comment;
          else
            coll.comment = end.comment;
        }
        coll.range = [fc.offset, cePos, end.offset];
      } else {
        coll.range = [fc.offset, cePos, cePos];
      }
      return coll;
    }
    exports.resolveFlowCollection = resolveFlowCollection;
  }
});

// node_modules/yaml/dist/compose/compose-collection.js
var require_compose_collection = __commonJS({
  "node_modules/yaml/dist/compose/compose-collection.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var resolveBlockMap = require_resolve_block_map();
    var resolveBlockSeq = require_resolve_block_seq();
    var resolveFlowCollection = require_resolve_flow_collection();
    function resolveCollection(CN, ctx, token, onError, tagName, tag) {
      const coll = token.type === "block-map" ? resolveBlockMap.resolveBlockMap(CN, ctx, token, onError, tag) : token.type === "block-seq" ? resolveBlockSeq.resolveBlockSeq(CN, ctx, token, onError, tag) : resolveFlowCollection.resolveFlowCollection(CN, ctx, token, onError, tag);
      const Coll = coll.constructor;
      if (tagName === "!" || tagName === Coll.tagName) {
        coll.tag = Coll.tagName;
        return coll;
      }
      if (tagName)
        coll.tag = tagName;
      return coll;
    }
    function composeCollection(CN, ctx, token, props, onError) {
      const tagToken = props.tag;
      const tagName = !tagToken ? null : ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg));
      if (token.type === "block-seq") {
        const { anchor, newlineAfterProp: nl } = props;
        const lastProp = anchor && tagToken ? anchor.offset > tagToken.offset ? anchor : tagToken : anchor ?? tagToken;
        if (lastProp && (!nl || nl.offset < lastProp.offset)) {
          const message = "Missing newline after block sequence props";
          onError(lastProp, "MISSING_CHAR", message);
        }
      }
      const expType = token.type === "block-map" ? "map" : token.type === "block-seq" ? "seq" : token.start.source === "{" ? "map" : "seq";
      if (!tagToken || !tagName || tagName === "!" || tagName === YAMLMap.YAMLMap.tagName && expType === "map" || tagName === YAMLSeq.YAMLSeq.tagName && expType === "seq") {
        return resolveCollection(CN, ctx, token, onError, tagName);
      }
      let tag = ctx.schema.tags.find((t) => t.tag === tagName && t.collection === expType);
      if (!tag) {
        const kt = ctx.schema.knownTags[tagName];
        if (kt?.collection === expType) {
          ctx.schema.tags.push(Object.assign({}, kt, { default: false }));
          tag = kt;
        } else {
          if (kt) {
            onError(tagToken, "BAD_COLLECTION_TYPE", `${kt.tag} used for ${expType} collection, but expects ${kt.collection ?? "scalar"}`, true);
          } else {
            onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, true);
          }
          return resolveCollection(CN, ctx, token, onError, tagName);
        }
      }
      const coll = resolveCollection(CN, ctx, token, onError, tagName, tag);
      const res = tag.resolve?.(coll, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg), ctx.options) ?? coll;
      const node = identity.isNode(res) ? res : new Scalar.Scalar(res);
      node.range = coll.range;
      node.tag = tagName;
      if (tag?.format)
        node.format = tag.format;
      return node;
    }
    exports.composeCollection = composeCollection;
  }
});

// node_modules/yaml/dist/compose/resolve-block-scalar.js
var require_resolve_block_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-block-scalar.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    function resolveBlockScalar(ctx, scalar, onError) {
      const start2 = scalar.offset;
      const header = parseBlockScalarHeader(scalar, ctx.options.strict, onError);
      if (!header)
        return { value: "", type: null, comment: "", range: [start2, start2, start2] };
      const type = header.mode === ">" ? Scalar.Scalar.BLOCK_FOLDED : Scalar.Scalar.BLOCK_LITERAL;
      const lines = scalar.source ? splitLines(scalar.source) : [];
      let chompStart = lines.length;
      for (let i = lines.length - 1; i >= 0; --i) {
        const content = lines[i][1];
        if (content === "" || content === "\r")
          chompStart = i;
        else
          break;
      }
      if (chompStart === 0) {
        const value2 = header.chomp === "+" && lines.length > 0 ? "\n".repeat(Math.max(1, lines.length - 1)) : "";
        let end2 = start2 + header.length;
        if (scalar.source)
          end2 += scalar.source.length;
        return { value: value2, type, comment: header.comment, range: [start2, end2, end2] };
      }
      let trimIndent = scalar.indent + header.indent;
      let offset = scalar.offset + header.length;
      let contentStart = 0;
      for (let i = 0; i < chompStart; ++i) {
        const [indent, content] = lines[i];
        if (content === "" || content === "\r") {
          if (header.indent === 0 && indent.length > trimIndent)
            trimIndent = indent.length;
        } else {
          if (indent.length < trimIndent) {
            const message = "Block scalars with more-indented leading empty lines must use an explicit indentation indicator";
            onError(offset + indent.length, "MISSING_CHAR", message);
          }
          if (header.indent === 0)
            trimIndent = indent.length;
          contentStart = i;
          if (trimIndent === 0 && !ctx.atRoot) {
            const message = "Block scalar values in collections must be indented";
            onError(offset, "BAD_INDENT", message);
          }
          break;
        }
        offset += indent.length + content.length + 1;
      }
      for (let i = lines.length - 1; i >= chompStart; --i) {
        if (lines[i][0].length > trimIndent)
          chompStart = i + 1;
      }
      let value = "";
      let sep = "";
      let prevMoreIndented = false;
      for (let i = 0; i < contentStart; ++i)
        value += lines[i][0].slice(trimIndent) + "\n";
      for (let i = contentStart; i < chompStart; ++i) {
        let [indent, content] = lines[i];
        offset += indent.length + content.length + 1;
        const crlf = content[content.length - 1] === "\r";
        if (crlf)
          content = content.slice(0, -1);
        if (content && indent.length < trimIndent) {
          const src = header.indent ? "explicit indentation indicator" : "first line";
          const message = `Block scalar lines must not be less indented than their ${src}`;
          onError(offset - content.length - (crlf ? 2 : 1), "BAD_INDENT", message);
          indent = "";
        }
        if (type === Scalar.Scalar.BLOCK_LITERAL) {
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
        } else if (indent.length > trimIndent || content[0] === "	") {
          if (sep === " ")
            sep = "\n";
          else if (!prevMoreIndented && sep === "\n")
            sep = "\n\n";
          value += sep + indent.slice(trimIndent) + content;
          sep = "\n";
          prevMoreIndented = true;
        } else if (content === "") {
          if (sep === "\n")
            value += "\n";
          else
            sep = "\n";
        } else {
          value += sep + content;
          sep = " ";
          prevMoreIndented = false;
        }
      }
      switch (header.chomp) {
        case "-":
          break;
        case "+":
          for (let i = chompStart; i < lines.length; ++i)
            value += "\n" + lines[i][0].slice(trimIndent);
          if (value[value.length - 1] !== "\n")
            value += "\n";
          break;
        default:
          value += "\n";
      }
      const end = start2 + header.length + scalar.source.length;
      return { value, type, comment: header.comment, range: [start2, end, end] };
    }
    function parseBlockScalarHeader({ offset, props }, strict, onError) {
      if (props[0].type !== "block-scalar-header") {
        onError(props[0], "IMPOSSIBLE", "Block scalar header not found");
        return null;
      }
      const { source } = props[0];
      const mode = source[0];
      let indent = 0;
      let chomp = "";
      let error = -1;
      for (let i = 1; i < source.length; ++i) {
        const ch = source[i];
        if (!chomp && (ch === "-" || ch === "+"))
          chomp = ch;
        else {
          const n2 = Number(ch);
          if (!indent && n2)
            indent = n2;
          else if (error === -1)
            error = offset + i;
        }
      }
      if (error !== -1)
        onError(error, "UNEXPECTED_TOKEN", `Block scalar header includes extra characters: ${source}`);
      let hasSpace = false;
      let comment = "";
      let length = source.length;
      for (let i = 1; i < props.length; ++i) {
        const token = props[i];
        switch (token.type) {
          case "space":
            hasSpace = true;
          // fallthrough
          case "newline":
            length += token.source.length;
            break;
          case "comment":
            if (strict && !hasSpace) {
              const message = "Comments must be separated from other tokens by white space characters";
              onError(token, "MISSING_CHAR", message);
            }
            length += token.source.length;
            comment = token.source.substring(1);
            break;
          case "error":
            onError(token, "UNEXPECTED_TOKEN", token.message);
            length += token.source.length;
            break;
          /* istanbul ignore next should not happen */
          default: {
            const message = `Unexpected token in block scalar header: ${token.type}`;
            onError(token, "UNEXPECTED_TOKEN", message);
            const ts = token.source;
            if (ts && typeof ts === "string")
              length += ts.length;
          }
        }
      }
      return { mode, indent, chomp, comment, length };
    }
    function splitLines(source) {
      const split = source.split(/\n( *)/);
      const first = split[0];
      const m = first.match(/^( *)/);
      const line0 = m?.[1] ? [m[1], first.slice(m[1].length)] : ["", first];
      const lines = [line0];
      for (let i = 1; i < split.length; i += 2)
        lines.push([split[i], split[i + 1]]);
      return lines;
    }
    exports.resolveBlockScalar = resolveBlockScalar;
  }
});

// node_modules/yaml/dist/compose/resolve-flow-scalar.js
var require_resolve_flow_scalar = __commonJS({
  "node_modules/yaml/dist/compose/resolve-flow-scalar.js"(exports) {
    "use strict";
    var Scalar = require_Scalar();
    var resolveEnd = require_resolve_end();
    function resolveFlowScalar(scalar, strict, onError) {
      const { offset, type, source, end } = scalar;
      let _type;
      let value;
      const _onError = (rel, code, msg) => onError(offset + rel, code, msg);
      switch (type) {
        case "scalar":
          _type = Scalar.Scalar.PLAIN;
          value = plainValue(source, _onError);
          break;
        case "single-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_SINGLE;
          value = singleQuotedValue(source, _onError);
          break;
        case "double-quoted-scalar":
          _type = Scalar.Scalar.QUOTE_DOUBLE;
          value = doubleQuotedValue(source, _onError);
          break;
        /* istanbul ignore next should not happen */
        default:
          onError(scalar, "UNEXPECTED_TOKEN", `Expected a flow scalar value, but found: ${type}`);
          return {
            value: "",
            type: null,
            comment: "",
            range: [offset, offset + source.length, offset + source.length]
          };
      }
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, strict, onError);
      return {
        value,
        type: _type,
        comment: re.comment,
        range: [offset, valueEnd, re.offset]
      };
    }
    function plainValue(source, onError) {
      let badChar = "";
      switch (source[0]) {
        /* istanbul ignore next should not happen */
        case "	":
          badChar = "a tab character";
          break;
        case ",":
          badChar = "flow indicator character ,";
          break;
        case "%":
          badChar = "directive indicator character %";
          break;
        case "|":
        case ">": {
          badChar = `block scalar indicator ${source[0]}`;
          break;
        }
        case "@":
        case "`": {
          badChar = `reserved character ${source[0]}`;
          break;
        }
      }
      if (badChar)
        onError(0, "BAD_SCALAR_START", `Plain value cannot start with ${badChar}`);
      return unfoldLines(source);
    }
    function singleQuotedValue(source, onError) {
      if (source[source.length - 1] !== "'" || source.length === 1)
        onError(source.length, "MISSING_CHAR", "Missing closing 'quote");
      return unfoldLines(source.slice(1, -1)).replace(/''/g, "'");
    }
    function unfoldLines(source) {
      const line = /(.*?)\r?\n/sy;
      let match = line.exec(source);
      if (!match)
        return source;
      let trimEnd, trimBoth;
      try {
        trimEnd = new RegExp("(?<![ 	])[ 	]+$");
        trimBoth = new RegExp("^[ 	]+|(?<![ 	])[ 	]+$", "g");
      } catch {
        trimEnd = /[ \t]+$/;
        trimBoth = /^[ \t]+|[ \t]+$/g;
      }
      let res = match[1].replace(trimEnd, "");
      let sep = " ";
      let pos = line.lastIndex;
      while (match = line.exec(source)) {
        const lm = match[1].replace(trimBoth, "");
        if (lm === "") {
          if (sep === "\n")
            res += sep;
          else
            sep = "\n";
        } else {
          res += sep + lm;
          sep = " ";
        }
        pos = line.lastIndex;
      }
      const last = /[ \t]*(.*)/sy;
      last.lastIndex = pos;
      match = last.exec(source);
      return res + sep + (match?.[1] ?? "");
    }
    function doubleQuotedValue(source, onError) {
      let res = "";
      for (let i = 1; i < source.length - 1; ++i) {
        const ch = source[i];
        if (ch === "\r" && source[i + 1] === "\n")
          continue;
        if (ch === "\n") {
          const { fold, offset } = foldNewline(source, i);
          res += fold;
          i = offset;
        } else if (ch === "\\") {
          let next = source[++i];
          const cc = escapeCodes[next];
          if (cc)
            res += cc;
          else if (next === "\n") {
            next = source[i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "\r" && source[i + 1] === "\n") {
            next = source[++i + 1];
            while (next === " " || next === "	")
              next = source[++i + 1];
          } else if (next === "x" || next === "u" || next === "U") {
            const length = next === "x" ? 2 : next === "u" ? 4 : 8;
            res += parseCharCode(source, i + 1, length, onError);
            i += length;
          } else {
            const raw = source.substr(i - 1, 2);
            onError(i - 1, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
            res += raw;
          }
        } else if (ch === " " || ch === "	") {
          const wsStart = i;
          let next = source[i + 1];
          while (next === " " || next === "	")
            next = source[++i + 1];
          if (next !== "\n" && !(next === "\r" && source[i + 2] === "\n"))
            res += i > wsStart ? source.slice(wsStart, i + 1) : ch;
        } else {
          res += ch;
        }
      }
      if (source[source.length - 1] !== '"' || source.length === 1)
        onError(source.length, "MISSING_CHAR", 'Missing closing "quote');
      return res;
    }
    function foldNewline(source, offset) {
      let fold = "";
      let ch = source[offset + 1];
      while (ch === " " || ch === "	" || ch === "\n" || ch === "\r") {
        if (ch === "\r" && source[offset + 2] !== "\n")
          break;
        if (ch === "\n")
          fold += "\n";
        offset += 1;
        ch = source[offset + 1];
      }
      if (!fold)
        fold = " ";
      return { fold, offset };
    }
    var escapeCodes = {
      "0": "\0",
      // null character
      a: "\x07",
      // bell character
      b: "\b",
      // backspace
      e: "\x1B",
      // escape character
      f: "\f",
      // form feed
      n: "\n",
      // line feed
      r: "\r",
      // carriage return
      t: "	",
      // horizontal tab
      v: "\v",
      // vertical tab
      N: "\x85",
      // Unicode next line
      _: "\xA0",
      // Unicode non-breaking space
      L: "\u2028",
      // Unicode line separator
      P: "\u2029",
      // Unicode paragraph separator
      " ": " ",
      '"': '"',
      "/": "/",
      "\\": "\\",
      "	": "	"
    };
    function parseCharCode(source, offset, length, onError) {
      const cc = source.substr(offset, length);
      const ok = cc.length === length && /^[0-9a-fA-F]+$/.test(cc);
      const code = ok ? parseInt(cc, 16) : NaN;
      try {
        return String.fromCodePoint(code);
      } catch {
        const raw = source.substr(offset - 2, length + 2);
        onError(offset - 2, "BAD_DQ_ESCAPE", `Invalid escape sequence ${raw}`);
        return raw;
      }
    }
    exports.resolveFlowScalar = resolveFlowScalar;
  }
});

// node_modules/yaml/dist/compose/compose-scalar.js
var require_compose_scalar = __commonJS({
  "node_modules/yaml/dist/compose/compose-scalar.js"(exports) {
    "use strict";
    var identity = require_identity();
    var Scalar = require_Scalar();
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    function composeScalar(ctx, token, tagToken, onError) {
      const { value, type, comment, range } = token.type === "block-scalar" ? resolveBlockScalar.resolveBlockScalar(ctx, token, onError) : resolveFlowScalar.resolveFlowScalar(token, ctx.options.strict, onError);
      const tagName = tagToken ? ctx.directives.tagName(tagToken.source, (msg) => onError(tagToken, "TAG_RESOLVE_FAILED", msg)) : null;
      let tag;
      if (ctx.options.stringKeys && ctx.atKey) {
        tag = ctx.schema[identity.SCALAR];
      } else if (tagName)
        tag = findScalarTagByName(ctx.schema, value, tagName, tagToken, onError);
      else if (token.type === "scalar")
        tag = findScalarTagByTest(ctx, value, token, onError);
      else
        tag = ctx.schema[identity.SCALAR];
      let scalar;
      try {
        const res = tag.resolve(value, (msg) => onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg), ctx.options);
        scalar = identity.isScalar(res) ? res : new Scalar.Scalar(res);
      } catch (error) {
        const msg = error instanceof Error ? error.message : String(error);
        onError(tagToken ?? token, "TAG_RESOLVE_FAILED", msg);
        scalar = new Scalar.Scalar(value);
      }
      scalar.range = range;
      scalar.source = value;
      if (type)
        scalar.type = type;
      if (tagName)
        scalar.tag = tagName;
      if (tag.format)
        scalar.format = tag.format;
      if (comment)
        scalar.comment = comment;
      return scalar;
    }
    function findScalarTagByName(schema, value, tagName, tagToken, onError) {
      if (tagName === "!")
        return schema[identity.SCALAR];
      const matchWithTest = [];
      for (const tag of schema.tags) {
        if (!tag.collection && tag.tag === tagName) {
          if (tag.default && tag.test)
            matchWithTest.push(tag);
          else
            return tag;
        }
      }
      for (const tag of matchWithTest)
        if (tag.test?.test(value))
          return tag;
      const kt = schema.knownTags[tagName];
      if (kt && !kt.collection) {
        schema.tags.push(Object.assign({}, kt, { default: false, test: void 0 }));
        return kt;
      }
      onError(tagToken, "TAG_RESOLVE_FAILED", `Unresolved tag: ${tagName}`, tagName !== "tag:yaml.org,2002:str");
      return schema[identity.SCALAR];
    }
    function findScalarTagByTest({ atKey, directives, schema }, value, token, onError) {
      const tag = schema.tags.find((tag2) => (tag2.default === true || atKey && tag2.default === "key") && tag2.test?.test(value)) || schema[identity.SCALAR];
      if (schema.compat) {
        const compat = schema.compat.find((tag2) => tag2.default && tag2.test?.test(value)) ?? schema[identity.SCALAR];
        if (tag.tag !== compat.tag) {
          const ts = directives.tagString(tag.tag);
          const cs = directives.tagString(compat.tag);
          const msg = `Value may be parsed as either ${ts} or ${cs}`;
          onError(token, "TAG_RESOLVE_FAILED", msg, true);
        }
      }
      return tag;
    }
    exports.composeScalar = composeScalar;
  }
});

// node_modules/yaml/dist/compose/util-empty-scalar-position.js
var require_util_empty_scalar_position = __commonJS({
  "node_modules/yaml/dist/compose/util-empty-scalar-position.js"(exports) {
    "use strict";
    function emptyScalarPosition(offset, before, pos) {
      if (before) {
        pos ?? (pos = before.length);
        for (let i = pos - 1; i >= 0; --i) {
          let st = before[i];
          switch (st.type) {
            case "space":
            case "comment":
            case "newline":
              offset -= st.source.length;
              continue;
          }
          st = before[++i];
          while (st?.type === "space") {
            offset += st.source.length;
            st = before[++i];
          }
          break;
        }
      }
      return offset;
    }
    exports.emptyScalarPosition = emptyScalarPosition;
  }
});

// node_modules/yaml/dist/compose/compose-node.js
var require_compose_node = __commonJS({
  "node_modules/yaml/dist/compose/compose-node.js"(exports) {
    "use strict";
    var Alias = require_Alias();
    var identity = require_identity();
    var composeCollection = require_compose_collection();
    var composeScalar = require_compose_scalar();
    var resolveEnd = require_resolve_end();
    var utilEmptyScalarPosition = require_util_empty_scalar_position();
    var CN = { composeNode, composeEmptyNode };
    function composeNode(ctx, token, props, onError) {
      const atKey = ctx.atKey;
      const { spaceBefore, comment, anchor, tag } = props;
      let node;
      let isSrcToken = true;
      switch (token.type) {
        case "alias":
          node = composeAlias(ctx, token, onError);
          if (anchor || tag)
            onError(token, "ALIAS_PROPS", "An alias node must not specify any properties");
          break;
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "block-scalar":
          node = composeScalar.composeScalar(ctx, token, tag, onError);
          if (anchor)
            node.anchor = anchor.source.substring(1);
          break;
        case "block-map":
        case "block-seq":
        case "flow-collection":
          try {
            node = composeCollection.composeCollection(CN, ctx, token, props, onError);
            if (anchor)
              node.anchor = anchor.source.substring(1);
          } catch (error) {
            const message = error instanceof Error ? error.message : String(error);
            onError(token, "RESOURCE_EXHAUSTION", message);
          }
          break;
        default: {
          const message = token.type === "error" ? token.message : `Unsupported token (type: ${token.type})`;
          onError(token, "UNEXPECTED_TOKEN", message);
          isSrcToken = false;
        }
      }
      node ?? (node = composeEmptyNode(ctx, token.offset, void 0, null, props, onError));
      if (anchor && node.anchor === "")
        onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      if (atKey && ctx.options.stringKeys && (!identity.isScalar(node) || typeof node.value !== "string" || node.tag && node.tag !== "tag:yaml.org,2002:str")) {
        const msg = "With stringKeys, all keys must be strings";
        onError(tag ?? token, "NON_STRING_KEY", msg);
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        if (token.type === "scalar" && token.source === "")
          node.comment = comment;
        else
          node.commentBefore = comment;
      }
      if (ctx.options.keepSourceTokens && isSrcToken)
        node.srcToken = token;
      return node;
    }
    function composeEmptyNode(ctx, offset, before, pos, { spaceBefore, comment, anchor, tag, end }, onError) {
      const token = {
        type: "scalar",
        offset: utilEmptyScalarPosition.emptyScalarPosition(offset, before, pos),
        indent: -1,
        source: ""
      };
      const node = composeScalar.composeScalar(ctx, token, tag, onError);
      if (anchor) {
        node.anchor = anchor.source.substring(1);
        if (node.anchor === "")
          onError(anchor, "BAD_ALIAS", "Anchor cannot be an empty string");
      }
      if (spaceBefore)
        node.spaceBefore = true;
      if (comment) {
        node.comment = comment;
        node.range[2] = end;
      }
      return node;
    }
    function composeAlias({ options }, { offset, source, end }, onError) {
      const alias2 = new Alias.Alias(source.substring(1));
      if (alias2.source === "")
        onError(offset, "BAD_ALIAS", "Alias cannot be an empty string");
      if (alias2.source.endsWith(":"))
        onError(offset + source.length - 1, "BAD_ALIAS", "Alias ending in : is ambiguous", true);
      const valueEnd = offset + source.length;
      const re = resolveEnd.resolveEnd(end, valueEnd, options.strict, onError);
      alias2.range = [offset, valueEnd, re.offset];
      if (re.comment)
        alias2.comment = re.comment;
      return alias2;
    }
    exports.composeEmptyNode = composeEmptyNode;
    exports.composeNode = composeNode;
  }
});

// node_modules/yaml/dist/compose/compose-doc.js
var require_compose_doc = __commonJS({
  "node_modules/yaml/dist/compose/compose-doc.js"(exports) {
    "use strict";
    var Document = require_Document();
    var composeNode = require_compose_node();
    var resolveEnd = require_resolve_end();
    var resolveProps = require_resolve_props();
    function composeDoc(options, directives, { offset, start: start2, value, end }, onError) {
      const opts = Object.assign({ _directives: directives }, options);
      const doc = new Document.Document(void 0, opts);
      const ctx = {
        atKey: false,
        atRoot: true,
        directives: doc.directives,
        options: doc.options,
        schema: doc.schema
      };
      const props = resolveProps.resolveProps(start2, {
        indicator: "doc-start",
        next: value ?? end?.[0],
        offset,
        onError,
        parentIndent: 0,
        startOnNewline: true
      });
      if (props.found) {
        doc.directives.docStart = true;
        if (value && (value.type === "block-map" || value.type === "block-seq") && !props.hasNewline)
          onError(props.end, "MISSING_CHAR", "Block collection cannot start on same line with directives-end marker");
      }
      doc.contents = value ? composeNode.composeNode(ctx, value, props, onError) : composeNode.composeEmptyNode(ctx, props.end, start2, null, props, onError);
      const contentEnd = doc.contents.range[2];
      const re = resolveEnd.resolveEnd(end, contentEnd, false, onError);
      if (re.comment)
        doc.comment = re.comment;
      doc.range = [offset, contentEnd, re.offset];
      return doc;
    }
    exports.composeDoc = composeDoc;
  }
});

// node_modules/yaml/dist/compose/composer.js
var require_composer = __commonJS({
  "node_modules/yaml/dist/compose/composer.js"(exports) {
    "use strict";
    var node_process = __require("process");
    var directives = require_directives();
    var Document = require_Document();
    var errors = require_errors();
    var identity = require_identity();
    var composeDoc = require_compose_doc();
    var resolveEnd = require_resolve_end();
    function getErrorPos(src) {
      if (typeof src === "number")
        return [src, src + 1];
      if (Array.isArray(src))
        return src.length === 2 ? src : [src[0], src[1]];
      const { offset, source } = src;
      return [offset, offset + (typeof source === "string" ? source.length : 1)];
    }
    function parsePrelude(prelude) {
      let comment = "";
      let atComment = false;
      let afterEmptyLine = false;
      for (let i = 0; i < prelude.length; ++i) {
        const source = prelude[i];
        switch (source[0]) {
          case "#":
            comment += (comment === "" ? "" : afterEmptyLine ? "\n\n" : "\n") + (source.substring(1) || " ");
            atComment = true;
            afterEmptyLine = false;
            break;
          case "%":
            if (prelude[i + 1]?.[0] !== "#")
              i += 1;
            atComment = false;
            break;
          default:
            if (!atComment)
              afterEmptyLine = true;
            atComment = false;
        }
      }
      return { comment, afterEmptyLine };
    }
    var Composer = class {
      constructor(options = {}) {
        this.doc = null;
        this.atDirectives = false;
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
        this.onError = (source, code, message, warning) => {
          const pos = getErrorPos(source);
          if (warning)
            this.warnings.push(new errors.YAMLWarning(pos, code, message));
          else
            this.errors.push(new errors.YAMLParseError(pos, code, message));
        };
        this.directives = new directives.Directives({ version: options.version || "1.2" });
        this.options = options;
      }
      decorate(doc, afterDoc) {
        const { comment, afterEmptyLine } = parsePrelude(this.prelude);
        if (comment) {
          const dc = doc.contents;
          if (afterDoc) {
            doc.comment = doc.comment ? `${doc.comment}
${comment}` : comment;
          } else if (afterEmptyLine || doc.directives.docStart || !dc) {
            doc.commentBefore = comment;
          } else if (identity.isCollection(dc) && !dc.flow && dc.items.length > 0) {
            let it = dc.items[0];
            if (identity.isPair(it))
              it = it.key;
            const cb = it.commentBefore;
            it.commentBefore = cb ? `${comment}
${cb}` : comment;
          } else {
            const cb = dc.commentBefore;
            dc.commentBefore = cb ? `${comment}
${cb}` : comment;
          }
        }
        if (afterDoc) {
          for (let i = 0; i < this.errors.length; ++i)
            doc.errors.push(this.errors[i]);
          for (let i = 0; i < this.warnings.length; ++i)
            doc.warnings.push(this.warnings[i]);
        } else {
          doc.errors = this.errors;
          doc.warnings = this.warnings;
        }
        this.prelude = [];
        this.errors = [];
        this.warnings = [];
      }
      /**
       * Current stream status information.
       *
       * Mostly useful at the end of input for an empty stream.
       */
      streamInfo() {
        return {
          comment: parsePrelude(this.prelude).comment,
          directives: this.directives,
          errors: this.errors,
          warnings: this.warnings
        };
      }
      /**
       * Compose tokens into documents.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *compose(tokens, forceDoc = false, endOffset = -1) {
        for (const token of tokens)
          yield* this.next(token);
        yield* this.end(forceDoc, endOffset);
      }
      /** Advance the composer by one CST token. */
      *next(token) {
        if (node_process.env.LOG_STREAM)
          console.dir(token, { depth: null });
        switch (token.type) {
          case "directive":
            this.directives.add(token.source, (offset, message, warning) => {
              const pos = getErrorPos(token);
              pos[0] += offset;
              this.onError(pos, "BAD_DIRECTIVE", message, warning);
            });
            this.prelude.push(token.source);
            this.atDirectives = true;
            break;
          case "document": {
            const doc = composeDoc.composeDoc(this.options, this.directives, token, this.onError);
            if (this.atDirectives && !doc.directives.docStart)
              this.onError(token, "MISSING_CHAR", "Missing directives-end/doc-start indicator line");
            this.decorate(doc, false);
            if (this.doc)
              yield this.doc;
            this.doc = doc;
            this.atDirectives = false;
            break;
          }
          case "byte-order-mark":
          case "space":
            break;
          case "comment":
          case "newline":
            this.prelude.push(token.source);
            break;
          case "error": {
            const msg = token.source ? `${token.message}: ${JSON.stringify(token.source)}` : token.message;
            const error = new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg);
            if (this.atDirectives || !this.doc)
              this.errors.push(error);
            else
              this.doc.errors.push(error);
            break;
          }
          case "doc-end": {
            if (!this.doc) {
              const msg = "Unexpected doc-end without preceding document";
              this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", msg));
              break;
            }
            this.doc.directives.docEnd = true;
            const end = resolveEnd.resolveEnd(token.end, token.offset + token.source.length, this.doc.options.strict, this.onError);
            this.decorate(this.doc, true);
            if (end.comment) {
              const dc = this.doc.comment;
              this.doc.comment = dc ? `${dc}
${end.comment}` : end.comment;
            }
            this.doc.range[2] = end.offset;
            break;
          }
          default:
            this.errors.push(new errors.YAMLParseError(getErrorPos(token), "UNEXPECTED_TOKEN", `Unsupported token ${token.type}`));
        }
      }
      /**
       * Call at end of input to yield any remaining document.
       *
       * @param forceDoc - If the stream contains no document, still emit a final document including any comments and directives that would be applied to a subsequent document.
       * @param endOffset - Should be set if `forceDoc` is also set, to set the document range end and to indicate errors correctly.
       */
      *end(forceDoc = false, endOffset = -1) {
        if (this.doc) {
          this.decorate(this.doc, true);
          yield this.doc;
          this.doc = null;
        } else if (forceDoc) {
          const opts = Object.assign({ _directives: this.directives }, this.options);
          const doc = new Document.Document(void 0, opts);
          if (this.atDirectives)
            this.onError(endOffset, "MISSING_CHAR", "Missing directives-end indicator line");
          doc.range = [0, endOffset, endOffset];
          this.decorate(doc, false);
          yield doc;
        }
      }
    };
    exports.Composer = Composer;
  }
});

// node_modules/yaml/dist/parse/cst-scalar.js
var require_cst_scalar = __commonJS({
  "node_modules/yaml/dist/parse/cst-scalar.js"(exports) {
    "use strict";
    var resolveBlockScalar = require_resolve_block_scalar();
    var resolveFlowScalar = require_resolve_flow_scalar();
    var errors = require_errors();
    var stringifyString = require_stringifyString();
    function resolveAsScalar(token, strict = true, onError) {
      if (token) {
        const _onError = (pos, code, message) => {
          const offset = typeof pos === "number" ? pos : Array.isArray(pos) ? pos[0] : pos.offset;
          if (onError)
            onError(offset, code, message);
          else
            throw new errors.YAMLParseError([offset, offset + 1], code, message);
        };
        switch (token.type) {
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return resolveFlowScalar.resolveFlowScalar(token, strict, _onError);
          case "block-scalar":
            return resolveBlockScalar.resolveBlockScalar({ options: { strict } }, token, _onError);
        }
      }
      return null;
    }
    function createScalarToken(value, context) {
      const { implicitKey = false, indent, inFlow = false, offset = -1, type = "PLAIN" } = context;
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey,
        indent: indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      const end = context.end ?? [
        { type: "newline", offset: -1, indent, source: "\n" }
      ];
      switch (source[0]) {
        case "|":
        case ">": {
          const he = source.indexOf("\n");
          const head = source.substring(0, he);
          const body = source.substring(he + 1) + "\n";
          const props = [
            { type: "block-scalar-header", offset, indent, source: head }
          ];
          if (!addEndtoBlockProps(props, end))
            props.push({ type: "newline", offset: -1, indent, source: "\n" });
          return { type: "block-scalar", offset, indent, props, source: body };
        }
        case '"':
          return { type: "double-quoted-scalar", offset, indent, source, end };
        case "'":
          return { type: "single-quoted-scalar", offset, indent, source, end };
        default:
          return { type: "scalar", offset, indent, source, end };
      }
    }
    function setScalarValue(token, value, context = {}) {
      let { afterKey = false, implicitKey = false, inFlow = false, type } = context;
      let indent = "indent" in token ? token.indent : null;
      if (afterKey && typeof indent === "number")
        indent += 2;
      if (!type)
        switch (token.type) {
          case "single-quoted-scalar":
            type = "QUOTE_SINGLE";
            break;
          case "double-quoted-scalar":
            type = "QUOTE_DOUBLE";
            break;
          case "block-scalar": {
            const header = token.props[0];
            if (header.type !== "block-scalar-header")
              throw new Error("Invalid block scalar header");
            type = header.source[0] === ">" ? "BLOCK_FOLDED" : "BLOCK_LITERAL";
            break;
          }
          default:
            type = "PLAIN";
        }
      const source = stringifyString.stringifyString({ type, value }, {
        implicitKey: implicitKey || indent === null,
        indent: indent !== null && indent > 0 ? " ".repeat(indent) : "",
        inFlow,
        options: { blockQuote: true, lineWidth: -1 }
      });
      switch (source[0]) {
        case "|":
        case ">":
          setBlockScalarValue(token, source);
          break;
        case '"':
          setFlowScalarValue(token, source, "double-quoted-scalar");
          break;
        case "'":
          setFlowScalarValue(token, source, "single-quoted-scalar");
          break;
        default:
          setFlowScalarValue(token, source, "scalar");
      }
    }
    function setBlockScalarValue(token, source) {
      const he = source.indexOf("\n");
      const head = source.substring(0, he);
      const body = source.substring(he + 1) + "\n";
      if (token.type === "block-scalar") {
        const header = token.props[0];
        if (header.type !== "block-scalar-header")
          throw new Error("Invalid block scalar header");
        header.source = head;
        token.source = body;
      } else {
        const { offset } = token;
        const indent = "indent" in token ? token.indent : -1;
        const props = [
          { type: "block-scalar-header", offset, indent, source: head }
        ];
        if (!addEndtoBlockProps(props, "end" in token ? token.end : void 0))
          props.push({ type: "newline", offset: -1, indent, source: "\n" });
        for (const key of Object.keys(token))
          if (key !== "type" && key !== "offset")
            delete token[key];
        Object.assign(token, { type: "block-scalar", indent, props, source: body });
      }
    }
    function addEndtoBlockProps(props, end) {
      if (end)
        for (const st of end)
          switch (st.type) {
            case "space":
            case "comment":
              props.push(st);
              break;
            case "newline":
              props.push(st);
              return true;
          }
      return false;
    }
    function setFlowScalarValue(token, source, type) {
      switch (token.type) {
        case "scalar":
        case "double-quoted-scalar":
        case "single-quoted-scalar":
          token.type = type;
          token.source = source;
          break;
        case "block-scalar": {
          const end = token.props.slice(1);
          let oa = source.length;
          if (token.props[0].type === "block-scalar-header")
            oa -= token.props[0].source.length;
          for (const tok of end)
            tok.offset += oa;
          delete token.props;
          Object.assign(token, { type, source, end });
          break;
        }
        case "block-map":
        case "block-seq": {
          const offset = token.offset + source.length;
          const nl = { type: "newline", offset, indent: token.indent, source: "\n" };
          delete token.items;
          Object.assign(token, { type, source, end: [nl] });
          break;
        }
        default: {
          const indent = "indent" in token ? token.indent : -1;
          const end = "end" in token && Array.isArray(token.end) ? token.end.filter((st) => st.type === "space" || st.type === "comment" || st.type === "newline") : [];
          for (const key of Object.keys(token))
            if (key !== "type" && key !== "offset")
              delete token[key];
          Object.assign(token, { type, indent, source, end });
        }
      }
    }
    exports.createScalarToken = createScalarToken;
    exports.resolveAsScalar = resolveAsScalar;
    exports.setScalarValue = setScalarValue;
  }
});

// node_modules/yaml/dist/parse/cst-stringify.js
var require_cst_stringify = __commonJS({
  "node_modules/yaml/dist/parse/cst-stringify.js"(exports) {
    "use strict";
    var stringify2 = (cst) => "type" in cst ? stringifyToken(cst) : stringifyItem(cst);
    function stringifyToken(token) {
      switch (token.type) {
        case "block-scalar": {
          let res = "";
          for (const tok of token.props)
            res += stringifyToken(tok);
          return res + token.source;
        }
        case "block-map":
        case "block-seq": {
          let res = "";
          for (const item of token.items)
            res += stringifyItem(item);
          return res;
        }
        case "flow-collection": {
          let res = token.start.source;
          for (const item of token.items)
            res += stringifyItem(item);
          for (const st of token.end)
            res += st.source;
          return res;
        }
        case "document": {
          let res = stringifyItem(token);
          if (token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
        default: {
          let res = token.source;
          if ("end" in token && token.end)
            for (const st of token.end)
              res += st.source;
          return res;
        }
      }
    }
    function stringifyItem({ start: start2, key, sep, value }) {
      let res = "";
      for (const st of start2)
        res += st.source;
      if (key)
        res += stringifyToken(key);
      if (sep)
        for (const st of sep)
          res += st.source;
      if (value)
        res += stringifyToken(value);
      return res;
    }
    exports.stringify = stringify2;
  }
});

// node_modules/yaml/dist/parse/cst-visit.js
var require_cst_visit = __commonJS({
  "node_modules/yaml/dist/parse/cst-visit.js"(exports) {
    "use strict";
    var BREAK = /* @__PURE__ */ Symbol("break visit");
    var SKIP2 = /* @__PURE__ */ Symbol("skip children");
    var REMOVE = /* @__PURE__ */ Symbol("remove item");
    function visit(cst, visitor) {
      if ("type" in cst && cst.type === "document")
        cst = { start: cst.start, value: cst.value };
      _visit(Object.freeze([]), cst, visitor);
    }
    visit.BREAK = BREAK;
    visit.SKIP = SKIP2;
    visit.REMOVE = REMOVE;
    visit.itemAtPath = (cst, path11) => {
      let item = cst;
      for (const [field, index] of path11) {
        const tok = item?.[field];
        if (tok && "items" in tok) {
          item = tok.items[index];
        } else
          return void 0;
      }
      return item;
    };
    visit.parentCollection = (cst, path11) => {
      const parent = visit.itemAtPath(cst, path11.slice(0, -1));
      const field = path11[path11.length - 1][0];
      const coll = parent?.[field];
      if (coll && "items" in coll)
        return coll;
      throw new Error("Parent collection not found");
    };
    function _visit(path11, item, visitor) {
      let ctrl = visitor(item, path11);
      if (typeof ctrl === "symbol")
        return ctrl;
      for (const field of ["key", "value"]) {
        const token = item[field];
        if (token && "items" in token) {
          for (let i = 0; i < token.items.length; ++i) {
            const ci = _visit(Object.freeze(path11.concat([[field, i]])), token.items[i], visitor);
            if (typeof ci === "number")
              i = ci - 1;
            else if (ci === BREAK)
              return BREAK;
            else if (ci === REMOVE) {
              token.items.splice(i, 1);
              i -= 1;
            }
          }
          if (typeof ctrl === "function" && field === "key")
            ctrl = ctrl(item, path11);
        }
      }
      return typeof ctrl === "function" ? ctrl(item, path11) : ctrl;
    }
    exports.visit = visit;
  }
});

// node_modules/yaml/dist/parse/cst.js
var require_cst = __commonJS({
  "node_modules/yaml/dist/parse/cst.js"(exports) {
    "use strict";
    var cstScalar = require_cst_scalar();
    var cstStringify = require_cst_stringify();
    var cstVisit = require_cst_visit();
    var BOM = "\uFEFF";
    var DOCUMENT = "";
    var FLOW_END = "";
    var SCALAR = "";
    var isCollection = (token) => !!token && "items" in token;
    var isScalar = (token) => !!token && (token.type === "scalar" || token.type === "single-quoted-scalar" || token.type === "double-quoted-scalar" || token.type === "block-scalar");
    function prettyToken(token) {
      switch (token) {
        case BOM:
          return "<BOM>";
        case DOCUMENT:
          return "<DOC>";
        case FLOW_END:
          return "<FLOW_END>";
        case SCALAR:
          return "<SCALAR>";
        default:
          return JSON.stringify(token);
      }
    }
    function tokenType(source) {
      switch (source) {
        case BOM:
          return "byte-order-mark";
        case DOCUMENT:
          return "doc-mode";
        case FLOW_END:
          return "flow-error-end";
        case SCALAR:
          return "scalar";
        case "---":
          return "doc-start";
        case "...":
          return "doc-end";
        case "":
        case "\n":
        case "\r\n":
          return "newline";
        case "-":
          return "seq-item-ind";
        case "?":
          return "explicit-key-ind";
        case ":":
          return "map-value-ind";
        case "{":
          return "flow-map-start";
        case "}":
          return "flow-map-end";
        case "[":
          return "flow-seq-start";
        case "]":
          return "flow-seq-end";
        case ",":
          return "comma";
      }
      switch (source[0]) {
        case " ":
        case "	":
          return "space";
        case "#":
          return "comment";
        case "%":
          return "directive-line";
        case "*":
          return "alias";
        case "&":
          return "anchor";
        case "!":
          return "tag";
        case "'":
          return "single-quoted-scalar";
        case '"':
          return "double-quoted-scalar";
        case "|":
        case ">":
          return "block-scalar-header";
      }
      return null;
    }
    exports.createScalarToken = cstScalar.createScalarToken;
    exports.resolveAsScalar = cstScalar.resolveAsScalar;
    exports.setScalarValue = cstScalar.setScalarValue;
    exports.stringify = cstStringify.stringify;
    exports.visit = cstVisit.visit;
    exports.BOM = BOM;
    exports.DOCUMENT = DOCUMENT;
    exports.FLOW_END = FLOW_END;
    exports.SCALAR = SCALAR;
    exports.isCollection = isCollection;
    exports.isScalar = isScalar;
    exports.prettyToken = prettyToken;
    exports.tokenType = tokenType;
  }
});

// node_modules/yaml/dist/parse/lexer.js
var require_lexer = __commonJS({
  "node_modules/yaml/dist/parse/lexer.js"(exports) {
    "use strict";
    var cst = require_cst();
    function isEmpty(ch) {
      switch (ch) {
        case void 0:
        case " ":
        case "\n":
        case "\r":
        case "	":
          return true;
        default:
          return false;
      }
    }
    var hexDigits = new Set("0123456789ABCDEFabcdef");
    var tagChars = new Set("0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz-#;/?:@&=+$_.!~*'()");
    var flowIndicatorChars = new Set(",[]{}");
    var invalidAnchorChars = new Set(" ,[]{}\n\r	");
    var isNotAnchorChar = (ch) => !ch || invalidAnchorChars.has(ch);
    var Lexer = class {
      constructor() {
        this.atEnd = false;
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        this.buffer = "";
        this.flowKey = false;
        this.flowLevel = 0;
        this.indentNext = 0;
        this.indentValue = 0;
        this.lineEndPos = null;
        this.next = null;
        this.pos = 0;
      }
      /**
       * Generate YAML tokens from the `source` string. If `incomplete`,
       * a part of the last line may be left as a buffer for the next call.
       *
       * @returns A generator of lexical tokens
       */
      *lex(source, incomplete = false) {
        if (source) {
          if (typeof source !== "string")
            throw TypeError("source is not a string");
          this.buffer = this.buffer ? this.buffer + source : source;
          this.lineEndPos = null;
        }
        this.atEnd = !incomplete;
        let next = this.next ?? "stream";
        while (next && (incomplete || this.hasChars(1)))
          next = yield* this.parseNext(next);
      }
      atLineEnd() {
        let i = this.pos;
        let ch = this.buffer[i];
        while (ch === " " || ch === "	")
          ch = this.buffer[++i];
        if (!ch || ch === "#" || ch === "\n")
          return true;
        if (ch === "\r")
          return this.buffer[i + 1] === "\n";
        return false;
      }
      charAt(n2) {
        return this.buffer[this.pos + n2];
      }
      continueScalar(offset) {
        let ch = this.buffer[offset];
        if (this.indentNext > 0) {
          let indent = 0;
          while (ch === " ")
            ch = this.buffer[++indent + offset];
          if (ch === "\r") {
            const next = this.buffer[indent + offset + 1];
            if (next === "\n" || !next && !this.atEnd)
              return offset + indent + 1;
          }
          return ch === "\n" || indent >= this.indentNext || !ch && !this.atEnd ? offset + indent : -1;
        }
        if (ch === "-" || ch === ".") {
          const dt = this.buffer.substr(offset, 3);
          if ((dt === "---" || dt === "...") && isEmpty(this.buffer[offset + 3]))
            return -1;
        }
        return offset;
      }
      getLine() {
        let end = this.lineEndPos;
        if (typeof end !== "number" || end !== -1 && end < this.pos) {
          end = this.buffer.indexOf("\n", this.pos);
          this.lineEndPos = end;
        }
        if (end === -1)
          return this.atEnd ? this.buffer.substring(this.pos) : null;
        if (this.buffer[end - 1] === "\r")
          end -= 1;
        return this.buffer.substring(this.pos, end);
      }
      hasChars(n2) {
        return this.pos + n2 <= this.buffer.length;
      }
      setNext(state) {
        this.buffer = this.buffer.substring(this.pos);
        this.pos = 0;
        this.lineEndPos = null;
        this.next = state;
        return null;
      }
      peek(n2) {
        return this.buffer.substr(this.pos, n2);
      }
      *parseNext(next) {
        switch (next) {
          case "stream":
            return yield* this.parseStream();
          case "line-start":
            return yield* this.parseLineStart();
          case "block-start":
            return yield* this.parseBlockStart();
          case "doc":
            return yield* this.parseDocument();
          case "flow":
            return yield* this.parseFlowCollection();
          case "quoted-scalar":
            return yield* this.parseQuotedScalar();
          case "block-scalar":
            return yield* this.parseBlockScalar();
          case "plain-scalar":
            return yield* this.parsePlainScalar();
        }
      }
      *parseStream() {
        let line = this.getLine();
        if (line === null)
          return this.setNext("stream");
        if (line[0] === cst.BOM) {
          yield* this.pushCount(1);
          line = line.substring(1);
        }
        if (line[0] === "%") {
          let dirEnd = line.length;
          let cs = line.indexOf("#");
          while (cs !== -1) {
            const ch = line[cs - 1];
            if (ch === " " || ch === "	") {
              dirEnd = cs - 1;
              break;
            } else {
              cs = line.indexOf("#", cs + 1);
            }
          }
          while (true) {
            const ch = line[dirEnd - 1];
            if (ch === " " || ch === "	")
              dirEnd -= 1;
            else
              break;
          }
          const n2 = (yield* this.pushCount(dirEnd)) + (yield* this.pushSpaces(true));
          yield* this.pushCount(line.length - n2);
          this.pushNewline();
          return "stream";
        }
        if (this.atLineEnd()) {
          const sp = yield* this.pushSpaces(true);
          yield* this.pushCount(line.length - sp);
          yield* this.pushNewline();
          return "stream";
        }
        yield cst.DOCUMENT;
        return yield* this.parseLineStart();
      }
      *parseLineStart() {
        const ch = this.charAt(0);
        if (!ch && !this.atEnd)
          return this.setNext("line-start");
        if (ch === "-" || ch === ".") {
          if (!this.atEnd && !this.hasChars(4))
            return this.setNext("line-start");
          const s = this.peek(3);
          if ((s === "---" || s === "...") && isEmpty(this.charAt(3))) {
            yield* this.pushCount(3);
            this.indentValue = 0;
            this.indentNext = 0;
            return s === "---" ? "doc" : "stream";
          }
        }
        this.indentValue = yield* this.pushSpaces(false);
        if (this.indentNext > this.indentValue && !isEmpty(this.charAt(1)))
          this.indentNext = this.indentValue;
        return yield* this.parseBlockStart();
      }
      *parseBlockStart() {
        const [ch0, ch1] = this.peek(2);
        if (!ch1 && !this.atEnd)
          return this.setNext("block-start");
        if ((ch0 === "-" || ch0 === "?" || ch0 === ":") && isEmpty(ch1)) {
          const n2 = (yield* this.pushCount(1)) + (yield* this.pushSpaces(true));
          this.indentNext = this.indentValue + 1;
          this.indentValue += n2;
          return "block-start";
        }
        return "doc";
      }
      *parseDocument() {
        yield* this.pushSpaces(true);
        const line = this.getLine();
        if (line === null)
          return this.setNext("doc");
        let n2 = yield* this.pushIndicators();
        switch (line[n2]) {
          case "#":
            yield* this.pushCount(line.length - n2);
          // fallthrough
          case void 0:
            yield* this.pushNewline();
            return yield* this.parseLineStart();
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel = 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            return "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "doc";
          case '"':
          case "'":
            return yield* this.parseQuotedScalar();
          case "|":
          case ">":
            n2 += yield* this.parseBlockScalarHeader();
            n2 += yield* this.pushSpaces(true);
            yield* this.pushCount(line.length - n2);
            yield* this.pushNewline();
            return yield* this.parseBlockScalar();
          default:
            return yield* this.parsePlainScalar();
        }
      }
      *parseFlowCollection() {
        let nl, sp;
        let indent = -1;
        do {
          nl = yield* this.pushNewline();
          if (nl > 0) {
            sp = yield* this.pushSpaces(false);
            this.indentValue = indent = sp;
          } else {
            sp = 0;
          }
          sp += yield* this.pushSpaces(true);
        } while (nl + sp > 0);
        const line = this.getLine();
        if (line === null)
          return this.setNext("flow");
        if (indent !== -1 && indent < this.indentNext && line[0] !== "#" || indent === 0 && (line.startsWith("---") || line.startsWith("...")) && isEmpty(line[3])) {
          const atFlowEndMarker = indent === this.indentNext - 1 && this.flowLevel === 1 && (line[0] === "]" || line[0] === "}");
          if (!atFlowEndMarker) {
            this.flowLevel = 0;
            yield cst.FLOW_END;
            return yield* this.parseLineStart();
          }
        }
        let n2 = 0;
        while (line[n2] === ",") {
          n2 += yield* this.pushCount(1);
          n2 += yield* this.pushSpaces(true);
          this.flowKey = false;
        }
        n2 += yield* this.pushIndicators();
        switch (line[n2]) {
          case void 0:
            return "flow";
          case "#":
            yield* this.pushCount(line.length - n2);
            return "flow";
          case "{":
          case "[":
            yield* this.pushCount(1);
            this.flowKey = false;
            this.flowLevel += 1;
            return "flow";
          case "}":
          case "]":
            yield* this.pushCount(1);
            this.flowKey = true;
            this.flowLevel -= 1;
            return this.flowLevel ? "flow" : "doc";
          case "*":
            yield* this.pushUntil(isNotAnchorChar);
            return "flow";
          case '"':
          case "'":
            this.flowKey = true;
            return yield* this.parseQuotedScalar();
          case ":": {
            const next = this.charAt(1);
            if (this.flowKey || isEmpty(next) || next === ",") {
              this.flowKey = false;
              yield* this.pushCount(1);
              yield* this.pushSpaces(true);
              return "flow";
            }
          }
          // fallthrough
          default:
            this.flowKey = false;
            return yield* this.parsePlainScalar();
        }
      }
      *parseQuotedScalar() {
        const quote2 = this.charAt(0);
        let end = this.buffer.indexOf(quote2, this.pos + 1);
        if (quote2 === "'") {
          while (end !== -1 && this.buffer[end + 1] === "'")
            end = this.buffer.indexOf("'", end + 2);
        } else {
          while (end !== -1) {
            let n2 = 0;
            while (this.buffer[end - 1 - n2] === "\\")
              n2 += 1;
            if (n2 % 2 === 0)
              break;
            end = this.buffer.indexOf('"', end + 1);
          }
        }
        const qb = this.buffer.substring(0, end);
        let nl = qb.indexOf("\n", this.pos);
        if (nl !== -1) {
          while (nl !== -1) {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = qb.indexOf("\n", cs);
          }
          if (nl !== -1) {
            end = nl - (qb[nl - 1] === "\r" ? 2 : 1);
          }
        }
        if (end === -1) {
          if (!this.atEnd)
            return this.setNext("quoted-scalar");
          end = this.buffer.length;
        }
        yield* this.pushToIndex(end + 1, false);
        return this.flowLevel ? "flow" : "doc";
      }
      *parseBlockScalarHeader() {
        this.blockScalarIndent = -1;
        this.blockScalarKeep = false;
        let i = this.pos;
        while (true) {
          const ch = this.buffer[++i];
          if (ch === "+")
            this.blockScalarKeep = true;
          else if (ch > "0" && ch <= "9")
            this.blockScalarIndent = Number(ch) - 1;
          else if (ch !== "-")
            break;
        }
        return yield* this.pushUntil((ch) => isEmpty(ch) || ch === "#");
      }
      *parseBlockScalar() {
        let nl = this.pos - 1;
        let indent = 0;
        let ch;
        loop: for (let i2 = this.pos; ch = this.buffer[i2]; ++i2) {
          switch (ch) {
            case " ":
              indent += 1;
              break;
            case "\n":
              nl = i2;
              indent = 0;
              break;
            case "\r": {
              const next = this.buffer[i2 + 1];
              if (!next && !this.atEnd)
                return this.setNext("block-scalar");
              if (next === "\n")
                break;
            }
            // fallthrough
            default:
              break loop;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("block-scalar");
        if (indent >= this.indentNext) {
          if (this.blockScalarIndent === -1)
            this.indentNext = indent;
          else {
            this.indentNext = this.blockScalarIndent + (this.indentNext === 0 ? 1 : this.indentNext);
          }
          do {
            const cs = this.continueScalar(nl + 1);
            if (cs === -1)
              break;
            nl = this.buffer.indexOf("\n", cs);
          } while (nl !== -1);
          if (nl === -1) {
            if (!this.atEnd)
              return this.setNext("block-scalar");
            nl = this.buffer.length;
          }
        }
        let i = nl + 1;
        ch = this.buffer[i];
        while (ch === " ")
          ch = this.buffer[++i];
        if (ch === "	") {
          while (ch === "	" || ch === " " || ch === "\r" || ch === "\n")
            ch = this.buffer[++i];
          nl = i - 1;
        } else if (!this.blockScalarKeep) {
          do {
            let i2 = nl - 1;
            let ch2 = this.buffer[i2];
            if (ch2 === "\r")
              ch2 = this.buffer[--i2];
            const lastChar = i2;
            while (ch2 === " ")
              ch2 = this.buffer[--i2];
            if (ch2 === "\n" && i2 >= this.pos && i2 + 1 + indent > lastChar)
              nl = i2;
            else
              break;
          } while (true);
        }
        yield cst.SCALAR;
        yield* this.pushToIndex(nl + 1, true);
        return yield* this.parseLineStart();
      }
      *parsePlainScalar() {
        const inFlow = this.flowLevel > 0;
        let end = this.pos - 1;
        let i = this.pos - 1;
        let ch;
        while (ch = this.buffer[++i]) {
          if (ch === ":") {
            const next = this.buffer[i + 1];
            if (isEmpty(next) || inFlow && flowIndicatorChars.has(next))
              break;
            end = i;
          } else if (isEmpty(ch)) {
            let next = this.buffer[i + 1];
            if (ch === "\r") {
              if (next === "\n") {
                i += 1;
                ch = "\n";
                next = this.buffer[i + 1];
              } else
                end = i;
            }
            if (next === "#" || inFlow && flowIndicatorChars.has(next))
              break;
            if (ch === "\n") {
              const cs = this.continueScalar(i + 1);
              if (cs === -1)
                break;
              i = Math.max(i, cs - 2);
            }
          } else {
            if (inFlow && flowIndicatorChars.has(ch))
              break;
            end = i;
          }
        }
        if (!ch && !this.atEnd)
          return this.setNext("plain-scalar");
        yield cst.SCALAR;
        yield* this.pushToIndex(end + 1, true);
        return inFlow ? "flow" : "doc";
      }
      *pushCount(n2) {
        if (n2 > 0) {
          yield this.buffer.substr(this.pos, n2);
          this.pos += n2;
          return n2;
        }
        return 0;
      }
      *pushToIndex(i, allowEmpty) {
        const s = this.buffer.slice(this.pos, i);
        if (s) {
          yield s;
          this.pos += s.length;
          return s.length;
        } else if (allowEmpty)
          yield "";
        return 0;
      }
      *pushIndicators() {
        let n2 = 0;
        loop: while (true) {
          switch (this.charAt(0)) {
            case "!":
              n2 += yield* this.pushTag();
              n2 += yield* this.pushSpaces(true);
              continue loop;
            case "&":
              n2 += yield* this.pushUntil(isNotAnchorChar);
              n2 += yield* this.pushSpaces(true);
              continue loop;
            case "-":
            // this is an error
            case "?":
            // this is an error outside flow collections
            case ":": {
              const inFlow = this.flowLevel > 0;
              const ch1 = this.charAt(1);
              if (isEmpty(ch1) || inFlow && flowIndicatorChars.has(ch1)) {
                if (!inFlow)
                  this.indentNext = this.indentValue + 1;
                else if (this.flowKey)
                  this.flowKey = false;
                n2 += yield* this.pushCount(1);
                n2 += yield* this.pushSpaces(true);
                continue loop;
              }
            }
          }
          break loop;
        }
        return n2;
      }
      *pushTag() {
        if (this.charAt(1) === "<") {
          let i = this.pos + 2;
          let ch = this.buffer[i];
          while (!isEmpty(ch) && ch !== ">")
            ch = this.buffer[++i];
          return yield* this.pushToIndex(ch === ">" ? i + 1 : i, false);
        } else {
          let i = this.pos + 1;
          let ch = this.buffer[i];
          while (ch) {
            if (tagChars.has(ch))
              ch = this.buffer[++i];
            else if (ch === "%" && hexDigits.has(this.buffer[i + 1]) && hexDigits.has(this.buffer[i + 2])) {
              ch = this.buffer[i += 3];
            } else
              break;
          }
          return yield* this.pushToIndex(i, false);
        }
      }
      *pushNewline() {
        const ch = this.buffer[this.pos];
        if (ch === "\n")
          return yield* this.pushCount(1);
        else if (ch === "\r" && this.charAt(1) === "\n")
          return yield* this.pushCount(2);
        else
          return 0;
      }
      *pushSpaces(allowTabs) {
        let i = this.pos - 1;
        let ch;
        do {
          ch = this.buffer[++i];
        } while (ch === " " || allowTabs && ch === "	");
        const n2 = i - this.pos;
        if (n2 > 0) {
          yield this.buffer.substr(this.pos, n2);
          this.pos = i;
        }
        return n2;
      }
      *pushUntil(test) {
        let i = this.pos;
        let ch = this.buffer[i];
        while (!test(ch))
          ch = this.buffer[++i];
        return yield* this.pushToIndex(i, false);
      }
    };
    exports.Lexer = Lexer;
  }
});

// node_modules/yaml/dist/parse/line-counter.js
var require_line_counter = __commonJS({
  "node_modules/yaml/dist/parse/line-counter.js"(exports) {
    "use strict";
    var LineCounter = class {
      constructor() {
        this.lineStarts = [];
        this.addNewLine = (offset) => this.lineStarts.push(offset);
        this.linePos = (offset) => {
          let low = 0;
          let high = this.lineStarts.length;
          while (low < high) {
            const mid = low + high >> 1;
            if (this.lineStarts[mid] < offset)
              low = mid + 1;
            else
              high = mid;
          }
          if (this.lineStarts[low] === offset)
            return { line: low + 1, col: 1 };
          if (low === 0)
            return { line: 0, col: offset };
          const start2 = this.lineStarts[low - 1];
          return { line: low, col: offset - start2 + 1 };
        };
      }
    };
    exports.LineCounter = LineCounter;
  }
});

// node_modules/yaml/dist/parse/parser.js
var require_parser = __commonJS({
  "node_modules/yaml/dist/parse/parser.js"(exports) {
    "use strict";
    var node_process = __require("process");
    var cst = require_cst();
    var lexer = require_lexer();
    function includesToken(list2, type) {
      for (let i = 0; i < list2.length; ++i)
        if (list2[i].type === type)
          return true;
      return false;
    }
    function findNonEmptyIndex(list2) {
      for (let i = 0; i < list2.length; ++i) {
        switch (list2[i].type) {
          case "space":
          case "comment":
          case "newline":
            break;
          default:
            return i;
        }
      }
      return -1;
    }
    function isFlowToken(token) {
      switch (token?.type) {
        case "alias":
        case "scalar":
        case "single-quoted-scalar":
        case "double-quoted-scalar":
        case "flow-collection":
          return true;
        default:
          return false;
      }
    }
    function getPrevProps(parent) {
      switch (parent.type) {
        case "document":
          return parent.start;
        case "block-map": {
          const it = parent.items[parent.items.length - 1];
          return it.sep ?? it.start;
        }
        case "block-seq":
          return parent.items[parent.items.length - 1].start;
        /* istanbul ignore next should not happen */
        default:
          return [];
      }
    }
    function getFirstKeyStartProps(prev) {
      if (prev.length === 0)
        return [];
      let i = prev.length;
      loop: while (--i >= 0) {
        switch (prev[i].type) {
          case "doc-start":
          case "explicit-key-ind":
          case "map-value-ind":
          case "seq-item-ind":
          case "newline":
            break loop;
        }
      }
      while (prev[++i]?.type === "space") {
      }
      return prev.splice(i, prev.length);
    }
    function arrayPushArray(target, source) {
      if (source.length < 1e5)
        Array.prototype.push.apply(target, source);
      else
        for (let i = 0; i < source.length; ++i)
          target.push(source[i]);
    }
    function fixFlowSeqItems(fc) {
      if (fc.start.type === "flow-seq-start") {
        for (const it of fc.items) {
          if (it.sep && !it.value && !includesToken(it.start, "explicit-key-ind") && !includesToken(it.sep, "map-value-ind")) {
            if (it.key)
              it.value = it.key;
            delete it.key;
            if (isFlowToken(it.value)) {
              if (it.value.end)
                arrayPushArray(it.value.end, it.sep);
              else
                it.value.end = it.sep;
            } else
              arrayPushArray(it.start, it.sep);
            delete it.sep;
          }
        }
      }
    }
    var Parser = class {
      /**
       * @param onNewLine - If defined, called separately with the start position of
       *   each new line (in `parse()`, including the start of input).
       */
      constructor(onNewLine) {
        this.atNewLine = true;
        this.atScalar = false;
        this.indent = 0;
        this.offset = 0;
        this.onKeyLine = false;
        this.stack = [];
        this.source = "";
        this.type = "";
        this.lexer = new lexer.Lexer();
        this.onNewLine = onNewLine;
      }
      /**
       * Parse `source` as a YAML stream.
       * If `incomplete`, a part of the last line may be left as a buffer for the next call.
       *
       * Errors are not thrown, but yielded as `{ type: 'error', message }` tokens.
       *
       * @returns A generator of tokens representing each directive, document, and other structure.
       */
      *parse(source, incomplete = false) {
        if (this.onNewLine && this.offset === 0)
          this.onNewLine(0);
        for (const lexeme of this.lexer.lex(source, incomplete))
          yield* this.next(lexeme);
        if (!incomplete)
          yield* this.end();
      }
      /**
       * Advance the parser by the `source` of one lexical token.
       */
      *next(source) {
        this.source = source;
        if (node_process.env.LOG_TOKENS)
          console.log("|", cst.prettyToken(source));
        if (this.atScalar) {
          this.atScalar = false;
          yield* this.step();
          this.offset += source.length;
          return;
        }
        const type = cst.tokenType(source);
        if (!type) {
          const message = `Not a YAML token: ${source}`;
          yield* this.pop({ type: "error", offset: this.offset, message, source });
          this.offset += source.length;
        } else if (type === "scalar") {
          this.atNewLine = false;
          this.atScalar = true;
          this.type = "scalar";
        } else {
          this.type = type;
          yield* this.step();
          switch (type) {
            case "newline":
              this.atNewLine = true;
              this.indent = 0;
              if (this.onNewLine)
                this.onNewLine(this.offset + source.length);
              break;
            case "space":
              if (this.atNewLine && source[0] === " ")
                this.indent += source.length;
              break;
            case "explicit-key-ind":
            case "map-value-ind":
            case "seq-item-ind":
              if (this.atNewLine)
                this.indent += source.length;
              break;
            case "doc-mode":
            case "flow-error-end":
              return;
            default:
              this.atNewLine = false;
          }
          this.offset += source.length;
        }
      }
      /** Call at end of input to push out any remaining constructions */
      *end() {
        while (this.stack.length > 0)
          yield* this.pop();
      }
      get sourceToken() {
        const st = {
          type: this.type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
        return st;
      }
      *step() {
        const top = this.peek(1);
        if (this.type === "doc-end" && top?.type !== "doc-end") {
          while (this.stack.length > 0)
            yield* this.pop();
          this.stack.push({
            type: "doc-end",
            offset: this.offset,
            source: this.source
          });
          return;
        }
        if (!top)
          return yield* this.stream();
        switch (top.type) {
          case "document":
            return yield* this.document(top);
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return yield* this.scalar(top);
          case "block-scalar":
            return yield* this.blockScalar(top);
          case "block-map":
            return yield* this.blockMap(top);
          case "block-seq":
            return yield* this.blockSequence(top);
          case "flow-collection":
            return yield* this.flowCollection(top);
          case "doc-end":
            return yield* this.documentEnd(top);
        }
        yield* this.pop();
      }
      peek(n2) {
        return this.stack[this.stack.length - n2];
      }
      *pop(error) {
        const token = error ?? this.stack.pop();
        if (!token) {
          const message = "Tried to pop an empty stack";
          yield { type: "error", offset: this.offset, source: "", message };
        } else if (this.stack.length === 0) {
          yield token;
        } else {
          const top = this.peek(1);
          if (token.type === "block-scalar") {
            token.indent = "indent" in top ? top.indent : 0;
          } else if (token.type === "flow-collection" && top.type === "document") {
            token.indent = 0;
          }
          if (token.type === "flow-collection")
            fixFlowSeqItems(token);
          switch (top.type) {
            case "document":
              top.value = token;
              break;
            case "block-scalar":
              top.props.push(token);
              break;
            case "block-map": {
              const it = top.items[top.items.length - 1];
              if (it.value) {
                top.items.push({ start: [], key: token, sep: [] });
                this.onKeyLine = true;
                return;
              } else if (it.sep) {
                it.value = token;
              } else {
                Object.assign(it, { key: token, sep: [] });
                this.onKeyLine = !it.explicitKey;
                return;
              }
              break;
            }
            case "block-seq": {
              const it = top.items[top.items.length - 1];
              if (it.value)
                top.items.push({ start: [], value: token });
              else
                it.value = token;
              break;
            }
            case "flow-collection": {
              const it = top.items[top.items.length - 1];
              if (!it || it.value)
                top.items.push({ start: [], key: token, sep: [] });
              else if (it.sep)
                it.value = token;
              else
                Object.assign(it, { key: token, sep: [] });
              return;
            }
            /* istanbul ignore next should not happen */
            default:
              yield* this.pop();
              yield* this.pop(token);
          }
          if ((top.type === "document" || top.type === "block-map" || top.type === "block-seq") && (token.type === "block-map" || token.type === "block-seq")) {
            const last = token.items[token.items.length - 1];
            if (last && !last.sep && !last.value && last.start.length > 0 && findNonEmptyIndex(last.start) === -1 && (token.indent === 0 || last.start.every((st) => st.type !== "comment" || st.indent < token.indent))) {
              if (top.type === "document")
                top.end = last.start;
              else
                top.items.push({ start: last.start });
              token.items.splice(-1, 1);
            }
          }
        }
      }
      *stream() {
        switch (this.type) {
          case "directive-line":
            yield { type: "directive", offset: this.offset, source: this.source };
            return;
          case "byte-order-mark":
          case "space":
          case "comment":
          case "newline":
            yield this.sourceToken;
            return;
          case "doc-mode":
          case "doc-start": {
            const doc = {
              type: "document",
              offset: this.offset,
              start: []
            };
            if (this.type === "doc-start")
              doc.start.push(this.sourceToken);
            this.stack.push(doc);
            return;
          }
        }
        yield {
          type: "error",
          offset: this.offset,
          message: `Unexpected ${this.type} token in YAML stream`,
          source: this.source
        };
      }
      *document(doc) {
        if (doc.value)
          return yield* this.lineEnd(doc);
        switch (this.type) {
          case "doc-start": {
            if (findNonEmptyIndex(doc.start) !== -1) {
              yield* this.pop();
              yield* this.step();
            } else
              doc.start.push(this.sourceToken);
            return;
          }
          case "anchor":
          case "tag":
          case "space":
          case "comment":
          case "newline":
            doc.start.push(this.sourceToken);
            return;
        }
        const bv = this.startBlockValue(doc);
        if (bv)
          this.stack.push(bv);
        else {
          yield {
            type: "error",
            offset: this.offset,
            message: `Unexpected ${this.type} token in YAML document`,
            source: this.source
          };
        }
      }
      *scalar(scalar) {
        if (this.type === "map-value-ind") {
          const prev = getPrevProps(this.peek(2));
          const start2 = getFirstKeyStartProps(prev);
          let sep;
          if (scalar.end) {
            sep = scalar.end;
            sep.push(this.sourceToken);
            delete scalar.end;
          } else
            sep = [this.sourceToken];
          const map = {
            type: "block-map",
            offset: scalar.offset,
            indent: scalar.indent,
            items: [{ start: start2, key: scalar, sep }]
          };
          this.onKeyLine = true;
          this.stack[this.stack.length - 1] = map;
        } else
          yield* this.lineEnd(scalar);
      }
      *blockScalar(scalar) {
        switch (this.type) {
          case "space":
          case "comment":
          case "newline":
            scalar.props.push(this.sourceToken);
            return;
          case "scalar":
            scalar.source = this.source;
            this.atNewLine = true;
            this.indent = 0;
            if (this.onNewLine) {
              let nl = this.source.indexOf("\n") + 1;
              while (nl !== 0) {
                this.onNewLine(this.offset + nl);
                nl = this.source.indexOf("\n", nl) + 1;
              }
            }
            yield* this.pop();
            break;
          /* istanbul ignore next should not happen */
          default:
            yield* this.pop();
            yield* this.step();
        }
      }
      *blockMap(map) {
        const it = map.items[map.items.length - 1];
        switch (this.type) {
          case "newline":
            this.onKeyLine = false;
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              it.start.push(this.sourceToken);
            }
            return;
          case "space":
          case "comment":
            if (it.value) {
              map.items.push({ start: [this.sourceToken] });
            } else if (it.sep) {
              it.sep.push(this.sourceToken);
            } else {
              if (this.atIndentedComment(it.start, map.indent)) {
                const prev = map.items[map.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  map.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
        }
        if (this.indent >= map.indent) {
          const atMapIndent = !this.onKeyLine && this.indent === map.indent;
          const atNextItem = atMapIndent && (it.sep || it.explicitKey) && this.type !== "seq-item-ind";
          let start2 = [];
          if (atNextItem && it.sep && !it.value) {
            const nl = [];
            for (let i = 0; i < it.sep.length; ++i) {
              const st = it.sep[i];
              switch (st.type) {
                case "newline":
                  nl.push(i);
                  break;
                case "space":
                  break;
                case "comment":
                  if (st.indent > map.indent)
                    nl.length = 0;
                  break;
                default:
                  nl.length = 0;
              }
            }
            if (nl.length >= 2)
              start2 = it.sep.splice(nl[1]);
          }
          switch (this.type) {
            case "anchor":
            case "tag":
              if (atNextItem || it.value) {
                start2.push(this.sourceToken);
                map.items.push({ start: start2 });
                this.onKeyLine = true;
              } else if (it.sep) {
                it.sep.push(this.sourceToken);
              } else {
                it.start.push(this.sourceToken);
              }
              return;
            case "explicit-key-ind":
              if (!it.sep && !it.explicitKey) {
                it.start.push(this.sourceToken);
                it.explicitKey = true;
              } else if (atNextItem || it.value) {
                start2.push(this.sourceToken);
                map.items.push({ start: start2, explicitKey: true });
              } else {
                this.stack.push({
                  type: "block-map",
                  offset: this.offset,
                  indent: this.indent,
                  items: [{ start: [this.sourceToken], explicitKey: true }]
                });
              }
              this.onKeyLine = true;
              return;
            case "map-value-ind":
              if (it.explicitKey) {
                if (!it.sep) {
                  if (includesToken(it.start, "newline")) {
                    Object.assign(it, { key: null, sep: [this.sourceToken] });
                  } else {
                    const start3 = getFirstKeyStartProps(it.start);
                    this.stack.push({
                      type: "block-map",
                      offset: this.offset,
                      indent: this.indent,
                      items: [{ start: start3, key: null, sep: [this.sourceToken] }]
                    });
                  }
                } else if (it.value) {
                  map.items.push({ start: [], key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: start2, key: null, sep: [this.sourceToken] }]
                  });
                } else if (isFlowToken(it.key) && !includesToken(it.sep, "newline")) {
                  const start3 = getFirstKeyStartProps(it.start);
                  const key = it.key;
                  const sep = it.sep;
                  sep.push(this.sourceToken);
                  delete it.key;
                  delete it.sep;
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: start3, key, sep }]
                  });
                } else if (start2.length > 0) {
                  it.sep = it.sep.concat(start2, this.sourceToken);
                } else {
                  it.sep.push(this.sourceToken);
                }
              } else {
                if (!it.sep) {
                  Object.assign(it, { key: null, sep: [this.sourceToken] });
                } else if (it.value || atNextItem) {
                  map.items.push({ start: start2, key: null, sep: [this.sourceToken] });
                } else if (includesToken(it.sep, "map-value-ind")) {
                  this.stack.push({
                    type: "block-map",
                    offset: this.offset,
                    indent: this.indent,
                    items: [{ start: [], key: null, sep: [this.sourceToken] }]
                  });
                } else {
                  it.sep.push(this.sourceToken);
                }
              }
              this.onKeyLine = true;
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs8 = this.flowScalar(this.type);
              if (atNextItem || it.value) {
                map.items.push({ start: start2, key: fs8, sep: [] });
                this.onKeyLine = true;
              } else if (it.sep) {
                this.stack.push(fs8);
              } else {
                Object.assign(it, { key: fs8, sep: [] });
                this.onKeyLine = true;
              }
              return;
            }
            default: {
              const bv = this.startBlockValue(map);
              if (bv) {
                if (bv.type === "block-seq") {
                  if (!it.explicitKey && it.sep && !includesToken(it.sep, "newline")) {
                    yield* this.pop({
                      type: "error",
                      offset: this.offset,
                      message: "Unexpected block-seq-ind on same line with key",
                      source: this.source
                    });
                    return;
                  }
                } else if (atMapIndent) {
                  map.items.push({ start: start2 });
                }
                this.stack.push(bv);
                return;
              }
            }
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *blockSequence(seq) {
        const it = seq.items[seq.items.length - 1];
        switch (this.type) {
          case "newline":
            if (it.value) {
              const end = "end" in it.value ? it.value.end : void 0;
              const last = Array.isArray(end) ? end[end.length - 1] : void 0;
              if (last?.type === "comment")
                end?.push(this.sourceToken);
              else
                seq.items.push({ start: [this.sourceToken] });
            } else
              it.start.push(this.sourceToken);
            return;
          case "space":
          case "comment":
            if (it.value)
              seq.items.push({ start: [this.sourceToken] });
            else {
              if (this.atIndentedComment(it.start, seq.indent)) {
                const prev = seq.items[seq.items.length - 2];
                const end = prev?.value?.end;
                if (Array.isArray(end)) {
                  arrayPushArray(end, it.start);
                  end.push(this.sourceToken);
                  seq.items.pop();
                  return;
                }
              }
              it.start.push(this.sourceToken);
            }
            return;
          case "anchor":
          case "tag":
            if (it.value || this.indent <= seq.indent)
              break;
            it.start.push(this.sourceToken);
            return;
          case "seq-item-ind":
            if (this.indent !== seq.indent)
              break;
            if (it.value || includesToken(it.start, "seq-item-ind"))
              seq.items.push({ start: [this.sourceToken] });
            else
              it.start.push(this.sourceToken);
            return;
        }
        if (this.indent > seq.indent) {
          const bv = this.startBlockValue(seq);
          if (bv) {
            this.stack.push(bv);
            return;
          }
        }
        yield* this.pop();
        yield* this.step();
      }
      *flowCollection(fc) {
        const it = fc.items[fc.items.length - 1];
        if (this.type === "flow-error-end") {
          let top;
          do {
            yield* this.pop();
            top = this.peek(1);
          } while (top?.type === "flow-collection");
        } else if (fc.end.length === 0) {
          switch (this.type) {
            case "comma":
            case "explicit-key-ind":
              if (!it || it.sep)
                fc.items.push({ start: [this.sourceToken] });
              else
                it.start.push(this.sourceToken);
              return;
            case "map-value-ind":
              if (!it || it.value)
                fc.items.push({ start: [], key: null, sep: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                Object.assign(it, { key: null, sep: [this.sourceToken] });
              return;
            case "space":
            case "comment":
            case "newline":
            case "anchor":
            case "tag":
              if (!it || it.value)
                fc.items.push({ start: [this.sourceToken] });
              else if (it.sep)
                it.sep.push(this.sourceToken);
              else
                it.start.push(this.sourceToken);
              return;
            case "alias":
            case "scalar":
            case "single-quoted-scalar":
            case "double-quoted-scalar": {
              const fs8 = this.flowScalar(this.type);
              if (!it || it.value)
                fc.items.push({ start: [], key: fs8, sep: [] });
              else if (it.sep)
                this.stack.push(fs8);
              else
                Object.assign(it, { key: fs8, sep: [] });
              return;
            }
            case "flow-map-end":
            case "flow-seq-end":
              fc.end.push(this.sourceToken);
              return;
          }
          const bv = this.startBlockValue(fc);
          if (bv)
            this.stack.push(bv);
          else {
            yield* this.pop();
            yield* this.step();
          }
        } else {
          const parent = this.peek(2);
          if (parent.type === "block-map" && (this.type === "map-value-ind" && parent.indent === fc.indent || this.type === "newline" && !parent.items[parent.items.length - 1].sep)) {
            yield* this.pop();
            yield* this.step();
          } else if (this.type === "map-value-ind" && parent.type !== "flow-collection") {
            const prev = getPrevProps(parent);
            const start2 = getFirstKeyStartProps(prev);
            fixFlowSeqItems(fc);
            const sep = fc.end.splice(1, fc.end.length);
            sep.push(this.sourceToken);
            const map = {
              type: "block-map",
              offset: fc.offset,
              indent: fc.indent,
              items: [{ start: start2, key: fc, sep }]
            };
            this.onKeyLine = true;
            this.stack[this.stack.length - 1] = map;
          } else {
            yield* this.lineEnd(fc);
          }
        }
      }
      flowScalar(type) {
        if (this.onNewLine) {
          let nl = this.source.indexOf("\n") + 1;
          while (nl !== 0) {
            this.onNewLine(this.offset + nl);
            nl = this.source.indexOf("\n", nl) + 1;
          }
        }
        return {
          type,
          offset: this.offset,
          indent: this.indent,
          source: this.source
        };
      }
      startBlockValue(parent) {
        switch (this.type) {
          case "alias":
          case "scalar":
          case "single-quoted-scalar":
          case "double-quoted-scalar":
            return this.flowScalar(this.type);
          case "block-scalar-header":
            return {
              type: "block-scalar",
              offset: this.offset,
              indent: this.indent,
              props: [this.sourceToken],
              source: ""
            };
          case "flow-map-start":
          case "flow-seq-start":
            return {
              type: "flow-collection",
              offset: this.offset,
              indent: this.indent,
              start: this.sourceToken,
              items: [],
              end: []
            };
          case "seq-item-ind":
            return {
              type: "block-seq",
              offset: this.offset,
              indent: this.indent,
              items: [{ start: [this.sourceToken] }]
            };
          case "explicit-key-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start2 = getFirstKeyStartProps(prev);
            start2.push(this.sourceToken);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start: start2, explicitKey: true }]
            };
          }
          case "map-value-ind": {
            this.onKeyLine = true;
            const prev = getPrevProps(parent);
            const start2 = getFirstKeyStartProps(prev);
            return {
              type: "block-map",
              offset: this.offset,
              indent: this.indent,
              items: [{ start: start2, key: null, sep: [this.sourceToken] }]
            };
          }
        }
        return null;
      }
      atIndentedComment(start2, indent) {
        if (this.type !== "comment")
          return false;
        if (this.indent <= indent)
          return false;
        return start2.every((st) => st.type === "newline" || st.type === "space");
      }
      *documentEnd(docEnd) {
        if (this.type !== "doc-mode") {
          if (docEnd.end)
            docEnd.end.push(this.sourceToken);
          else
            docEnd.end = [this.sourceToken];
          if (this.type === "newline")
            yield* this.pop();
        }
      }
      *lineEnd(token) {
        switch (this.type) {
          case "comma":
          case "doc-start":
          case "doc-end":
          case "flow-seq-end":
          case "flow-map-end":
          case "map-value-ind":
            yield* this.pop();
            yield* this.step();
            break;
          case "newline":
            this.onKeyLine = false;
          // fallthrough
          case "space":
          case "comment":
          default:
            if (token.end)
              token.end.push(this.sourceToken);
            else
              token.end = [this.sourceToken];
            if (this.type === "newline")
              yield* this.pop();
        }
      }
    };
    exports.Parser = Parser;
  }
});

// node_modules/yaml/dist/public-api.js
var require_public_api = __commonJS({
  "node_modules/yaml/dist/public-api.js"(exports) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var errors = require_errors();
    var log = require_log();
    var identity = require_identity();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    function parseOptions(options) {
      const prettyErrors = options.prettyErrors !== false;
      const lineCounter$1 = options.lineCounter || prettyErrors && new lineCounter.LineCounter() || null;
      return { lineCounter: lineCounter$1, prettyErrors };
    }
    function parseAllDocuments(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      const docs = Array.from(composer$1.compose(parser$1.parse(source)));
      if (prettyErrors && lineCounter2)
        for (const doc of docs) {
          doc.errors.forEach(errors.prettifyError(source, lineCounter2));
          doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
        }
      if (docs.length > 0)
        return docs;
      return Object.assign([], { empty: true }, composer$1.streamInfo());
    }
    function parseDocument(source, options = {}) {
      const { lineCounter: lineCounter2, prettyErrors } = parseOptions(options);
      const parser$1 = new parser.Parser(lineCounter2?.addNewLine);
      const composer$1 = new composer.Composer(options);
      let doc = null;
      for (const _doc of composer$1.compose(parser$1.parse(source), true, source.length)) {
        if (!doc)
          doc = _doc;
        else if (doc.options.logLevel !== "silent") {
          doc.errors.push(new errors.YAMLParseError(_doc.range.slice(0, 2), "MULTIPLE_DOCS", "Source contains multiple documents; please use YAML.parseAllDocuments()"));
          break;
        }
      }
      if (prettyErrors && lineCounter2) {
        doc.errors.forEach(errors.prettifyError(source, lineCounter2));
        doc.warnings.forEach(errors.prettifyError(source, lineCounter2));
      }
      return doc;
    }
    function parse3(src, reviver, options) {
      let _reviver = void 0;
      if (typeof reviver === "function") {
        _reviver = reviver;
      } else if (options === void 0 && reviver && typeof reviver === "object") {
        options = reviver;
      }
      const doc = parseDocument(src, options);
      if (!doc)
        return null;
      doc.warnings.forEach((warning) => log.warn(doc.options.logLevel, warning));
      if (doc.errors.length > 0) {
        if (doc.options.logLevel !== "silent")
          throw doc.errors[0];
        else
          doc.errors = [];
      }
      return doc.toJS(Object.assign({ reviver: _reviver }, options));
    }
    function stringify2(value, replacer, options) {
      let _replacer = null;
      if (typeof replacer === "function" || Array.isArray(replacer)) {
        _replacer = replacer;
      } else if (options === void 0 && replacer) {
        options = replacer;
      }
      if (typeof options === "string")
        options = options.length;
      if (typeof options === "number") {
        const indent = Math.round(options);
        options = indent < 1 ? void 0 : indent > 8 ? { indent: 8 } : { indent };
      }
      if (value === void 0) {
        const { keepUndefined } = options ?? replacer ?? {};
        if (!keepUndefined)
          return void 0;
      }
      if (identity.isDocument(value) && !_replacer)
        return value.toString(options);
      return new Document.Document(value, _replacer, options).toString(options);
    }
    exports.parse = parse3;
    exports.parseAllDocuments = parseAllDocuments;
    exports.parseDocument = parseDocument;
    exports.stringify = stringify2;
  }
});

// node_modules/yaml/dist/index.js
var require_dist = __commonJS({
  "node_modules/yaml/dist/index.js"(exports) {
    "use strict";
    var composer = require_composer();
    var Document = require_Document();
    var Schema = require_Schema();
    var errors = require_errors();
    var Alias = require_Alias();
    var identity = require_identity();
    var Pair = require_Pair();
    var Scalar = require_Scalar();
    var YAMLMap = require_YAMLMap();
    var YAMLSeq = require_YAMLSeq();
    var cst = require_cst();
    var lexer = require_lexer();
    var lineCounter = require_line_counter();
    var parser = require_parser();
    var publicApi = require_public_api();
    var visit = require_visit();
    exports.Composer = composer.Composer;
    exports.Document = Document.Document;
    exports.Schema = Schema.Schema;
    exports.YAMLError = errors.YAMLError;
    exports.YAMLParseError = errors.YAMLParseError;
    exports.YAMLWarning = errors.YAMLWarning;
    exports.Alias = Alias.Alias;
    exports.isAlias = identity.isAlias;
    exports.isCollection = identity.isCollection;
    exports.isDocument = identity.isDocument;
    exports.isMap = identity.isMap;
    exports.isNode = identity.isNode;
    exports.isPair = identity.isPair;
    exports.isScalar = identity.isScalar;
    exports.isSeq = identity.isSeq;
    exports.Pair = Pair.Pair;
    exports.Scalar = Scalar.Scalar;
    exports.YAMLMap = YAMLMap.YAMLMap;
    exports.YAMLSeq = YAMLSeq.YAMLSeq;
    exports.CST = cst;
    exports.Lexer = lexer.Lexer;
    exports.LineCounter = lineCounter.LineCounter;
    exports.Parser = parser.Parser;
    exports.parse = publicApi.parse;
    exports.parseAllDocuments = publicApi.parseAllDocuments;
    exports.parseDocument = publicApi.parseDocument;
    exports.stringify = publicApi.stringify;
    exports.visit = visit.visit;
    exports.visitAsync = visit.visitAsync;
  }
});

// src/project.ts
import fs2 from "node:fs";
import path2 from "node:path";
function members(p, dir) {
  const w = p.json(inDir(dir, "package.json"))?.workspaces, pats = [
    ...Array.isArray(w) ? w : w?.packages ?? [],
    ...p.yaml(inDir(dir, "pnpm-workspace.yaml"))?.packages ?? []
  ].filter((x) => typeof x === "string");
  if (!pats.length) return () => false;
  const re = (s) => new RegExp(
    "^" + s.replace(/^\.?\//, "").replace(/\/$/, "").replace(/[.+^$()|[\]\\]/g, "\\$&").replace(/\{([^}]*)\}/g, (_m, x) => `(${x.replace(/,/g, "|")})`).replace(/\*\*/g, "\0").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*") + "$"
  ), yes = pats.filter((x) => !x.startsWith("!")).map(re), no = pats.filter((x) => x.startsWith("!")).map((x) => re(x.slice(1)));
  return (d) => {
    const x = dir ? d.startsWith(dir + "/") ? d.slice(dir.length + 1) : null : d;
    return !!x && yes.some((r) => r.test(x)) && !no.some((r) => r.test(x));
  };
}
var import_yaml, SKIP, Project, dirOf, inDir, isSide, isOps;
var init_project = __esm({
  "src/project.ts"() {
    "use strict";
    init_dist();
    import_yaml = __toESM(require_dist(), 1);
    init_sys();
    SKIP = /* @__PURE__ */ new Set([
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
      ".parcel-cache"
    ]);
    Project = class {
      constructor(root) {
        this.root = root;
        this.root = path2.resolve(root);
        this.git = exists(path2.join(this.root, ".git")) || !!which("git") && run("git", ["rev-parse", "--is-inside-work-tree"], { cwd: this.root }).ok;
        let names = null;
        if (this.git && which("git")) {
          const r = run("git", ["-c", "core.quotepath=off", "-c", "core.fsmonitor=false", "ls-files", "-z", "-co", "--exclude-standard"], {
            cwd: this.root,
            timeout: 2e4
          });
          if (r.ok) names = r.out.split("\0").filter(Boolean);
        }
        this.config = json(path2.join(this.root, ".wontrun.json")) ?? json(path2.join(this.root, "package.json"))?.wontrun ?? {};
        const out = (this.config.exclude ?? []).map((e) => e.replace(/\/$/, ""));
        this.files = (names ?? this.walk()).filter(
          (f2) => !f2.split("/").slice(0, -1).some((s) => SKIP.has(s)) && !out.some((e) => f2 === e || f2.startsWith(e + "/"))
        ).slice(0, 6e4);
      }
      root;
      files;
      config;
      git;
      texts = /* @__PURE__ */ new Map();
      walk() {
        const out = [], go = (d, depth) => {
          if (depth > 12 || out.length > 6e4) return;
          let l;
          try {
            l = fs2.readdirSync(path2.join(this.root, d), { withFileTypes: true });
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
      abs = (f2) => path2.join(this.root, f2);
      has = (f2) => exists(this.abs(f2));
      text(f2) {
        if (!this.texts.has(f2)) this.texts.set(f2, read(this.abs(f2)));
        return this.texts.get(f2);
      }
      json(f2) {
        const t = this.text(f2);
        if (t === null) return null;
        try {
          return JSON.parse(t);
        } catch {
          try {
            return JSON.parse(
              t.replace(/"(?:\\.|[^"\\])*"|\/\/[^\n]*|\/\*[\s\S]*?\*\//g, (m) => m[0] === '"' ? m : "").replace(/,(\s*[}\]])/g, "$1")
            );
          } catch {
            return null;
          }
        }
      }
      toml(f2) {
        const t = this.text(f2);
        if (t === null) return null;
        try {
          return parse(t);
        } catch {
          return null;
        }
      }
      yaml(f2) {
        const t = this.text(f2);
        if (t === null) return null;
        try {
          return (0, import_yaml.parse)(t, { merge: true, logLevel: "silent" });
        } catch {
          return null;
        }
      }
      /** Files with this name, nearest to the top first. */
      named(...names) {
        const s = new Set(names);
        return this.files.filter((f2) => s.has(f2.slice(f2.lastIndexOf("/") + 1))).sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b));
      }
      /** Lookup that goes up from a folder to the project root, like most tools do. */
      up(dir, ...names) {
        for (let d = dir; ; d = d.includes("/") ? d.slice(0, d.lastIndexOf("/")) : "") {
          for (const n2 of names) {
            const f2 = d ? `${d}/${n2}` : n2;
            if (this.has(f2)) return f2;
          }
          if (!d) return null;
        }
      }
      line(f2, needle) {
        const t = this.text(f2);
        if (!t) return 1;
        const i = typeof needle === "string" ? t.indexOf(needle) : t.search(needle);
        return i < 0 ? 1 : t.slice(0, i).split("\n").length;
      }
    };
    dirOf = (f2) => f2.includes("/") ? f2.slice(0, f2.lastIndexOf("/")) : "";
    inDir = (d, f2) => d ? `${d}/${f2}` : f2;
    isSide = (f2) => /(^|\/)(\.devcontainer|\.github|[\w-]*examples?(-[\w-]+)?|examples?|samples?|fixtures?|__fixtures__|templates?|demos?|tests?|__tests__|spec|e2e|docs?|benchmarks?|playground|testdata|third_party)(\/|$)/i.test(
      f2
    );
    isOps = (f2) => /(^|\/)(scripts?|tools?|deploy(ments?)?|production|prod|infra(structure)?|terraform|k8s|kubernetes|helm|charts|ci|release)(\/|$)|\.(prod|production|deploy|deployment|staging)\./i.test(
      f2
    );
  }
});

// src/checks.ts
import fs3 from "node:fs";
import os2 from "node:os";
import path3 from "node:path";
function checkGit(p) {
  const out = [];
  if (!p.git) return out;
  if (!which("git"))
    return [{ id: "git.missing", level: "problem", scope: "machine", title: "Git isn't installed", fix: { text: howTo("git") } }];
  const g = (...a) => run("git", ["-c", "core.fsmonitor=false", ...a], { cwd: p.root, timeout: 2e4 }), st = g("rev-parse", "--show-toplevel");
  if (!st.ok && /dubious ownership/.test(st.err))
    return [
      {
        id: "git.owner",
        level: "problem",
        scope: "machine",
        title: "Git refuses this folder, because another user owns it",
        detail: "Build tools that ask Git for the version will fail.",
        fix: { text: `git config --global --add safe.directory "${p.root.replace(/\\/g, "/")}"` }
      }
    ];
  if (p.has(".gitmodules")) {
    const empty = [...(p.text(".gitmodules") ?? "").matchAll(/^\s*path\s*=\s*(.+)$/gm)].map((m) => m[1].trim()).filter((d) => {
      try {
        return !fs3.readdirSync(p.abs(d)).length;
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
          safe: true
        }
      });
  }
  const attr = p.named(".gitattributes").map((f2) => p.text(f2)).join("\n");
  if (/filter=lfs/.test(attr)) {
    let pointer = null;
    const pats = [...attr.matchAll(/^(\S+)\s.*filter=lfs/gm)].map((m) => m[1].replace(/^\*/, "")), cand = p.files.filter((f2) => pats.some((x) => f2.endsWith(x.replace(/^.*\*/, "")))).slice(0, 200);
    for (const f2 of cand) {
      try {
        const s = fs3.statSync(p.abs(f2));
        if (s.size < 400 && /^version https:\/\/git-lfs/.test(fs3.readFileSync(p.abs(f2), "utf8"))) {
          pointer = f2;
          break;
        }
      } catch {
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
        fix: which("git-lfs") ? { text: "git lfs pull", command: ["git", "lfs", "pull"], cwd: p.root } : { text: `${howTo("git-lfs")}, then: git lfs install && git lfs pull` }
      });
  }
  const eol = g("ls-files", "--eol").out.split("\n"), crlf = [], inrepo = [];
  for (const l of eol) {
    const m = /^i\/(\S+)\s+w\/(\S+)\s+attr\/(.*?)\s*\t(.+)$/.exec(l);
    if (!m) continue;
    const [, i, w, , f2] = m;
    if (/\.(bat|cmd|ps1)$/i.test(f2) || !/\.(sh|bash|zsh)$|(^|\/)(gradlew|mvnw|entrypoint|docker-entrypoint)[^/]*$|(^|\/)\.husky\/[^/.]+$/.test(f2))
      continue;
    if (/crlf|mixed/.test(i)) inrepo.push(f2);
    else if (/crlf|mixed/.test(w)) crlf.push(f2);
  }
  if (inrepo.length)
    out.push({
      id: "git.crlfrepo",
      level: "problem",
      scope: "repo",
      title: `${inrepo.length} shell ${inrepo.length === 1 ? "script has" : "scripts have"} Windows line endings`,
      detail: `${inrepo.slice(0, 3).join(", ")}. They fail on Linux, macOS and in Docker with "bad interpreter" or "not found".`,
      where: inrepo[0],
      fix: { text: 'Add "*.sh text eol=lf" to .gitattributes, then run: git add --renormalize .' }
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
        text: 'Add "*.sh text eol=lf" to .gitattributes, then run: git rm --cached -r . && git reset --hard  (commit your work first)'
      }
    });
  const lower = /* @__PURE__ */ new Map(), clash = [];
  for (const f2 of p.files) {
    const k = f2.toLowerCase(), o = lower.get(k);
    if (o && o !== f2) clash.push(`${o} and ${path3.basename(f2)}`);
    lower.set(k, f2);
  }
  if (clash.length)
    out.push({
      id: "git.case",
      level: "warning",
      scope: "repo",
      title: "Two files have names that differ only in capital letters",
      detail: `${clash[0]}. On Windows and macOS one of them overwrites the other.`,
      fix: { text: "Rename one of them." }
    });
  const bad = p.files.find((f2) => /(^|\/)(con|prn|aux|nul|com\d|lpt\d)(\.|\/|$)|[<>:"|?*]|[ .]$/i.test(f2));
  if (bad)
    out.push({
      id: "git.winname",
      level: "warning",
      scope: "repo",
      title: `${bad} can't exist on Windows`,
      detail: "Cloning there fails, because the name isn't allowed.",
      where: bad,
      fix: { text: "Rename it." }
    });
  const conflict = p.files.filter((f2) => /\.(m?[jt]sx?|py|go|rs|rb|php|java|json|ya?ml|toml|css|html|cs|kt)$/.test(f2)).find((f2) => {
    const t = p.text(f2);
    return !!t && t.length < 2e6 && /^<{7} \S/m.test(t) && /^>{7} \S/m.test(t) && /^={7}$/m.test(t);
  });
  if (conflict && !isSide(conflict))
    out.push({
      id: "git.conflict",
      level: "problem",
      scope: "repo",
      title: `${conflict} still has merge conflict markers`,
      where: `${conflict}:${p.line(conflict, /^<{7} /m)}`,
      fix: { text: "Open the file, choose the right version and delete the <<<<<<<, ======= and >>>>>>> lines." }
    });
  const lock = p.abs(".git/index.lock");
  try {
    if (Date.now() - fs3.statSync(lock).mtimeMs > 6e5)
      out.push({
        id: "git.lock",
        level: "warning",
        scope: "machine",
        title: "An old Git lock file blocks new commits",
        detail: "Git probably crashed. The file is more than ten minutes old.",
        fix: { text: WIN ? "del .git\\index.lock" : "rm .git/index.lock" }
      });
  } catch {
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
        fix: { text: "npx husky" }
      });
  }
  return out;
}
function programs(cmd) {
  return cmd.replace(/\$\([^)]*\)|`[^`]*`/g, (m) => ` ; ${m.replace(/^\$\(|^`|[)`]$/g, "")} ; `).replace(/"(?:\\.|[^"\\])*"|'[^']*'/g, "Q").split(/&&|\|\||[;|&\n]/).map((c2) => {
    const w = c2.trim().replace(/^[({@!-]+\s*/, "").split(/\s+/);
    let i = 0;
    while (/^\w+=/.test(w[i] ?? "") || /^(sudo|env|exec|time|nohup|then|do|else|if|while|cross-env|dotenv|--)$/.test(w[i] ?? "")) i++;
    return w[i] ?? "";
  }).filter((x) => /^[\w.+-]+$/.test(x));
}
function usedTools(p) {
  const m = /* @__PURE__ */ new Map(), add = (cmd, src) => {
    for (const t of programs(cmd)) if (TOOLS.includes(t) && !m.has(t)) m.set(t, src);
  };
  for (const f2 of p.named("package.json")) {
    if (isSide(f2)) continue;
    const pkg = p.json(f2), dev = { ...pkg?.dependencies, ...pkg?.devDependencies };
    for (const [n2, c2] of Object.entries(pkg?.scripts ?? {}))
      if (typeof c2 === "string" && !/^(release|deploy|publish|ci|prepublish)/.test(n2)) {
        for (const t of programs(c2)) if (TOOLS.includes(t) && !m.has(t) && !dev[t]) m.set(t, `${f2} ("${n2}")`);
      }
  }
  for (const f2 of p.named("Makefile", "makefile", "GNUmakefile")) {
    if (isSide(f2)) continue;
    m.set("make", m.get("make") ?? f2);
    let target = "";
    for (const l of (p.text(f2) ?? "").split("\n")) {
      const t = /^([\w.-]+)\s*:(?!=)/.exec(l);
      if (t) target = t[1];
      if (l.startsWith("	") && !/^(release|deploy|publish|ci|push)/.test(target)) add(l, `${f2} (${target})`);
    }
  }
  if (p.has("justfile") || p.has("Justfile")) m.set("just", "justfile");
  if (p.has("Taskfile.yml") || p.has("Taskfile.yaml")) m.set("task", "Taskfile.yml");
  for (const f2 of p.named("Procfile", "Procfile.dev")) for (const l of (p.text(f2) ?? "").split("\n")) add(l.replace(/^\w+:\s*/, ""), f2);
  return m;
}
function checkTools(p, skip) {
  const out = [], name = { uv: "uv", convert: "ImageMagick", magick: "ImageMagick" };
  for (const [t, src] of usedTools(p)) {
    if (skip.has(t) || which(t) || t === "python3" && which("python") || t === "convert" && which("magick") || t === "docker-compose" && run("docker", ["compose", "version"]).ok)
      continue;
    const how = howTo(t);
    out.push({
      id: `tool.${t}`,
      level: /docker/.test(t) ? "info" : "warning",
      scope: "machine",
      title: `${name[t] ?? t} isn't installed`,
      detail: "A script in the project calls it.",
      where: src,
      ...how ? { fix: { text: how } } : {}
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
        fix: { text: typeof v === "object" && v.install || howTo(t) || `Install ${t}` }
      });
  for (const f2 of p.config.files ?? [])
    if (!p.has(f2))
      out.push({
        id: `file.${f2}`,
        level: "problem",
        scope: "machine",
        title: `${f2} is missing`,
        detail: "The project says it needs this file.",
        where: ".wontrun.json"
      });
  for (const f2 of p.named("package.json")) {
    if (isSide(f2)) continue;
    const sc = p.json(f2)?.scripts ?? {}, bad = [], why = /* @__PURE__ */ new Set();
    for (const [n2, c2] of Object.entries(sc)) {
      if (typeof c2 !== "string") continue;
      if (/(^|&&\s*|;\s*)[A-Z_][A-Z0-9_]*=\S*\s+\S/.test(c2) && !/cross-env|bash -c|sh -c/.test(c2)) {
        bad.push(n2);
        why.add("NAME=value before a command");
      } else if (programs(c2).some((x) => /^(rm|cp|mv|export|source|touch|chmod|cat|grep|sed)$/.test(x))) {
        bad.push(n2);
        why.add("rm, cp or similar");
      } else if (/(^|\s)'[^']*'/.test(c2) && !/bash -c|sh -c/.test(c2)) {
        bad.push(n2);
        why.add("single quotes");
      }
    }
    if (bad.length)
      out.push({
        id: `script.windows${dirOf(f2) ? ":" + dirOf(f2) : ""}`,
        level: WIN ? "warning" : "info",
        scope: "repo",
        title: `${bad.length} npm ${bad.length === 1 ? "script doesn't" : "scripts don't"} work in the normal Windows terminal`,
        detail: `${bad.slice(0, 5).join(", ")}, because of ${[...why].join(" and ")}.`,
        where: f2,
        fix: {
          text: WIN ? 'Run once: npm config set script-shell "C:\\\\Program Files\\\\Git\\\\bin\\\\bash.exe"' : "Use cross-env for variables, and rimraf or shx for file commands."
        }
      });
  }
  return out;
}
function checkMachine(p) {
  const out = [], js = p.named("package.json").length > 0;
  try {
    const s = fs3.statfsSync(p.root), free = s.bavail * s.bsize / 1e9;
    if (free < 2)
      out.push({
        id: "machine.disk",
        level: free < 0.5 ? "problem" : "warning",
        scope: "machine",
        title: `Only ${free.toFixed(1)} GB of disk space is left`,
        detail: "Installs, builds and Docker fail in confusing ways when the disk is full.",
        fix: { text: "Free some space. Docker and package caches are often the largest: docker system prune, npm cache clean --force" }
      });
  } catch {
  }
  if (LINUX && js) {
    const w = Number(read("/proc/sys/fs/inotify/max_user_watches")?.trim());
    if (w && w < 6e4 && p.files.length > 1500)
      out.push({
        id: "machine.watches",
        level: "warning",
        scope: "machine",
        title: "Linux may run out of file watchers",
        detail: `The limit is ${w}. Dev servers then stop with "ENOSPC: System limit for number of file watchers reached".`,
        fix: { text: "echo fs.inotify.max_user_watches=524288 | sudo tee -a /etc/sysctl.conf && sudo sysctl -p" }
      });
  }
  if (WSL && /^\/mnt\/[a-z]\//.test(p.root))
    out.push({
      id: "machine.wslmount",
      level: "warning",
      scope: "machine",
      title: "The project is on the Windows drive, but you are working in WSL",
      detail: "Everything is much slower there, and dev servers don't notice changed files.",
      fix: { text: `Clone it inside Linux, for example: cd ~ && git clone \u2026` }
    });
  if (/onedrive|dropbox|google ?drive|icloud|com~apple~clouddocs/i.test(p.root))
    out.push({
      id: "machine.sync",
      level: "warning",
      scope: "machine",
      title: "The project is in a folder that is synced to the cloud",
      detail: "Sync programs lock files while packages are being installed. That causes EPERM and EBUSY errors.",
      fix: { text: `Move it to a normal folder, for example ${WIN ? "C:\\code" : "~/code"}` }
    });
  const odd = /[#%?!&]|[^\x20-\x7e]/.exec(p.root)?.[0];
  if (odd && js)
    out.push({
      id: "machine.path",
      level: "warning",
      scope: "machine",
      title: `The folder's path contains "${odd}"`,
      detail: "Some build tools can't handle that and report files as missing.",
      fix: { text: "Use a path with plain letters, numbers and dashes." }
    });
  if (WIN && js && p.root.length > 90) {
    const r = run("reg", ["query", "HKLM\\SYSTEM\\CurrentControlSet\\Control\\FileSystem", "/v", "LongPathsEnabled"]);
    if (!/0x1/.test(r.out))
      out.push({
        id: "machine.longpath",
        level: "warning",
        scope: "machine",
        title: "The path is long, and Windows is limited to 260 characters",
        fix: { text: "Move the project to a shorter path such as C:\\code, or turn on long paths in Windows." }
      });
  }
  if (MAC && process.arch === "x64" && run("sysctl", ["-n", "sysctl.proc_translated"]).out === "1")
    out.push({
      id: "machine.rosetta",
      level: "warning",
      scope: "machine",
      title: "Node.js runs in Intel mode on an Apple Silicon Mac",
      detail: "It is slower, and native packages are installed for the wrong processor.",
      fix: { text: "Install the arm64 version of Node.js, and turn off Rosetta for your terminal." }
    });
  if (!WIN && process.getuid && process.getuid() !== 0) {
    for (const d of ["node_modules", ".venv", "vendor", "target", ".next"]) {
      try {
        if (fs3.statSync(p.abs(d)).uid === 0) {
          out.push({
            id: `machine.root:${d}`,
            level: "problem",
            scope: "machine",
            title: `${d} belongs to the administrator (root)`,
            detail: "You can't change it, so installs stop with EACCES. This happens after using sudo or Docker.",
            where: d,
            fix: { text: `sudo chown -R $(id -u):$(id -g) ${d}` }
          });
        }
      } catch {
      }
    }
    try {
      if (js && fs3.statSync(path3.join(os2.homedir(), ".npm")).uid === 0)
        out.push({
          id: "machine.npmcache",
          level: "warning",
          scope: "machine",
          title: "npm's cache belongs to the administrator (root)",
          fix: { text: `sudo chown -R $(id -u):$(id -g) ~/.npm` }
        });
    } catch {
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
        detail: proxy
      });
    if (process.env.NODE_ENV === "production" && p.has("package.json"))
      out.push({
        id: "machine.nodeenv",
        level: "warning",
        scope: "machine",
        title: "NODE_ENV is set to production in this terminal",
        detail: "npm then leaves out development packages, so tools such as vite or tsc are missing.",
        fix: { text: WIN ? "set NODE_ENV=" : "unset NODE_ENV" }
      });
  }
  return out;
}
var TOOLS;
var init_checks = __esm({
  "src/checks.ts"() {
    "use strict";
    init_install();
    init_project();
    init_sys();
    TOOLS = [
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
      "composer"
    ];
  }
});

// node_modules/semver/internal/constants.js
var require_constants = __commonJS({
  "node_modules/semver/internal/constants.js"(exports, module) {
    "use strict";
    var SEMVER_SPEC_VERSION = "2.0.0";
    var MAX_LENGTH = 256;
    var MAX_SAFE_INTEGER = Number.MAX_SAFE_INTEGER || /* istanbul ignore next */
    9007199254740991;
    var MAX_SAFE_COMPONENT_LENGTH = 16;
    var MAX_SAFE_BUILD_LENGTH = MAX_LENGTH - 6;
    var WHITESPACE_CHARACTERS = [
      "	",
      "\n",
      "\v",
      "\f",
      "\r",
      " ",
      "\xA0",
      "\u1680",
      "\u2000",
      "\u2001",
      "\u2002",
      "\u2003",
      "\u2004",
      "\u2005",
      "\u2006",
      "\u2007",
      "\u2008",
      "\u2009",
      "\u200A",
      "\u2028",
      "\u2029",
      "\u202F",
      "\u205F",
      "\u3000",
      "\uFEFF"
    ];
    var RELEASE_TYPES = [
      "major",
      "premajor",
      "minor",
      "preminor",
      "patch",
      "prepatch",
      "prerelease"
    ];
    module.exports = {
      MAX_LENGTH,
      MAX_SAFE_COMPONENT_LENGTH,
      MAX_SAFE_BUILD_LENGTH,
      MAX_SAFE_INTEGER,
      WHITESPACE_CHARACTERS,
      RELEASE_TYPES,
      SEMVER_SPEC_VERSION,
      FLAG_INCLUDE_PRERELEASE: 1,
      FLAG_LOOSE: 2
    };
  }
});

// node_modules/semver/internal/debug.js
var require_debug = __commonJS({
  "node_modules/semver/internal/debug.js"(exports, module) {
    "use strict";
    var debug = typeof process === "object" && process.env && process.env.NODE_DEBUG && /\bsemver\b/i.test(process.env.NODE_DEBUG) ? (...args) => console.error("SEMVER", ...args) : () => {
    };
    module.exports = debug;
  }
});

// node_modules/semver/internal/re.js
var require_re = __commonJS({
  "node_modules/semver/internal/re.js"(exports, module) {
    "use strict";
    var {
      MAX_SAFE_COMPONENT_LENGTH,
      MAX_SAFE_BUILD_LENGTH,
      MAX_LENGTH
    } = require_constants();
    var debug = require_debug();
    exports = module.exports = {};
    var re = exports.re = [];
    var safeRe = exports.safeRe = [];
    var src = exports.src = [];
    var safeSrc = exports.safeSrc = [];
    var t = exports.t = {};
    var R = 0;
    var LETTERDASHNUMBER = "[a-zA-Z0-9-]";
    var safeRegexReplacements = [
      ["\\s", 1],
      ["\\d", MAX_LENGTH],
      [LETTERDASHNUMBER, MAX_SAFE_BUILD_LENGTH]
    ];
    var makeSafeRegex = (value) => {
      for (const [token, max] of safeRegexReplacements) {
        value = value.split(`${token}*`).join(`${token}{0,${max}}`).split(`${token}+`).join(`${token}{1,${max}}`);
      }
      return value;
    };
    var createToken = (name, value, isGlobal) => {
      const safe = makeSafeRegex(value);
      const index = R++;
      debug(name, index, value);
      t[name] = index;
      src[index] = value;
      safeSrc[index] = safe;
      re[index] = new RegExp(value, isGlobal ? "g" : void 0);
      safeRe[index] = new RegExp(safe, isGlobal ? "g" : void 0);
    };
    createToken("NUMERICIDENTIFIER", "0|[1-9]\\d*");
    createToken("NUMERICIDENTIFIERLOOSE", "\\d+");
    createToken("NONNUMERICIDENTIFIER", `\\d*[a-zA-Z-]${LETTERDASHNUMBER}*`);
    createToken("MAINVERSION", `(${src[t.NUMERICIDENTIFIER]})\\.(${src[t.NUMERICIDENTIFIER]})\\.(${src[t.NUMERICIDENTIFIER]})`);
    createToken("MAINVERSIONLOOSE", `(${src[t.NUMERICIDENTIFIERLOOSE]})\\.(${src[t.NUMERICIDENTIFIERLOOSE]})\\.(${src[t.NUMERICIDENTIFIERLOOSE]})`);
    createToken("PRERELEASEIDENTIFIER", `(?:${src[t.NONNUMERICIDENTIFIER]}|${src[t.NUMERICIDENTIFIER]})`);
    createToken("PRERELEASEIDENTIFIERLOOSE", `(?:${src[t.NONNUMERICIDENTIFIER]}|${src[t.NUMERICIDENTIFIERLOOSE]})`);
    createToken("PRERELEASE", `(?:-(${src[t.PRERELEASEIDENTIFIER]}(?:\\.${src[t.PRERELEASEIDENTIFIER]})*))`);
    createToken("PRERELEASELOOSE", `(?:-?(${src[t.PRERELEASEIDENTIFIERLOOSE]}(?:\\.${src[t.PRERELEASEIDENTIFIERLOOSE]})*))`);
    createToken("BUILDIDENTIFIER", `${LETTERDASHNUMBER}+`);
    createToken("BUILD", `(?:\\+(${src[t.BUILDIDENTIFIER]}(?:\\.${src[t.BUILDIDENTIFIER]})*))`);
    createToken("FULLPLAIN", `v?${src[t.MAINVERSION]}${src[t.PRERELEASE]}?${src[t.BUILD]}?`);
    createToken("FULL", `^${src[t.FULLPLAIN]}$`);
    createToken("LOOSEPLAIN", `[v=\\s]*${src[t.MAINVERSIONLOOSE]}${src[t.PRERELEASELOOSE]}?${src[t.BUILD]}?`);
    createToken("LOOSE", `^${src[t.LOOSEPLAIN]}$`);
    createToken("GTLT", "((?:<|>)?=?)");
    createToken("XRANGEIDENTIFIERLOOSE", `${src[t.NUMERICIDENTIFIERLOOSE]}|x|X|\\*`);
    createToken("XRANGEIDENTIFIER", `${src[t.NUMERICIDENTIFIER]}|x|X|\\*`);
    createToken("XRANGEPLAIN", `[v=\\s]*(${src[t.XRANGEIDENTIFIER]})(?:\\.(${src[t.XRANGEIDENTIFIER]})(?:\\.(${src[t.XRANGEIDENTIFIER]})(?:${src[t.PRERELEASE]})?${src[t.BUILD]}?)?)?`);
    createToken("XRANGEPLAINLOOSE", `[v=\\s]*(${src[t.XRANGEIDENTIFIERLOOSE]})(?:\\.(${src[t.XRANGEIDENTIFIERLOOSE]})(?:\\.(${src[t.XRANGEIDENTIFIERLOOSE]})(?:${src[t.PRERELEASELOOSE]})?${src[t.BUILD]}?)?)?`);
    createToken("XRANGE", `^${src[t.GTLT]}\\s*${src[t.XRANGEPLAIN]}$`);
    createToken("XRANGELOOSE", `^${src[t.GTLT]}\\s*${src[t.XRANGEPLAINLOOSE]}$`);
    createToken("COERCEPLAIN", `${"(^|[^\\d])(\\d{1,"}${MAX_SAFE_COMPONENT_LENGTH}})(?:\\.(\\d{1,${MAX_SAFE_COMPONENT_LENGTH}}))?(?:\\.(\\d{1,${MAX_SAFE_COMPONENT_LENGTH}}))?`);
    createToken("COERCE", `${src[t.COERCEPLAIN]}(?:$|[^\\d])`);
    createToken("COERCEFULL", src[t.COERCEPLAIN] + `(?:${src[t.PRERELEASE]})?(?:${src[t.BUILD]})?(?:$|[^\\d])`);
    createToken("COERCERTL", src[t.COERCE], true);
    createToken("COERCERTLFULL", src[t.COERCEFULL], true);
    createToken("LONETILDE", "(?:~>?)");
    createToken("TILDETRIM", `(\\s*)${src[t.LONETILDE]}\\s+`, true);
    exports.tildeTrimReplace = "$1~";
    createToken("TILDE", `^${src[t.LONETILDE]}${src[t.XRANGEPLAIN]}$`);
    createToken("TILDELOOSE", `^${src[t.LONETILDE]}${src[t.XRANGEPLAINLOOSE]}$`);
    createToken("LONECARET", "(?:\\^)");
    createToken("CARETTRIM", `(\\s*)${src[t.LONECARET]}\\s+`, true);
    exports.caretTrimReplace = "$1^";
    createToken("CARET", `^${src[t.LONECARET]}${src[t.XRANGEPLAIN]}$`);
    createToken("CARETLOOSE", `^${src[t.LONECARET]}${src[t.XRANGEPLAINLOOSE]}$`);
    createToken("COMPARATORLOOSE", `^${src[t.GTLT]}\\s*(${src[t.LOOSEPLAIN]})$|^$`);
    createToken("COMPARATOR", `^${src[t.GTLT]}\\s*(${src[t.FULLPLAIN]})$|^$`);
    createToken("COMPARATORTRIM", `(\\s*)${src[t.GTLT]}\\s*(${src[t.LOOSEPLAIN]}|${src[t.XRANGEPLAIN]})`, true);
    exports.comparatorTrimReplace = "$1$2$3";
    createToken("HYPHENRANGE", `^\\s*(${src[t.XRANGEPLAIN]})\\s+-\\s+(${src[t.XRANGEPLAIN]})\\s*$`);
    createToken("HYPHENRANGELOOSE", `^\\s*(${src[t.XRANGEPLAINLOOSE]})\\s+-\\s+(${src[t.XRANGEPLAINLOOSE]})\\s*$`);
    createToken("STAR", "(<|>)?=?\\s*\\*");
    createToken("GTE0", "^\\s*>=\\s*0\\.0\\.0\\s*$");
    createToken("GTE0PRE", "^\\s*>=\\s*0\\.0\\.0-0\\s*$");
  }
});

// node_modules/semver/internal/parse-options.js
var require_parse_options = __commonJS({
  "node_modules/semver/internal/parse-options.js"(exports, module) {
    "use strict";
    var looseOption = Object.freeze({ loose: true });
    var emptyOpts = Object.freeze({});
    var parseOptions = (options) => {
      if (!options) {
        return emptyOpts;
      }
      if (typeof options !== "object") {
        return looseOption;
      }
      return options;
    };
    module.exports = parseOptions;
  }
});

// node_modules/semver/internal/identifiers.js
var require_identifiers = __commonJS({
  "node_modules/semver/internal/identifiers.js"(exports, module) {
    "use strict";
    var numeric = /^[0-9]+$/;
    var compareIdentifiers = (a, b) => {
      if (typeof a === "number" && typeof b === "number") {
        return a === b ? 0 : a < b ? -1 : 1;
      }
      const anum = numeric.test(a);
      const bnum = numeric.test(b);
      if (anum && bnum) {
        a = +a;
        b = +b;
      }
      return a === b ? 0 : anum && !bnum ? -1 : bnum && !anum ? 1 : a < b ? -1 : 1;
    };
    var rcompareIdentifiers = (a, b) => compareIdentifiers(b, a);
    module.exports = {
      compareIdentifiers,
      rcompareIdentifiers
    };
  }
});

// node_modules/semver/classes/semver.js
var require_semver = __commonJS({
  "node_modules/semver/classes/semver.js"(exports, module) {
    "use strict";
    var debug = require_debug();
    var { MAX_LENGTH, MAX_SAFE_INTEGER } = require_constants();
    var { safeRe: re, t } = require_re();
    var parseOptions = require_parse_options();
    var { compareIdentifiers } = require_identifiers();
    var isPrereleaseIdentifier = (prerelease, identifier) => {
      const identifiers = identifier.split(".");
      if (identifiers.length > prerelease.length) {
        return false;
      }
      for (let i = 0; i < identifiers.length; i++) {
        if (compareIdentifiers(prerelease[i], identifiers[i]) !== 0) {
          return false;
        }
      }
      return true;
    };
    var SemVer = class _SemVer {
      constructor(version2, options) {
        options = parseOptions(options);
        if (version2 instanceof _SemVer) {
          if (version2.loose === !!options.loose && version2.includePrerelease === !!options.includePrerelease) {
            return version2;
          } else {
            version2 = version2.version;
          }
        } else if (typeof version2 !== "string") {
          throw new TypeError(`Invalid version. Must be a string. Got type "${typeof version2}".`);
        }
        if (version2.length > MAX_LENGTH) {
          throw new TypeError(
            `version is longer than ${MAX_LENGTH} characters`
          );
        }
        debug("SemVer", version2, options);
        this.options = options;
        this.loose = !!options.loose;
        this.includePrerelease = !!options.includePrerelease;
        const m = version2.trim().match(options.loose ? re[t.LOOSE] : re[t.FULL]);
        if (!m) {
          throw new TypeError(`Invalid Version: ${version2}`);
        }
        this.raw = version2;
        this.major = +m[1];
        this.minor = +m[2];
        this.patch = +m[3];
        if (this.major > MAX_SAFE_INTEGER || this.major < 0) {
          throw new TypeError("Invalid major version");
        }
        if (this.minor > MAX_SAFE_INTEGER || this.minor < 0) {
          throw new TypeError("Invalid minor version");
        }
        if (this.patch > MAX_SAFE_INTEGER || this.patch < 0) {
          throw new TypeError("Invalid patch version");
        }
        if (!m[4]) {
          this.prerelease = [];
        } else {
          this.prerelease = m[4].split(".").map((id) => {
            if (/^[0-9]+$/.test(id)) {
              const num = +id;
              if (num >= 0 && num < MAX_SAFE_INTEGER) {
                return num;
              }
            }
            return id;
          });
        }
        this.build = m[5] ? m[5].split(".") : [];
        this.format();
      }
      format() {
        this.version = `${this.major}.${this.minor}.${this.patch}`;
        if (this.prerelease.length) {
          this.version += `-${this.prerelease.join(".")}`;
        }
        return this.version;
      }
      toString() {
        return this.version;
      }
      compare(other) {
        debug("SemVer.compare", this.version, this.options, other);
        if (!(other instanceof _SemVer)) {
          if (typeof other === "string" && other === this.version) {
            return 0;
          }
          other = new _SemVer(other, this.options);
        }
        if (other.version === this.version) {
          return 0;
        }
        return this.compareMain(other) || this.comparePre(other);
      }
      compareMain(other) {
        if (!(other instanceof _SemVer)) {
          other = new _SemVer(other, this.options);
        }
        if (this.major < other.major) {
          return -1;
        }
        if (this.major > other.major) {
          return 1;
        }
        if (this.minor < other.minor) {
          return -1;
        }
        if (this.minor > other.minor) {
          return 1;
        }
        if (this.patch < other.patch) {
          return -1;
        }
        if (this.patch > other.patch) {
          return 1;
        }
        return 0;
      }
      comparePre(other) {
        if (!(other instanceof _SemVer)) {
          other = new _SemVer(other, this.options);
        }
        if (this.prerelease.length && !other.prerelease.length) {
          return -1;
        } else if (!this.prerelease.length && other.prerelease.length) {
          return 1;
        } else if (!this.prerelease.length && !other.prerelease.length) {
          return 0;
        }
        let i = 0;
        do {
          const a = this.prerelease[i];
          const b = other.prerelease[i];
          debug("prerelease compare", i, a, b);
          if (a === void 0 && b === void 0) {
            return 0;
          } else if (b === void 0) {
            return 1;
          } else if (a === void 0) {
            return -1;
          } else if (a === b) {
            continue;
          } else {
            return compareIdentifiers(a, b);
          }
        } while (++i);
      }
      compareBuild(other) {
        if (!(other instanceof _SemVer)) {
          other = new _SemVer(other, this.options);
        }
        let i = 0;
        do {
          const a = this.build[i];
          const b = other.build[i];
          debug("build compare", i, a, b);
          if (a === void 0 && b === void 0) {
            return 0;
          } else if (b === void 0) {
            return 1;
          } else if (a === void 0) {
            return -1;
          } else if (a === b) {
            continue;
          } else {
            return compareIdentifiers(a, b);
          }
        } while (++i);
      }
      // preminor will bump the version up to the next minor release, and immediately
      // down to pre-release. premajor and prepatch work the same way.
      inc(release, identifier, identifierBase) {
        if (release.startsWith("pre")) {
          if (!identifier && identifierBase === false) {
            throw new Error("invalid increment argument: identifier is empty");
          }
          if (identifier) {
            const match = `-${identifier}`.match(this.options.loose ? re[t.PRERELEASELOOSE] : re[t.PRERELEASE]);
            if (!match || match[1] !== identifier) {
              throw new Error(`invalid identifier: ${identifier}`);
            }
          }
        }
        switch (release) {
          case "premajor":
            this.prerelease.length = 0;
            this.patch = 0;
            this.minor = 0;
            this.major++;
            this.inc("pre", identifier, identifierBase);
            break;
          case "preminor":
            this.prerelease.length = 0;
            this.patch = 0;
            this.minor++;
            this.inc("pre", identifier, identifierBase);
            break;
          case "prepatch":
            this.prerelease.length = 0;
            this.inc("patch", identifier, identifierBase);
            this.inc("pre", identifier, identifierBase);
            break;
          // If the input is a non-prerelease version, this acts the same as
          // prepatch.
          case "prerelease":
            if (this.prerelease.length === 0) {
              this.inc("patch", identifier, identifierBase);
            }
            this.inc("pre", identifier, identifierBase);
            break;
          case "release":
            if (this.prerelease.length === 0) {
              throw new Error(`version ${this.raw} is not a prerelease`);
            }
            this.prerelease.length = 0;
            break;
          case "major":
            if (this.minor !== 0 || this.patch !== 0 || this.prerelease.length === 0) {
              this.major++;
            }
            this.minor = 0;
            this.patch = 0;
            this.prerelease = [];
            break;
          case "minor":
            if (this.patch !== 0 || this.prerelease.length === 0) {
              this.minor++;
            }
            this.patch = 0;
            this.prerelease = [];
            break;
          case "patch":
            if (this.prerelease.length === 0) {
              this.patch++;
            }
            this.prerelease = [];
            break;
          // This probably shouldn't be used publicly.
          // 1.0.0 'pre' would become 1.0.0-0 which is the wrong direction.
          case "pre": {
            const base = Number(identifierBase) ? 1 : 0;
            if (this.prerelease.length === 0) {
              this.prerelease = [base];
            } else {
              let i = this.prerelease.length;
              while (--i >= 0) {
                if (typeof this.prerelease[i] === "number") {
                  this.prerelease[i]++;
                  i = -2;
                }
              }
              if (i === -1) {
                if (identifier === this.prerelease.join(".") && identifierBase === false) {
                  throw new Error("invalid increment argument: identifier already exists");
                }
                this.prerelease.push(base);
              }
            }
            if (identifier) {
              let prerelease = [identifier, base];
              if (identifierBase === false) {
                prerelease = [identifier];
              }
              if (isPrereleaseIdentifier(this.prerelease, identifier)) {
                const prereleaseBase = this.prerelease[identifier.split(".").length];
                if (isNaN(prereleaseBase)) {
                  this.prerelease = prerelease;
                }
              } else {
                this.prerelease = prerelease;
              }
            }
            break;
          }
          default:
            throw new Error(`invalid increment argument: ${release}`);
        }
        this.raw = this.format();
        if (this.build.length) {
          this.raw += `+${this.build.join(".")}`;
        }
        return this;
      }
    };
    module.exports = SemVer;
  }
});

// node_modules/semver/functions/parse.js
var require_parse = __commonJS({
  "node_modules/semver/functions/parse.js"(exports, module) {
    "use strict";
    var SemVer = require_semver();
    var parse3 = (version2, options, throwErrors = false) => {
      if (version2 instanceof SemVer) {
        return version2;
      }
      try {
        return new SemVer(version2, options);
      } catch (er) {
        if (!throwErrors) {
          return null;
        }
        throw er;
      }
    };
    module.exports = parse3;
  }
});

// node_modules/semver/functions/valid.js
var require_valid = __commonJS({
  "node_modules/semver/functions/valid.js"(exports, module) {
    "use strict";
    var parse3 = require_parse();
    var valid = (version2, options) => {
      const v = parse3(version2, options);
      return v ? v.version : null;
    };
    module.exports = valid;
  }
});

// node_modules/semver/functions/clean.js
var require_clean = __commonJS({
  "node_modules/semver/functions/clean.js"(exports, module) {
    "use strict";
    var parse3 = require_parse();
    var clean3 = (version2, options) => {
      const s = parse3(version2.trim().replace(/^[=v]+/, ""), options);
      return s ? s.version : null;
    };
    module.exports = clean3;
  }
});

// node_modules/semver/functions/inc.js
var require_inc = __commonJS({
  "node_modules/semver/functions/inc.js"(exports, module) {
    "use strict";
    var SemVer = require_semver();
    var inc = (version2, release, options, identifier, identifierBase) => {
      if (typeof options === "string") {
        identifierBase = identifier;
        identifier = options;
        options = void 0;
      }
      try {
        return new SemVer(
          version2 instanceof SemVer ? version2.version : version2,
          options
        ).inc(release, identifier, identifierBase).version;
      } catch (er) {
        return null;
      }
    };
    module.exports = inc;
  }
});

// node_modules/semver/functions/diff.js
var require_diff = __commonJS({
  "node_modules/semver/functions/diff.js"(exports, module) {
    "use strict";
    var parse3 = require_parse();
    var diff = (version1, version2) => {
      const v1 = parse3(version1, null, true);
      const v2 = parse3(version2, null, true);
      const comparison = v1.compare(v2);
      if (comparison === 0) {
        return null;
      }
      const v1Higher = comparison > 0;
      const highVersion = v1Higher ? v1 : v2;
      const lowVersion = v1Higher ? v2 : v1;
      const highHasPre = !!highVersion.prerelease.length;
      const lowHasPre = !!lowVersion.prerelease.length;
      if (lowHasPre && !highHasPre) {
        if (!lowVersion.patch && !lowVersion.minor) {
          return "major";
        }
        if (lowVersion.compareMain(highVersion) === 0) {
          if (lowVersion.minor && !lowVersion.patch) {
            return "minor";
          }
          return "patch";
        }
      }
      const prefix = highHasPre ? "pre" : "";
      if (v1.major !== v2.major) {
        return prefix + "major";
      }
      if (v1.minor !== v2.minor) {
        return prefix + "minor";
      }
      if (v1.patch !== v2.patch) {
        return prefix + "patch";
      }
      return "prerelease";
    };
    module.exports = diff;
  }
});

// node_modules/semver/functions/major.js
var require_major = __commonJS({
  "node_modules/semver/functions/major.js"(exports, module) {
    "use strict";
    var SemVer = require_semver();
    var major2 = (a, loose) => new SemVer(a, loose).major;
    module.exports = major2;
  }
});

// node_modules/semver/functions/minor.js
var require_minor = __commonJS({
  "node_modules/semver/functions/minor.js"(exports, module) {
    "use strict";
    var SemVer = require_semver();
    var minor = (a, loose) => new SemVer(a, loose).minor;
    module.exports = minor;
  }
});

// node_modules/semver/functions/patch.js
var require_patch = __commonJS({
  "node_modules/semver/functions/patch.js"(exports, module) {
    "use strict";
    var SemVer = require_semver();
    var patch = (a, loose) => new SemVer(a, loose).patch;
    module.exports = patch;
  }
});

// node_modules/semver/functions/prerelease.js
var require_prerelease = __commonJS({
  "node_modules/semver/functions/prerelease.js"(exports, module) {
    "use strict";
    var parse3 = require_parse();
    var prerelease = (version2, options) => {
      const parsed = parse3(version2, options);
      return parsed && parsed.prerelease.length ? parsed.prerelease : null;
    };
    module.exports = prerelease;
  }
});

// node_modules/semver/functions/compare.js
var require_compare = __commonJS({
  "node_modules/semver/functions/compare.js"(exports, module) {
    "use strict";
    var SemVer = require_semver();
    var compare = (a, b, loose) => new SemVer(a, loose).compare(new SemVer(b, loose));
    module.exports = compare;
  }
});

// node_modules/semver/functions/rcompare.js
var require_rcompare = __commonJS({
  "node_modules/semver/functions/rcompare.js"(exports, module) {
    "use strict";
    var compare = require_compare();
    var rcompare = (a, b, loose) => compare(b, a, loose);
    module.exports = rcompare;
  }
});

// node_modules/semver/functions/compare-loose.js
var require_compare_loose = __commonJS({
  "node_modules/semver/functions/compare-loose.js"(exports, module) {
    "use strict";
    var compare = require_compare();
    var compareLoose = (a, b) => compare(a, b, true);
    module.exports = compareLoose;
  }
});

// node_modules/semver/functions/compare-build.js
var require_compare_build = __commonJS({
  "node_modules/semver/functions/compare-build.js"(exports, module) {
    "use strict";
    var SemVer = require_semver();
    var compareBuild = (a, b, loose) => {
      const versionA = new SemVer(a, loose);
      const versionB = new SemVer(b, loose);
      return versionA.compare(versionB) || versionA.compareBuild(versionB);
    };
    module.exports = compareBuild;
  }
});

// node_modules/semver/functions/sort.js
var require_sort = __commonJS({
  "node_modules/semver/functions/sort.js"(exports, module) {
    "use strict";
    var compareBuild = require_compare_build();
    var sort = (list2, loose) => list2.sort((a, b) => compareBuild(a, b, loose));
    module.exports = sort;
  }
});

// node_modules/semver/functions/rsort.js
var require_rsort = __commonJS({
  "node_modules/semver/functions/rsort.js"(exports, module) {
    "use strict";
    var compareBuild = require_compare_build();
    var rsort = (list2, loose) => list2.sort((a, b) => compareBuild(b, a, loose));
    module.exports = rsort;
  }
});

// node_modules/semver/functions/gt.js
var require_gt = __commonJS({
  "node_modules/semver/functions/gt.js"(exports, module) {
    "use strict";
    var compare = require_compare();
    var gt = (a, b, loose) => compare(a, b, loose) > 0;
    module.exports = gt;
  }
});

// node_modules/semver/functions/lt.js
var require_lt = __commonJS({
  "node_modules/semver/functions/lt.js"(exports, module) {
    "use strict";
    var compare = require_compare();
    var lt = (a, b, loose) => compare(a, b, loose) < 0;
    module.exports = lt;
  }
});

// node_modules/semver/functions/eq.js
var require_eq = __commonJS({
  "node_modules/semver/functions/eq.js"(exports, module) {
    "use strict";
    var compare = require_compare();
    var eq = (a, b, loose) => compare(a, b, loose) === 0;
    module.exports = eq;
  }
});

// node_modules/semver/functions/neq.js
var require_neq = __commonJS({
  "node_modules/semver/functions/neq.js"(exports, module) {
    "use strict";
    var compare = require_compare();
    var neq = (a, b, loose) => compare(a, b, loose) !== 0;
    module.exports = neq;
  }
});

// node_modules/semver/functions/gte.js
var require_gte = __commonJS({
  "node_modules/semver/functions/gte.js"(exports, module) {
    "use strict";
    var compare = require_compare();
    var gte = (a, b, loose) => compare(a, b, loose) >= 0;
    module.exports = gte;
  }
});

// node_modules/semver/functions/lte.js
var require_lte = __commonJS({
  "node_modules/semver/functions/lte.js"(exports, module) {
    "use strict";
    var compare = require_compare();
    var lte = (a, b, loose) => compare(a, b, loose) <= 0;
    module.exports = lte;
  }
});

// node_modules/semver/functions/cmp.js
var require_cmp = __commonJS({
  "node_modules/semver/functions/cmp.js"(exports, module) {
    "use strict";
    var eq = require_eq();
    var neq = require_neq();
    var gt = require_gt();
    var gte = require_gte();
    var lt = require_lt();
    var lte = require_lte();
    var cmp = (a, op, b, loose) => {
      switch (op) {
        case "===":
          if (typeof a === "object") {
            a = a.version;
          }
          if (typeof b === "object") {
            b = b.version;
          }
          return a === b;
        case "!==":
          if (typeof a === "object") {
            a = a.version;
          }
          if (typeof b === "object") {
            b = b.version;
          }
          return a !== b;
        case "":
        case "=":
        case "==":
          return eq(a, b, loose);
        case "!=":
          return neq(a, b, loose);
        case ">":
          return gt(a, b, loose);
        case ">=":
          return gte(a, b, loose);
        case "<":
          return lt(a, b, loose);
        case "<=":
          return lte(a, b, loose);
        default:
          throw new TypeError(`Invalid operator: ${op}`);
      }
    };
    module.exports = cmp;
  }
});

// node_modules/semver/functions/coerce.js
var require_coerce = __commonJS({
  "node_modules/semver/functions/coerce.js"(exports, module) {
    "use strict";
    var SemVer = require_semver();
    var parse3 = require_parse();
    var { safeRe: re, t } = require_re();
    var coerce = (version2, options) => {
      if (version2 instanceof SemVer) {
        return version2;
      }
      if (typeof version2 === "number") {
        version2 = String(version2);
      }
      if (typeof version2 !== "string") {
        return null;
      }
      options = options || {};
      let match = null;
      if (!options.rtl) {
        match = version2.match(options.includePrerelease ? re[t.COERCEFULL] : re[t.COERCE]);
      } else {
        const coerceRtlRegex = options.includePrerelease ? re[t.COERCERTLFULL] : re[t.COERCERTL];
        let next;
        while ((next = coerceRtlRegex.exec(version2)) && (!match || match.index + match[0].length !== version2.length)) {
          if (!match || next.index + next[0].length !== match.index + match[0].length) {
            match = next;
          }
          coerceRtlRegex.lastIndex = next.index + next[1].length + next[2].length;
        }
        coerceRtlRegex.lastIndex = -1;
      }
      if (match === null) {
        return null;
      }
      const major2 = match[2];
      const minor = match[3] || "0";
      const patch = match[4] || "0";
      const prerelease = options.includePrerelease && match[5] ? `-${match[5]}` : "";
      const build = options.includePrerelease && match[6] ? `+${match[6]}` : "";
      return parse3(`${major2}.${minor}.${patch}${prerelease}${build}`, options);
    };
    module.exports = coerce;
  }
});

// node_modules/semver/functions/truncate.js
var require_truncate = __commonJS({
  "node_modules/semver/functions/truncate.js"(exports, module) {
    "use strict";
    var parse3 = require_parse();
    var constants = require_constants();
    var SemVer = require_semver();
    var truncate = (version2, truncation, options) => {
      if (!constants.RELEASE_TYPES.includes(truncation)) {
        return null;
      }
      const clonedVersion = cloneInputVersion(version2, options);
      return clonedVersion && doTruncation(clonedVersion, truncation);
    };
    var cloneInputVersion = (version2, options) => {
      const versionStringToParse = version2 instanceof SemVer ? version2.version : version2;
      return parse3(versionStringToParse, options);
    };
    var doTruncation = (version2, truncation) => {
      if (isPrerelease(truncation)) {
        return version2.version;
      }
      version2.prerelease = [];
      switch (truncation) {
        case "major":
          version2.minor = 0;
          version2.patch = 0;
          break;
        case "minor":
          version2.patch = 0;
          break;
      }
      return version2.format();
    };
    var isPrerelease = (type) => {
      return type.startsWith("pre");
    };
    module.exports = truncate;
  }
});

// node_modules/semver/internal/lrucache.js
var require_lrucache = __commonJS({
  "node_modules/semver/internal/lrucache.js"(exports, module) {
    "use strict";
    var LRUCache = class {
      constructor() {
        this.max = 1e3;
        this.map = /* @__PURE__ */ new Map();
      }
      get(key) {
        const value = this.map.get(key);
        if (value === void 0) {
          return void 0;
        } else {
          this.map.delete(key);
          this.map.set(key, value);
          return value;
        }
      }
      delete(key) {
        return this.map.delete(key);
      }
      set(key, value) {
        const deleted = this.delete(key);
        if (!deleted && value !== void 0) {
          if (this.map.size >= this.max) {
            const firstKey = this.map.keys().next().value;
            this.delete(firstKey);
          }
          this.map.set(key, value);
        }
        return this;
      }
    };
    module.exports = LRUCache;
  }
});

// node_modules/semver/internal/trim-comparator-whitespace.js
var require_trim_comparator_whitespace = __commonJS({
  "node_modules/semver/internal/trim-comparator-whitespace.js"(exports, module) {
    "use strict";
    var {
      MAX_LENGTH,
      MAX_SAFE_BUILD_LENGTH,
      WHITESPACE_CHARACTERS
    } = require_constants();
    var whitespace = new Uint8Array(65536);
    for (const char of WHITESPACE_CHARACTERS) {
      whitespace[char.charCodeAt(0)] = 1;
    }
    var isWhitespace = (char) => char !== void 0 && whitespace[char.charCodeAt(0)] === 1;
    var isVersionPrefix = (char) => char === "v" || char === "=" || isWhitespace(char);
    var isDigit2 = (char) => char !== void 0 && char >= "0" && char <= "9";
    var isLetter = (char) => char !== void 0 && (char >= "a" && char <= "z" || char >= "A" && char <= "Z");
    var isIdentifierCharacter = (char) => isDigit2(char) || isLetter(char) || char === "-";
    var isVersionStart = (char) => isDigit2(char) || char === "x" || char === "X" || char === "*";
    var findDigitsEndIndex = (range, start2, limit, digitRuns) => {
      if (!isDigit2(range[start2])) {
        return start2;
      }
      if (start2 >= digitRuns.start && start2 < digitRuns.end) {
        return Math.min(start2 + limit, digitRuns.end);
      }
      if (start2 >= digitRuns.previousStart && start2 < digitRuns.previousEnd) {
        return Math.min(start2 + limit, digitRuns.previousEnd);
      }
      let end = start2 + 1;
      while (isDigit2(range[end])) {
        end++;
      }
      digitRuns.previousStart = digitRuns.start;
      digitRuns.previousEnd = digitRuns.end;
      digitRuns.start = start2;
      digitRuns.end = end;
      return Math.min(start2 + limit, end);
    };
    var findVersionNumberEndIndex = (range, start2, loose, digitRuns) => {
      if (!loose && range[start2] === "0") {
        return start2 + 1;
      }
      return findDigitsEndIndex(range, start2, loose ? MAX_LENGTH : MAX_LENGTH + 1, digitRuns);
    };
    var findPrereleaseIdentifierEndIndex = (range, start2, loose, digitRuns) => {
      const digitsEnd = findDigitsEndIndex(range, start2, MAX_LENGTH, digitRuns);
      if (isLetter(range[digitsEnd]) || range[digitsEnd] === "-") {
        let end = digitsEnd + 1;
        const limit = end + MAX_SAFE_BUILD_LENGTH;
        while (end < limit && isIdentifierCharacter(range[end])) {
          end++;
        }
        return end;
      }
      return findVersionNumberEndIndex(range, start2, loose, digitRuns);
    };
    var findPrereleaseEndIndex = (range, start2, loose, digitRuns) => {
      const hyphen = range[start2] === "-";
      if (!loose && !hyphen) {
        return start2;
      }
      const identifierStart = start2 + (hyphen ? 1 : 0);
      let end = findPrereleaseIdentifierEndIndex(range, identifierStart, loose, digitRuns);
      if (end === identifierStart) {
        if (!loose || !hyphen) {
          return start2;
        }
        end = findPrereleaseIdentifierEndIndex(range, start2, loose, digitRuns);
      }
      while (range[end] === ".") {
        const next = findPrereleaseIdentifierEndIndex(range, end + 1, loose, digitRuns);
        if (next === end + 1) {
          break;
        }
        end = next;
      }
      return end;
    };
    var findBuildIdentifierEndIndex = (range, start2) => {
      let end = start2;
      while (end - start2 < MAX_SAFE_BUILD_LENGTH && isIdentifierCharacter(range[end])) {
        end++;
      }
      return end;
    };
    var findBuildEndIndex = (range, start2) => {
      if (range[start2] !== "+") {
        return start2;
      }
      let end = findBuildIdentifierEndIndex(range, start2 + 1);
      if (end === start2 + 1) {
        return start2;
      }
      while (range[end] === ".") {
        const next = findBuildIdentifierEndIndex(range, end + 1);
        if (next === end + 1) {
          break;
        }
        end = next;
      }
      return end;
    };
    var findLooseFullVersionEndIndex = (range, start2, digitRuns) => {
      let end = start2;
      for (let component = 0; component < 3; component++) {
        const next = findVersionNumberEndIndex(range, end, true, digitRuns);
        if (next === end) {
          return start2;
        }
        end = next;
        if (component < 2) {
          if (range[end] !== ".") {
            return start2;
          }
          end++;
        }
      }
      const prereleaseEnd = findPrereleaseEndIndex(range, end, true, digitRuns);
      return findBuildEndIndex(range, prereleaseEnd);
    };
    var findPartialVersionComponentEndIndex = (range, start2, digitRuns) => {
      if (isDigit2(range[start2])) {
        return findVersionNumberEndIndex(range, start2, false, digitRuns);
      }
      return isVersionStart(range[start2]) ? start2 + 1 : start2;
    };
    var findPartialVersionEndIndex = (range, start2, digitRuns) => {
      let end = findPartialVersionComponentEndIndex(range, start2, digitRuns);
      for (let component = 0; component < 2; component++) {
        if (range[end] !== ".") {
          return end;
        }
        const next = findPartialVersionComponentEndIndex(range, end + 1, digitRuns);
        if (next === end + 1) {
          return end;
        }
        end = next;
      }
      const prereleaseEnd = findPrereleaseEndIndex(range, end, false, digitRuns);
      return findBuildEndIndex(range, prereleaseEnd);
    };
    var findVersionEndIndex = (range, start2, digitRuns) => {
      const fullVersionEnd = findLooseFullVersionEndIndex(range, start2, digitRuns);
      return fullVersionEnd !== start2 ? fullVersionEnd : findPartialVersionEndIndex(range, start2, digitRuns);
    };
    var findRemovableWhitespaceIndex = (range, matchStart) => {
      let position = matchStart;
      if (isWhitespace(range[position])) {
        position++;
      }
      if (range[position] === "<" || range[position] === ">") {
        position++;
      }
      if (range[position] === "=") {
        position++;
      }
      return isWhitespace(range[position]) ? position : -1;
    };
    var trimComparatorWhitespace = (range) => {
      let result = "";
      let copyFrom = 0;
      let cursor = 0;
      const digitRuns = { start: -1, end: -1, previousStart: -1, previousEnd: -1 };
      while (cursor < range.length) {
        const matchStart = cursor;
        if (range[cursor] === "<" || range[cursor] === ">") {
          cursor++;
        } else if (!isVersionPrefix(range[cursor]) && !isVersionStart(range[cursor])) {
          cursor++;
          continue;
        }
        while (cursor < range.length && isVersionPrefix(range[cursor])) {
          cursor++;
        }
        if (!isVersionStart(range[cursor])) {
          continue;
        }
        const whitespacePosition = findRemovableWhitespaceIndex(range, matchStart);
        if (whitespacePosition !== -1) {
          result += range.slice(copyFrom, whitespacePosition);
          copyFrom = whitespacePosition + 1;
        }
        cursor = findVersionEndIndex(range, cursor, digitRuns);
      }
      return result + range.slice(copyFrom);
    };
    module.exports = trimComparatorWhitespace;
  }
});

// node_modules/semver/classes/range.js
var require_range = __commonJS({
  "node_modules/semver/classes/range.js"(exports, module) {
    "use strict";
    var SPACE_CHARACTERS = /\s+/g;
    var Range = class _Range {
      constructor(range, options) {
        options = parseOptions(options);
        if (range instanceof _Range) {
          if (range.loose === !!options.loose && range.includePrerelease === !!options.includePrerelease) {
            return range;
          } else {
            return new _Range(range.raw, options);
          }
        }
        if (range instanceof Comparator) {
          this.raw = range.value;
          this.set = [[range]];
          this.formatted = void 0;
          return this;
        }
        this.options = options;
        this.loose = !!options.loose;
        this.includePrerelease = !!options.includePrerelease;
        this.raw = range.trim().replace(SPACE_CHARACTERS, " ");
        this.set = this.raw.split("||").map((r) => this.parseRange(r.trim())).filter((c2) => c2.length);
        if (!this.set.length) {
          throw new TypeError(`Invalid SemVer Range: ${this.raw}`);
        }
        if (this.set.length > 1) {
          const first = this.set[0];
          this.set = this.set.filter((c2) => !isNullSet(c2[0]));
          if (this.set.length === 0) {
            this.set = [first];
          } else if (this.set.length > 1) {
            for (const c2 of this.set) {
              if (c2.length === 1 && isAny(c2[0])) {
                this.set = [c2];
                break;
              }
            }
          }
        }
        this.formatted = void 0;
      }
      get range() {
        if (this.formatted === void 0) {
          this.formatted = "";
          for (let i = 0; i < this.set.length; i++) {
            if (i > 0) {
              this.formatted += "||";
            }
            const comps = this.set[i];
            for (let k = 0; k < comps.length; k++) {
              if (k > 0) {
                this.formatted += " ";
              }
              this.formatted += comps[k].toString().trim();
            }
          }
        }
        return this.formatted;
      }
      format() {
        return this.range;
      }
      toString() {
        return this.range;
      }
      parseRange(range) {
        range = range.replace(BUILDSTRIPRE, "");
        const memoOpts = (this.options.includePrerelease && FLAG_INCLUDE_PRERELEASE) | (this.options.loose && FLAG_LOOSE);
        const memoKey = memoOpts + ":" + range;
        const cached = cache.get(memoKey);
        if (cached) {
          return cached;
        }
        const loose = this.options.loose;
        const hr = loose ? re[t.HYPHENRANGELOOSE] : re[t.HYPHENRANGE];
        range = range.replace(hr, hyphenReplace(this.options.includePrerelease));
        debug("hyphen replace", range);
        range = trimComparatorWhitespace(range);
        debug("comparator trim", range);
        range = range.replace(re[t.TILDETRIM], tildeTrimReplace);
        debug("tilde trim", range);
        range = range.replace(re[t.CARETTRIM], caretTrimReplace);
        debug("caret trim", range);
        let rangeList = range.split(" ").map((comp) => parseComparator(comp, this.options)).join(" ").split(/\s+/).map((comp) => replaceGTE0(comp, this.options));
        if (loose) {
          rangeList = rangeList.filter((comp) => {
            debug("loose invalid filter", comp, this.options);
            return !!comp.match(re[t.COMPARATORLOOSE]);
          });
        }
        debug("range list", rangeList);
        const rangeMap = /* @__PURE__ */ new Map();
        const comparators = rangeList.map((comp) => new Comparator(comp, this.options));
        for (const comp of comparators) {
          if (isNullSet(comp)) {
            return [comp];
          }
          rangeMap.set(comp.value, comp);
        }
        if (rangeMap.size > 1 && rangeMap.has("")) {
          rangeMap.delete("");
        }
        const result = [...rangeMap.values()];
        cache.set(memoKey, result);
        return result;
      }
      intersects(range, options) {
        if (!(range instanceof _Range)) {
          throw new TypeError("a Range is required");
        }
        return this.set.some((thisComparators) => {
          return isSatisfiable(thisComparators, options) && range.set.some((rangeComparators) => {
            return isSatisfiable(rangeComparators, options) && thisComparators.every((thisComparator) => {
              return rangeComparators.every((rangeComparator) => {
                return thisComparator.intersects(rangeComparator, options);
              });
            });
          });
        });
      }
      // if ANY of the sets match ALL of its comparators, then pass
      test(version2) {
        if (!version2) {
          return false;
        }
        if (typeof version2 === "string") {
          try {
            version2 = new SemVer(version2, this.options);
          } catch (er) {
            return false;
          }
        }
        for (let i = 0; i < this.set.length; i++) {
          if (testSet(this.set[i], version2, this.options)) {
            return true;
          }
        }
        return false;
      }
    };
    module.exports = Range;
    var LRU = require_lrucache();
    var cache = new LRU();
    var parseOptions = require_parse_options();
    var Comparator = require_comparator();
    var debug = require_debug();
    var SemVer = require_semver();
    var trimComparatorWhitespace = require_trim_comparator_whitespace();
    var {
      safeRe: re,
      src,
      t,
      tildeTrimReplace,
      caretTrimReplace
    } = require_re();
    var { FLAG_INCLUDE_PRERELEASE, FLAG_LOOSE } = require_constants();
    var BUILDSTRIPRE = new RegExp(src[t.BUILD], "g");
    var isNullSet = (c2) => c2.value === "<0.0.0-0";
    var isAny = (c2) => c2.value === "";
    var isSatisfiable = (comparators, options) => {
      let result = true;
      const remainingComparators = comparators.slice();
      let testComparator = remainingComparators.pop();
      while (result && remainingComparators.length) {
        result = remainingComparators.every((otherComparator) => {
          return testComparator.intersects(otherComparator, options);
        });
        testComparator = remainingComparators.pop();
      }
      return result;
    };
    var parseComparator = (comp, options) => {
      comp = comp.replace(re[t.BUILD], "");
      debug("comp", comp, options);
      comp = replaceCarets(comp, options);
      debug("caret", comp);
      comp = replaceTildes(comp, options);
      debug("tildes", comp);
      comp = replaceXRanges(comp, options);
      debug("xrange", comp);
      comp = replaceStars(comp, options);
      debug("stars", comp);
      return comp;
    };
    var isX = (id) => !id || id.toLowerCase() === "x" || id === "*";
    var invalidXRangeOrder = (M, m, p) => isX(M) && !isX(m) || isX(m) && p && !isX(p);
    var replaceTildes = (comp, options) => {
      return comp.trim().split(/\s+/).map((c2) => replaceTilde(c2, options)).join(" ");
    };
    var replaceTilde = (comp, options) => {
      const r = options.loose ? re[t.TILDELOOSE] : re[t.TILDE];
      const z = options.includePrerelease ? "-0" : "";
      return comp.replace(r, (_, M, m, p, pr) => {
        debug("tilde", comp, _, M, m, p, pr);
        let ret;
        if (isX(M)) {
          ret = "";
        } else if (isX(m)) {
          ret = `>=${M}.0.0${z} <${+M + 1}.0.0-0`;
        } else if (isX(p)) {
          ret = `>=${M}.${m}.0${z} <${M}.${+m + 1}.0-0`;
        } else if (pr) {
          debug("replaceTilde pr", pr);
          ret = `>=${M}.${m}.${p}-${pr} <${M}.${+m + 1}.0-0`;
        } else {
          ret = `>=${M}.${m}.${p} <${M}.${+m + 1}.0-0`;
        }
        debug("tilde return", ret);
        return ret;
      });
    };
    var replaceCarets = (comp, options) => {
      return comp.trim().split(/\s+/).map((c2) => replaceCaret(c2, options)).join(" ");
    };
    var replaceCaret = (comp, options) => {
      debug("caret", comp, options);
      const r = options.loose ? re[t.CARETLOOSE] : re[t.CARET];
      const z = options.includePrerelease ? "-0" : "";
      return comp.replace(r, (_, M, m, p, pr) => {
        debug("caret", comp, _, M, m, p, pr);
        let ret;
        if (isX(M)) {
          ret = "";
        } else if (isX(m)) {
          ret = `>=${M}.0.0${z} <${+M + 1}.0.0-0`;
        } else if (isX(p)) {
          if (M === "0") {
            ret = `>=${M}.${m}.0${z} <${M}.${+m + 1}.0-0`;
          } else {
            ret = `>=${M}.${m}.0${z} <${+M + 1}.0.0-0`;
          }
        } else if (pr) {
          debug("replaceCaret pr", pr);
          if (M === "0") {
            if (m === "0") {
              ret = `>=${M}.${m}.${p}-${pr} <${M}.${m}.${+p + 1}-0`;
            } else {
              ret = `>=${M}.${m}.${p}-${pr} <${M}.${+m + 1}.0-0`;
            }
          } else {
            ret = `>=${M}.${m}.${p}-${pr} <${+M + 1}.0.0-0`;
          }
        } else {
          debug("no pr");
          if (M === "0") {
            if (m === "0") {
              ret = `>=${M}.${m}.${p} <${M}.${m}.${+p + 1}-0`;
            } else {
              ret = `>=${M}.${m}.${p} <${M}.${+m + 1}.0-0`;
            }
          } else {
            ret = `>=${M}.${m}.${p} <${+M + 1}.0.0-0`;
          }
        }
        debug("caret return", ret);
        return ret;
      });
    };
    var replaceXRanges = (comp, options) => {
      debug("replaceXRanges", comp, options);
      return comp.split(/\s+/).map((c2) => replaceXRange(c2, options)).join(" ");
    };
    var replaceXRange = (comp, options) => {
      comp = comp.trim();
      const r = options.loose ? re[t.XRANGELOOSE] : re[t.XRANGE];
      return comp.replace(r, (ret, gtlt, M, m, p, pr) => {
        debug("xRange", comp, ret, gtlt, M, m, p, pr);
        if (invalidXRangeOrder(M, m, p)) {
          return comp;
        }
        const xM = isX(M);
        const xm = xM || isX(m);
        const xp = xm || isX(p);
        const anyX = xp;
        if (gtlt === "=" && anyX) {
          gtlt = "";
        }
        pr = options.includePrerelease ? "-0" : "";
        if (xM) {
          if (gtlt === ">" || gtlt === "<") {
            ret = "<0.0.0-0";
          } else {
            ret = "*";
          }
        } else if (gtlt && anyX) {
          if (xm) {
            m = 0;
          }
          p = 0;
          if (gtlt === ">") {
            gtlt = ">=";
            if (xm) {
              M = +M + 1;
              m = 0;
              p = 0;
            } else {
              m = +m + 1;
              p = 0;
            }
          } else if (gtlt === "<=") {
            gtlt = "<";
            if (xm) {
              M = +M + 1;
            } else {
              m = +m + 1;
            }
          }
          if (gtlt === "<") {
            pr = "-0";
          }
          ret = `${gtlt + M}.${m}.${p}${pr}`;
        } else if (xm) {
          ret = `>=${M}.0.0${pr} <${+M + 1}.0.0-0`;
        } else if (xp) {
          ret = `>=${M}.${m}.0${pr} <${M}.${+m + 1}.0-0`;
        }
        debug("xRange return", ret);
        return ret;
      });
    };
    var replaceStars = (comp, options) => {
      debug("replaceStars", comp, options);
      return comp.trim().replace(re[t.STAR], "");
    };
    var replaceGTE0 = (comp, options) => {
      debug("replaceGTE0", comp, options);
      return comp.trim().replace(re[options.includePrerelease ? t.GTE0PRE : t.GTE0], "");
    };
    var hyphenReplace = (incPr) => ($0, from2, fM, fm, fp, fpr, fb, to, tM, tm, tp, tpr) => {
      if (isX(fM)) {
        from2 = "";
      } else if (isX(fm)) {
        from2 = `>=${fM}.0.0${incPr ? "-0" : ""}`;
      } else if (isX(fp)) {
        from2 = `>=${fM}.${fm}.0${incPr ? "-0" : ""}`;
      } else if (fpr) {
        from2 = `>=${from2}`;
      } else {
        from2 = `>=${from2}${incPr ? "-0" : ""}`;
      }
      if (isX(tM)) {
        to = "";
      } else if (isX(tm)) {
        to = `<${+tM + 1}.0.0-0`;
      } else if (isX(tp)) {
        to = `<${tM}.${+tm + 1}.0-0`;
      } else if (tpr) {
        to = `<=${tM}.${tm}.${tp}-${tpr}`;
      } else if (incPr) {
        to = `<${tM}.${tm}.${+tp + 1}-0`;
      } else {
        to = `<=${to}`;
      }
      return `${from2} ${to}`.trim();
    };
    var testSet = (set, version2, options) => {
      for (let i = 0; i < set.length; i++) {
        if (!set[i].test(version2)) {
          return false;
        }
      }
      if (version2.prerelease.length && !options.includePrerelease) {
        for (let i = 0; i < set.length; i++) {
          debug(set[i].semver);
          if (set[i].semver === Comparator.ANY) {
            continue;
          }
          if (set[i].semver.prerelease.length > 0) {
            const allowed = set[i].semver;
            if (allowed.major === version2.major && allowed.minor === version2.minor && allowed.patch === version2.patch) {
              return true;
            }
          }
        }
        return false;
      }
      return true;
    };
  }
});

// node_modules/semver/classes/comparator.js
var require_comparator = __commonJS({
  "node_modules/semver/classes/comparator.js"(exports, module) {
    "use strict";
    var ANY = /* @__PURE__ */ Symbol("SemVer ANY");
    var Comparator = class _Comparator {
      static get ANY() {
        return ANY;
      }
      constructor(comp, options) {
        options = parseOptions(options);
        if (comp instanceof _Comparator) {
          if (comp.loose === !!options.loose) {
            return comp;
          } else {
            comp = comp.value;
          }
        }
        comp = comp.trim().split(/\s+/).join(" ");
        debug("comparator", comp, options);
        this.options = options;
        this.loose = !!options.loose;
        this.parse(comp);
        if (this.semver === ANY) {
          this.value = "";
        } else {
          this.value = this.operator + this.semver.version;
        }
        debug("comp", this);
      }
      parse(comp) {
        const r = this.options.loose ? re[t.COMPARATORLOOSE] : re[t.COMPARATOR];
        const m = comp.match(r);
        if (!m) {
          throw new TypeError(`Invalid comparator: ${comp}`);
        }
        this.operator = m[1] !== void 0 ? m[1] : "";
        if (this.operator === "=") {
          this.operator = "";
        }
        if (!m[2]) {
          this.semver = ANY;
        } else {
          this.semver = new SemVer(m[2], this.options.loose);
        }
      }
      toString() {
        return this.value;
      }
      test(version2) {
        debug("Comparator.test", version2, this.options.loose);
        if (this.semver === ANY || version2 === ANY) {
          return true;
        }
        if (typeof version2 === "string") {
          try {
            version2 = new SemVer(version2, this.options);
          } catch (er) {
            return false;
          }
        }
        return cmp(version2, this.operator, this.semver, this.options);
      }
      intersects(comp, options) {
        if (!(comp instanceof _Comparator)) {
          throw new TypeError("a Comparator is required");
        }
        if (this.operator === "") {
          if (this.value === "") {
            return true;
          }
          return new Range(comp.value, options).test(this.value);
        } else if (comp.operator === "") {
          if (comp.value === "") {
            return true;
          }
          return new Range(this.value, options).test(comp.semver);
        }
        options = parseOptions(options);
        if (options.includePrerelease && (this.value === "<0.0.0-0" || comp.value === "<0.0.0-0")) {
          return false;
        }
        if (!options.includePrerelease && (this.value.startsWith("<0.0.0") || comp.value.startsWith("<0.0.0"))) {
          return false;
        }
        if (this.operator.startsWith(">") && comp.operator.startsWith(">")) {
          return true;
        }
        if (this.operator.startsWith("<") && comp.operator.startsWith("<")) {
          return true;
        }
        if (this.semver.version === comp.semver.version && this.operator.includes("=") && comp.operator.includes("=")) {
          return true;
        }
        if (cmp(this.semver, "<", comp.semver, options) && this.operator.startsWith(">") && comp.operator.startsWith("<")) {
          return true;
        }
        if (cmp(this.semver, ">", comp.semver, options) && this.operator.startsWith("<") && comp.operator.startsWith(">")) {
          return true;
        }
        return false;
      }
    };
    module.exports = Comparator;
    var parseOptions = require_parse_options();
    var { safeRe: re, t } = require_re();
    var cmp = require_cmp();
    var debug = require_debug();
    var SemVer = require_semver();
    var Range = require_range();
  }
});

// node_modules/semver/functions/satisfies.js
var require_satisfies = __commonJS({
  "node_modules/semver/functions/satisfies.js"(exports, module) {
    "use strict";
    var Range = require_range();
    var satisfies2 = (version2, range, options) => {
      try {
        range = new Range(range, options);
      } catch (er) {
        return false;
      }
      return range.test(version2);
    };
    module.exports = satisfies2;
  }
});

// node_modules/semver/ranges/to-comparators.js
var require_to_comparators = __commonJS({
  "node_modules/semver/ranges/to-comparators.js"(exports, module) {
    "use strict";
    var Range = require_range();
    var toComparators = (range, options) => new Range(range, options).set.map((comp) => comp.map((c2) => c2.value).join(" ").trim().split(" "));
    module.exports = toComparators;
  }
});

// node_modules/semver/ranges/max-satisfying.js
var require_max_satisfying = __commonJS({
  "node_modules/semver/ranges/max-satisfying.js"(exports, module) {
    "use strict";
    var SemVer = require_semver();
    var Range = require_range();
    var maxSatisfying = (versions, range, options) => {
      let max = null;
      let maxSV = null;
      let rangeObj = null;
      try {
        rangeObj = new Range(range, options);
      } catch (er) {
        return null;
      }
      versions.forEach((v) => {
        if (rangeObj.test(v)) {
          if (!max || maxSV.compare(v) === -1) {
            max = v;
            maxSV = new SemVer(max, options);
          }
        }
      });
      return max;
    };
    module.exports = maxSatisfying;
  }
});

// node_modules/semver/ranges/min-satisfying.js
var require_min_satisfying = __commonJS({
  "node_modules/semver/ranges/min-satisfying.js"(exports, module) {
    "use strict";
    var SemVer = require_semver();
    var Range = require_range();
    var minSatisfying = (versions, range, options) => {
      let min = null;
      let minSV = null;
      let rangeObj = null;
      try {
        rangeObj = new Range(range, options);
      } catch (er) {
        return null;
      }
      versions.forEach((v) => {
        if (rangeObj.test(v)) {
          if (!min || minSV.compare(v) === 1) {
            min = v;
            minSV = new SemVer(min, options);
          }
        }
      });
      return min;
    };
    module.exports = minSatisfying;
  }
});

// node_modules/semver/ranges/min-version.js
var require_min_version = __commonJS({
  "node_modules/semver/ranges/min-version.js"(exports, module) {
    "use strict";
    var SemVer = require_semver();
    var Range = require_range();
    var gt = require_gt();
    var minVersion = (range, loose) => {
      range = new Range(range, loose);
      let minver = new SemVer("0.0.0");
      if (range.test(minver)) {
        return minver;
      }
      minver = new SemVer("0.0.0-0");
      if (range.test(minver)) {
        return minver;
      }
      minver = null;
      for (let i = 0; i < range.set.length; ++i) {
        const comparators = range.set[i];
        let setMin = null;
        comparators.forEach((comparator) => {
          const compver = new SemVer(comparator.semver.version);
          switch (comparator.operator) {
            case ">":
              if (compver.prerelease.length === 0) {
                compver.patch++;
              } else {
                compver.prerelease.push(0);
              }
              compver.raw = compver.format();
            /* fallthrough */
            case "":
            case ">=":
              if (!setMin || gt(compver, setMin)) {
                setMin = compver;
              }
              break;
            case "<":
            case "<=":
              break;
            /* istanbul ignore next */
            default:
              throw new Error(`Unexpected operation: ${comparator.operator}`);
          }
        });
        if (setMin && (!minver || gt(minver, setMin))) {
          minver = setMin;
        }
      }
      if (minver && range.test(minver)) {
        return minver;
      }
      return null;
    };
    module.exports = minVersion;
  }
});

// node_modules/semver/ranges/valid.js
var require_valid2 = __commonJS({
  "node_modules/semver/ranges/valid.js"(exports, module) {
    "use strict";
    var Range = require_range();
    var validRange = (range, options) => {
      try {
        return new Range(range, options).range || "*";
      } catch (er) {
        return null;
      }
    };
    module.exports = validRange;
  }
});

// node_modules/semver/ranges/outside.js
var require_outside = __commonJS({
  "node_modules/semver/ranges/outside.js"(exports, module) {
    "use strict";
    var SemVer = require_semver();
    var Comparator = require_comparator();
    var { ANY } = Comparator;
    var Range = require_range();
    var satisfies2 = require_satisfies();
    var gt = require_gt();
    var lt = require_lt();
    var lte = require_lte();
    var gte = require_gte();
    var outside = (version2, range, hilo, options) => {
      version2 = new SemVer(version2, options);
      range = new Range(range, options);
      let gtfn, ltefn, ltfn, comp, ecomp;
      switch (hilo) {
        case ">":
          gtfn = gt;
          ltefn = lte;
          ltfn = lt;
          comp = ">";
          ecomp = ">=";
          break;
        case "<":
          gtfn = lt;
          ltefn = gte;
          ltfn = gt;
          comp = "<";
          ecomp = "<=";
          break;
        default:
          throw new TypeError('Must provide a hilo val of "<" or ">"');
      }
      if (satisfies2(version2, range, options)) {
        return false;
      }
      for (let i = 0; i < range.set.length; ++i) {
        const comparators = range.set[i];
        let high = null;
        let low = null;
        comparators.forEach((comparator) => {
          if (comparator.semver === ANY) {
            comparator = new Comparator(">=0.0.0");
          }
          high = high || comparator;
          low = low || comparator;
          if (gtfn(comparator.semver, high.semver, options)) {
            high = comparator;
          } else if (ltfn(comparator.semver, low.semver, options)) {
            low = comparator;
          }
        });
        if (high.operator === comp || high.operator === ecomp) {
          return false;
        }
        if ((!low.operator || low.operator === comp) && ltefn(version2, low.semver)) {
          return false;
        } else if (low.operator === ecomp && ltfn(version2, low.semver)) {
          return false;
        }
      }
      return true;
    };
    module.exports = outside;
  }
});

// node_modules/semver/ranges/gtr.js
var require_gtr = __commonJS({
  "node_modules/semver/ranges/gtr.js"(exports, module) {
    "use strict";
    var outside = require_outside();
    var gtr = (version2, range, options) => outside(version2, range, ">", options);
    module.exports = gtr;
  }
});

// node_modules/semver/ranges/ltr.js
var require_ltr = __commonJS({
  "node_modules/semver/ranges/ltr.js"(exports, module) {
    "use strict";
    var outside = require_outside();
    var ltr = (version2, range, options) => outside(version2, range, "<", options);
    module.exports = ltr;
  }
});

// node_modules/semver/ranges/intersects.js
var require_intersects = __commonJS({
  "node_modules/semver/ranges/intersects.js"(exports, module) {
    "use strict";
    var Range = require_range();
    var intersects = (r1, r2, options) => {
      r1 = new Range(r1, options);
      r2 = new Range(r2, options);
      return r1.intersects(r2, options);
    };
    module.exports = intersects;
  }
});

// node_modules/semver/ranges/simplify.js
var require_simplify = __commonJS({
  "node_modules/semver/ranges/simplify.js"(exports, module) {
    "use strict";
    var satisfies2 = require_satisfies();
    var compare = require_compare();
    module.exports = (versions, range, options) => {
      const set = [];
      let first = null;
      let prev = null;
      const v = versions.sort((a, b) => compare(a, b, options));
      for (const version2 of v) {
        const included = satisfies2(version2, range, options);
        if (included) {
          prev = version2;
          if (!first) {
            first = version2;
          }
        } else {
          if (prev) {
            set.push([first, prev]);
          }
          prev = null;
          first = null;
        }
      }
      if (first) {
        set.push([first, null]);
      }
      const ranges = [];
      for (const [min, max] of set) {
        if (min === max) {
          ranges.push(min);
        } else if (!max && min === v[0]) {
          ranges.push("*");
        } else if (!max) {
          ranges.push(`>=${min}`);
        } else if (min === v[0]) {
          ranges.push(`<=${max}`);
        } else {
          ranges.push(`${min} - ${max}`);
        }
      }
      const simplified = ranges.join(" || ");
      const original = typeof range.raw === "string" ? range.raw : String(range);
      return simplified.length < original.length ? simplified : range;
    };
  }
});

// node_modules/semver/ranges/subset.js
var require_subset = __commonJS({
  "node_modules/semver/ranges/subset.js"(exports, module) {
    "use strict";
    var Range = require_range();
    var Comparator = require_comparator();
    var { ANY } = Comparator;
    var satisfies2 = require_satisfies();
    var compare = require_compare();
    var subset = (sub, dom, options = {}) => {
      if (sub === dom) {
        return true;
      }
      sub = new Range(sub, options);
      dom = new Range(dom, options);
      let sawNonNull = false;
      OUTER: for (const simpleSub of sub.set) {
        for (const simpleDom of dom.set) {
          const isSub = simpleSubset(simpleSub, simpleDom, options);
          sawNonNull = sawNonNull || isSub !== null;
          if (isSub) {
            continue OUTER;
          }
        }
        if (sawNonNull) {
          return false;
        }
      }
      return true;
    };
    var minimumVersionWithPreRelease = [new Comparator(">=0.0.0-0")];
    var minimumVersion = [new Comparator(">=0.0.0")];
    var simpleSubset = (sub, dom, options) => {
      if (sub === dom) {
        return true;
      }
      if (sub.length === 1 && sub[0].semver === ANY) {
        if (dom.length === 1 && dom[0].semver === ANY) {
          return true;
        } else if (options.includePrerelease) {
          sub = minimumVersionWithPreRelease;
        } else {
          sub = minimumVersion;
        }
      }
      if (dom.length === 1 && dom[0].semver === ANY) {
        if (options.includePrerelease) {
          return true;
        } else {
          dom = minimumVersion;
        }
      }
      const eqSet = /* @__PURE__ */ new Set();
      let gt, lt;
      for (const c2 of sub) {
        if (c2.operator === ">" || c2.operator === ">=") {
          gt = higherGT(gt, c2, options);
        } else if (c2.operator === "<" || c2.operator === "<=") {
          lt = lowerLT(lt, c2, options);
        } else {
          eqSet.add(c2.semver);
        }
      }
      if (eqSet.size > 1) {
        return null;
      }
      let gtltComp;
      if (gt && lt) {
        gtltComp = compare(gt.semver, lt.semver, options);
        if (gtltComp > 0) {
          return null;
        } else if (gtltComp === 0 && (gt.operator !== ">=" || lt.operator !== "<=")) {
          return null;
        }
      }
      for (const eq of eqSet) {
        if (gt && !satisfies2(eq, String(gt), options)) {
          return null;
        }
        if (lt && !satisfies2(eq, String(lt), options)) {
          return null;
        }
        for (const c2 of dom) {
          if (!satisfies2(eq, String(c2), options)) {
            return false;
          }
        }
        return true;
      }
      let higher, lower;
      let hasDomLT, hasDomGT;
      let needDomLTPre = lt && !options.includePrerelease && lt.semver.prerelease.length ? lt.semver : false;
      let needDomGTPre = gt && !options.includePrerelease && gt.semver.prerelease.length ? gt.semver : false;
      if (needDomLTPre && needDomLTPre.prerelease.length === 1 && lt.operator === "<" && needDomLTPre.prerelease[0] === 0) {
        needDomLTPre = false;
      }
      for (const c2 of dom) {
        hasDomGT = hasDomGT || c2.operator === ">" || c2.operator === ">=";
        hasDomLT = hasDomLT || c2.operator === "<" || c2.operator === "<=";
        if (gt) {
          if (needDomGTPre) {
            if (c2.semver.prerelease && c2.semver.prerelease.length && c2.semver.major === needDomGTPre.major && c2.semver.minor === needDomGTPre.minor && c2.semver.patch === needDomGTPre.patch) {
              needDomGTPre = false;
            }
          }
          if (c2.operator === ">" || c2.operator === ">=") {
            higher = higherGT(gt, c2, options);
            if (higher === c2 && higher !== gt) {
              return false;
            }
          } else if (gt.operator === ">=" && !c2.test(gt.semver)) {
            return false;
          }
        }
        if (lt) {
          if (needDomLTPre) {
            if (c2.semver.prerelease && c2.semver.prerelease.length && c2.semver.major === needDomLTPre.major && c2.semver.minor === needDomLTPre.minor && c2.semver.patch === needDomLTPre.patch) {
              needDomLTPre = false;
            }
          }
          if (c2.operator === "<" || c2.operator === "<=") {
            lower = lowerLT(lt, c2, options);
            if (lower === c2 && lower !== lt) {
              return false;
            }
          } else if (lt.operator === "<=" && !c2.test(lt.semver)) {
            return false;
          }
        }
        if (!c2.operator && (lt || gt) && gtltComp !== 0) {
          return false;
        }
      }
      if (gt && hasDomLT && !lt && gtltComp !== 0) {
        return false;
      }
      if (lt && hasDomGT && !gt && gtltComp !== 0) {
        return false;
      }
      if (needDomGTPre || needDomLTPre) {
        return false;
      }
      return true;
    };
    var higherGT = (a, b, options) => {
      if (!a) {
        return b;
      }
      const comp = compare(a.semver, b.semver, options);
      return comp > 0 ? a : comp < 0 ? b : b.operator === ">" && a.operator === ">=" ? b : a;
    };
    var lowerLT = (a, b, options) => {
      if (!a) {
        return b;
      }
      const comp = compare(a.semver, b.semver, options);
      return comp < 0 ? a : comp > 0 ? b : b.operator === "<" && a.operator === "<=" ? b : a;
    };
    module.exports = subset;
  }
});

// node_modules/semver/index.js
var require_semver2 = __commonJS({
  "node_modules/semver/index.js"(exports, module) {
    "use strict";
    var internalRe = require_re();
    var constants = require_constants();
    var SemVer = require_semver();
    var identifiers = require_identifiers();
    var parse3 = require_parse();
    var valid = require_valid();
    var clean3 = require_clean();
    var inc = require_inc();
    var diff = require_diff();
    var major2 = require_major();
    var minor = require_minor();
    var patch = require_patch();
    var prerelease = require_prerelease();
    var compare = require_compare();
    var rcompare = require_rcompare();
    var compareLoose = require_compare_loose();
    var compareBuild = require_compare_build();
    var sort = require_sort();
    var rsort = require_rsort();
    var gt = require_gt();
    var lt = require_lt();
    var eq = require_eq();
    var neq = require_neq();
    var gte = require_gte();
    var lte = require_lte();
    var cmp = require_cmp();
    var coerce = require_coerce();
    var truncate = require_truncate();
    var Comparator = require_comparator();
    var Range = require_range();
    var satisfies2 = require_satisfies();
    var toComparators = require_to_comparators();
    var maxSatisfying = require_max_satisfying();
    var minSatisfying = require_min_satisfying();
    var minVersion = require_min_version();
    var validRange = require_valid2();
    var outside = require_outside();
    var gtr = require_gtr();
    var ltr = require_ltr();
    var intersects = require_intersects();
    var simplifyRange = require_simplify();
    var subset = require_subset();
    module.exports = {
      parse: parse3,
      valid,
      clean: clean3,
      inc,
      diff,
      major: major2,
      minor,
      patch,
      prerelease,
      compare,
      rcompare,
      compareLoose,
      compareBuild,
      sort,
      rsort,
      gt,
      lt,
      eq,
      neq,
      gte,
      lte,
      cmp,
      coerce,
      truncate,
      Comparator,
      Range,
      satisfies: satisfies2,
      toComparators,
      maxSatisfying,
      minSatisfying,
      minVersion,
      validRange,
      outside,
      gtr,
      ltr,
      intersects,
      simplifyRange,
      subset,
      SemVer,
      re: internalRe.re,
      src: internalRe.src,
      tokens: internalRe.t,
      SEMVER_SPEC_VERSION: constants.SEMVER_SPEC_VERSION,
      RELEASE_TYPES: constants.RELEASE_TYPES,
      compareIdentifiers: identifiers.compareIdentifiers,
      rcompareIdentifiers: identifiers.rcompareIdentifiers
    };
  }
});

// src/version.ts
function clean(v) {
  const m = /(\d+)(?:\.(\d+))?(?:\.(\d+))?/.exec(v);
  return m ? `${+m[1]}.${+(m[2] ?? 0)}.${+(m[3] ?? 0)}` : null;
}
function pep440(s) {
  return s.split("||").map(
    (alt) => alt.split(",").map((p) => p.trim()).filter(Boolean).map((p) => {
      const m = /^(~=|===?|!=|>=|<=|>|<|\^|~)?\s*(.+)$/.exec(p);
      if (!m) return "*";
      const [, op, raw] = m, v = raw.replace(/\.\*$/, ""), c2 = clean(v);
      if (!c2) return "*";
      const n2 = parts(v);
      if (op === "~=") return n2 >= 3 ? `>=${c2} <${c2.split(".")[0]}.${+c2.split(".")[1] + 1}.0` : `>=${c2} <${+c2.split(".")[0] + 1}.0.0`;
      if (op === "^") return `^${v}`;
      if (op === "~") return `~${v}`;
      if (op === "!=") return "";
      if (op === "==" || op === "===") return raw.endsWith(".*") || n2 < 3 ? `~${v}` : c2;
      return op ? `${op}${c2}` : n2 < 3 ? `~${v}` : c2;
    }).filter(Boolean).join(" ") || "*"
  ).join(" || ");
}
function gem(s) {
  return s.split(",").map((p) => {
    const m = /^\s*(~>|>=|<=|=|>|<)?\s*([\d.]+)/.exec(p);
    if (!m) return "*";
    const c2 = clean(m[2]);
    if (m[1] === "~>") return parts(m[2]) >= 3 ? `~${c2}` : `>=${c2} <${+c2.split(".")[0] + 1}.0.0`;
    return m[1] ? `${m[1]}${c2}` : m[2];
  }).join(" ");
}
function pin(s) {
  const v = s.trim().replace(/^[a-z-]*?v?(?=\d)/i, ""), c2 = clean(v);
  if (!c2) return "*";
  const n2 = parts(v);
  return n2 >= 3 ? `~${c2}` : n2 === 2 ? `~${v.match(/\d+\.\d+/)[0]}` : `${+v.match(/\d+/)[0]}.x`;
}
function satisfies(version2, range) {
  const v = clean(version2);
  if (!v) return true;
  try {
    return import_semver.default.validRange(range) ? import_semver.default.satisfies(v, range, { includePrerelease: true }) : true;
  } catch {
    return true;
  }
}
function suggest(range) {
  try {
    const m = import_semver.default.minVersion(range);
    return m ? m.patch ? m.version : m.minor ? `${m.major}.${m.minor}` : String(m.major) : "";
  } catch {
    return "";
  }
}
var import_semver, parts;
var init_version = __esm({
  "src/version.ts"() {
    "use strict";
    import_semver = __toESM(require_semver2(), 1);
    parts = (v) => (/\d+(?:\.\d+)*/.exec(v)?.[0] ?? "").split(".").length;
  }
});

// src/deps.ts
import fs4 from "node:fs";
import os3 from "node:os";
import path4 from "node:path";
function manager(p, dir) {
  const pin2 = /^(npm|pnpm|yarn|bun)@/.exec((p.json(inDir(dir, "package.json"))?.packageManager ?? "") || "")?.[1], lock = p.up(dir, ...Object.keys(LOCKS)), base = lock ? lock.slice(lock.lastIndexOf("/") + 1) : "";
  return { pm: pin2 ?? LOCKS[base] ?? "npm", lock, root: lock ? dirOf(lock) : dir };
}
function natives(nm) {
  const out = [], scopes = [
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
    "@rolldown"
  ];
  const look = (base) => {
    for (const s of scopes)
      for (const n2 of list(path4.join(base, s)))
        if (PLATFORM.test(n2)) {
          const j = json(path4.join(base, s, n2, "package.json"));
          if (j?.os) out.push({ name: `${s}/${n2}`, os: j.os, cpu: j.cpu, libc: j.libc });
        }
    for (const n2 of list(base))
      if (/^(lightningcss|turbo|esbuild|sass-embedded)-/.test(n2) && PLATFORM.test(n2)) {
        const j = json(path4.join(base, n2, "package.json"));
        if (j?.os) out.push({ name: n2, os: j.os, cpu: j.cpu, libc: j.libc });
      }
  };
  look(nm);
  look(path4.join(nm, ".pnpm", "node_modules"));
  return out;
}
function checkNode(p) {
  const out = [], roots = /* @__PURE__ */ new Map(), tops = [
    ...new Set(
      p.named("package.json", "pnpm-workspace.yaml").filter((f2) => !isSide(f2)).map(dirOf)
    )
  ].map((dir) => ({ dir, has: members(p, dir) }));
  for (const f2 of p.named("package.json")) {
    if (isSide(f2)) continue;
    const j = p.json(f2);
    if (!j) {
      out.push({
        id: "node.json",
        level: "problem",
        scope: "repo",
        title: `${f2} isn't valid JSON`,
        where: f2,
        fix: { text: "Open the file and correct the syntax. A missing or extra comma is the usual cause." }
      });
      continue;
    }
    const d = dirOf(f2), top = tops.find((t) => t.dir !== d && t.has(d));
    if (top) {
      roots.set(top.dir, [...roots.get(top.dir) ?? [], f2]);
      continue;
    }
    const m = manager(p, d), own = p.json(inDir(m.root, "package.json")) ? m.root : dirOf(f2);
    roots.set(own, [...roots.get(own) ?? [], f2]);
  }
  if (roots.has("") && (p.json("package.json")?.workspaces || p.has("pnpm-workspace.yaml"))) {
    for (const k of [...roots.keys()])
      if (k && !manager(p, k).lock) {
        roots.get("").push(...roots.get(k));
        roots.delete(k);
      }
  }
  for (const [dir, files] of roots) {
    const pkg = p.json(inDir(dir, "package.json")), { pm, lock } = manager(p, dir), cwd = p.abs(dir || "."), nm = path4.join(cwd, "node_modules"), at = dir ? ` in ${dir}` : "", cmd = installCommand(pm, !!lock), key = (s) => `node.${s}${dir ? `:${dir}` : ""}`;
    const locks = Object.keys(LOCKS).filter((l) => p.has(inDir(dir, l))), kinds = [...new Set(locks.map((l) => LOCKS[l]))];
    if (kinds.length > 1)
      out.push({
        id: key("locks"),
        level: "warning",
        scope: "repo",
        title: `Lockfiles from ${kinds.length} package managers${at}`,
        detail: `${locks.join(", ")}. People get different dependency versions depending on which tool they use.`,
        where: inDir(dir, locks[0]),
        fix: { text: `Keep the one your team uses${pkg?.packageManager ? ` (${pm})` : ""} and delete the others.` }
      });
    const deps = files.reduce((n2, f2) => {
      const j = p.json(f2);
      return n2 + Object.keys({ ...j?.dependencies, ...j?.devDependencies }).length;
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
        fix: { text: "Commit the lockfile that your package manager creates." }
      });
    const lf = inDir(dir, "package-lock.json"), L = p.has(lf) ? json(p.abs(lf)) : null;
    if (p.has(lf) && !L)
      out.push({
        id: key("lockjson"),
        level: "problem",
        scope: "repo",
        title: `${lf} is damaged`,
        detail: /^<{7} /m.test(p.text(lf) ?? "") ? "It still contains Git merge conflict markers." : "It isn't valid JSON.",
        where: lf,
        fix: { text: "npm install --package-lock-only", command: ["npm", "install", "--package-lock-only"], cwd }
      });
    if (L?.packages?.[""] && pkg && pm === "npm") {
      const r = L.packages[""], diff = [];
      for (const k of ["dependencies", "devDependencies", "optionalDependencies"]) {
        const a = pkg[k] ?? {}, b = r[k] ?? {};
        for (const n2 of /* @__PURE__ */ new Set([...Object.keys(a), ...Object.keys(b)]))
          if (a[n2] !== b[n2] && !(k === "dependencies" && pkg.optionalDependencies?.[n2])) diff.push(n2);
      }
      if (diff.length)
        out.push({
          id: key("lockdrift"),
          level: "problem",
          scope: "repo",
          title: `package.json and package-lock.json disagree${at}`,
          detail: `${diff.slice(0, 5).join(", ")}${diff.length > 5 ? ` and ${diff.length - 5} more` : ""}. "npm ci" fails until they match.`,
          where: lf,
          fix: { text: "npm install, then commit package-lock.json", command: ["npm", "install"], cwd }
        });
    }
    const pnp = exists(path4.join(cwd, ".pnp.cjs"));
    if (!isDir(nm) && !pnp) {
      out.push({
        id: key("missing"),
        level: "problem",
        scope: "machine",
        title: `Packages aren't installed${at}`,
        where: inDir(dir, "package.json"),
        fix: { text: cmd.join(" "), command: cmd, cwd, safe: true },
        data: { pm }
      });
      continue;
    }
    if (pnp) continue;
    let good = true;
    const nat = natives(nm), foreign = nat.filter((n2) => !fits(n2, n2.name)), mine = nat.filter((n2) => fits(n2, n2.name)), family = (n2) => n2.split(PLATFORM)[0];
    const broken = foreign.filter((f2) => !mine.some((m) => family(m.name) === family(f2.name)));
    if (broken.length) {
      const w = PLATFORM.exec(broken[0].name)?.[1] ?? "", other = broken[0].os?.[0] !== process.platform;
      good = false;
      out.push({
        id: key("platform"),
        level: "problem",
        scope: "machine",
        title: other ? `node_modules was installed on ${WORD[w] ?? w}, not on this system${at}` : `node_modules was installed for another processor or Linux type${at}`,
        detail: `Found ${broken.slice(0, 3).map((b) => b.name).join(", ")}. This happens when the folder is copied, shared with Docker, or used from both Windows and WSL.`,
        where: inDir(dir, "node_modules"),
        fix: { text: `Delete node_modules, then run: ${cmd.join(" ")}`, command: cmd, cwd }
      });
    }
    if (L?.packages && pm === "npm") {
      const inner = json(path4.join(nm, ".package-lock.json"));
      if (inner?.packages) {
        const miss = [], wrong = [], optional = [];
        for (const [k, v] of Object.entries(L.packages)) {
          if (!k || !k.includes("node_modules/") || v.link || !fits(v, k)) continue;
          const h = inner.packages[k], n2 = k.slice(k.lastIndexOf("node_modules/") + 13);
          if (!h) {
            if (v.optional) {
              if (v.os?.length) optional.push(n2);
            } else if (!v.dev || !process.env.NODE_ENV || process.env.NODE_ENV !== "production") miss.push(n2);
          } else if (h.version !== v.version) wrong.push(`${n2} (${h.version}, should be ${v.version})`);
        }
        if (miss.length + wrong.length) {
          good = false;
          out.push({
            id: key("stale"),
            level: "problem",
            scope: "machine",
            title: `Installed packages are out of date${at}`,
            detail: [
              miss.length ? `${miss.length} missing: ${miss.slice(0, 4).join(", ")}${miss.length > 4 ? "\u2026" : ""}` : "",
              wrong.length ? `${wrong.length} in another version: ${wrong.slice(0, 3).join(", ")}${wrong.length > 3 ? "\u2026" : ""}` : ""
            ].filter(Boolean).join(". "),
            where: lf,
            fix: { text: cmd.join(" "), command: cmd, cwd, safe: true }
          });
        }
        const lost = optional.filter((n2) => PLATFORM.test(n2) && !exists(path4.join(nm, n2)));
        if (lost.length && !miss.length && !broken.length) {
          good = false;
          out.push({
            id: key("optional"),
            level: "problem",
            scope: "machine",
            title: `npm skipped a package that this system needs${at}`,
            detail: `${lost.slice(0, 3).join(", ")}. This is a known npm bug with optional packages. It shows up later as "Cannot find module @rollup/rollup-\u2026" or similar.`,
            where: lf,
            fix: { text: `Delete node_modules, then run: ${cmd.join(" ")}`, command: cmd, cwd }
          });
        }
      }
      const fam = /* @__PURE__ */ new Map();
      for (const [k, v] of Object.entries(L.packages))
        if (v.os?.length && PLATFORM.test(k)) {
          const f2 = family(k.slice(k.lastIndexOf("node_modules/") + 13));
          if (!/wasm|android|freebsd/.test(k))
            fam.set(f2, (fam.get(f2) ?? false) || v.os.includes(process.platform) && (!v.cpu || v.cpu.includes(process.arch)));
        }
      const gone = [...fam].filter(([f2, ok]) => !ok && /^(@rollup|@esbuild|@swc|@next|@tailwindcss|lightningcss|@biomejs|@rolldown|@parcel)/.test(f2)).map(([f2]) => f2.replace(/[-/]$/, ""));
      if (gone.length && ["win32", "darwin", "linux"].includes(process.platform)) {
        good = false;
        out.push({
          id: key("lockplatform"),
          level: "problem",
          scope: "repo",
          title: `The lockfile has no ${WORD[process.platform]} version of ${gone[0]}${at}`,
          detail: `It was created on another system by an npm version with a bug. Installing here leaves ${gone.slice(0, 3).join(", ")} without the file it needs.`,
          where: lf,
          fix: { text: "Delete node_modules and package-lock.json, run npm install, and commit the new lockfile." }
        });
      }
    } else if (pm === "pnpm" && lock) {
      const a = read(path4.join(nm, ".pnpm", "lock.yaml"), 6e7), b = read(p.abs(lock), 6e7);
      if (a !== null && b !== null && a.replace(/\r/g, "") !== b.replace(/\r/g, "")) {
        good = false;
        out.push({
          id: key("stale"),
          level: "problem",
          scope: "machine",
          title: `Installed packages are out of date${at}`,
          detail: "pnpm-lock.yaml has changed since the last install.",
          where: lock,
          fix: { text: cmd.join(" "), command: cmd, cwd, safe: true }
        });
      } else if (a === null && !exists(path4.join(nm, ".modules.yaml"))) {
        good = false;
        out.push({
          id: key("othertool"),
          level: "problem",
          scope: "machine",
          title: `node_modules wasn't installed with pnpm${at}`,
          detail: "The project uses pnpm, but another package manager filled the folder.",
          where: lock,
          fix: { text: "Delete node_modules, then run: pnpm install", command: ["pnpm", "install"], cwd }
        });
      }
    }
    if (good) {
      const miss = [], wrong = [];
      for (const f2 of files) {
        const j = p.json(f2), d = p.abs(dirOf(f2) || ".");
        for (const [n2, r] of Object.entries({ ...j.devDependencies, ...j.dependencies })) {
          let at2 = null;
          for (let x = d; ; x = path4.dirname(x)) {
            if (exists(path4.join(x, "node_modules", n2, "package.json"))) {
              at2 = path4.join(x, "node_modules", n2);
              break;
            }
            if (x === p.root || path4.dirname(x) === x) break;
          }
          if (!at2) {
            if (!j.optionalDependencies?.[n2]) miss.push(n2);
            continue;
          }
          const v = json(path4.join(at2, "package.json"))?.version;
          if (v && import_semver2.default.validRange(r) && import_semver2.default.valid(v) && !import_semver2.default.satisfies(v, r, { includePrerelease: true }))
            wrong.push(`${n2} is ${v}, needs ${r}`);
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
            wrong.slice(0, 3).join(", ")
          ].filter(Boolean).join(". "),
          where: inDir(dir, "package.json"),
          fix: { text: cmd.join(" "), command: cmd, cwd, safe: true }
        });
      }
    }
    if (good) out.push({ id: key("ok"), level: "ok", scope: "machine", title: `Packages are installed${at}`, detail: pm });
    const alldeps = Object.assign(
      {},
      ...files.map((f2) => {
        const j = p.json(f2);
        return { ...j?.dependencies, ...j?.devDependencies };
      })
    );
    if (alldeps["@prisma/client"] && good) {
      const schema = p.named("schema.prisma").find((f2) => !isSide(f2)), custom = schema && /output\s*=/.test(p.text(schema) ?? "");
      if (schema && !custom && isDir(path4.join(nm, "@prisma", "client")) && !exists(path4.join(nm, ".prisma", "client", "schema.prisma")) && !isDir(path4.join(nm, ".pnpm")))
        out.push({
          id: key("prisma"),
          level: "problem",
          scope: "machine",
          title: "The Prisma client hasn't been generated",
          where: schema,
          fix: { text: "npx prisma generate", command: ["npx", "prisma", "generate"], cwd, safe: true }
        });
    }
    if (alldeps["@playwright/test"] || alldeps.playwright) {
      const c2 = process.env.PLAYWRIGHT_BROWSERS_PATH ?? (MAC ? path4.join(os3.homedir(), "Library/Caches/ms-playwright") : WIN ? path4.join(process.env.LOCALAPPDATA ?? "", "ms-playwright") : path4.join(os3.homedir(), ".cache/ms-playwright"));
      if (c2 !== "0" && !list(c2).some((x) => /^(chromium|firefox|webkit)/.test(x)))
        out.push({
          id: key("playwright"),
          level: "warning",
          scope: "machine",
          title: "Playwright's browsers aren't downloaded",
          detail: "Browser tests will fail until they are.",
          where: inDir(dir, "package.json"),
          fix: { text: "npx playwright install", command: ["npx", "playwright", "install"], cwd }
        });
    }
    const native = ["node-gyp", "better-sqlite3", "bcrypt", "canvas", "node-sass", "sqlite3", "serialport", "robotjs"].filter(
      (n2) => alldeps[n2]
    );
    if (native.length && !good && !WIN && !which("make"))
      out.push({
        id: key("compiler"),
        level: "warning",
        scope: "machine",
        title: `${native[0]} may need a compiler, and "make" isn't installed`,
        where: inDir(dir, "package.json"),
        fix: { text: MAC ? "xcode-select --install" : howTo("gcc") }
      });
  }
  return out;
}
function requirement(l) {
  const t = l.replace(/(^|\s)#.*/, "").trim();
  if (!t || /^(-|https?:|git\+|\.|\/)/.test(t) || / @ /.test(t)) return null;
  const [spec, mark] = t.split(";");
  if (mark && !applies(mark)) return null;
  const m = /^([A-Za-z0-9][\w.-]*)\s*(?:\[[^\]]*\])?\s*\(?([^)]*)\)?$/.exec(spec.split(/\s--/)[0].trim());
  return m ? { name: norm(m[1]), range: m[2].trim() ? pep440(m[2]) : "*" } : null;
}
function applies(m) {
  const me = {
    sys_platform: process.platform === "win32" ? "win32" : process.platform,
    platform_system: WIN ? "Windows" : MAC ? "Darwin" : "Linux",
    os_name: WIN ? "nt" : "posix"
  };
  if (/python_version|extra|implementation|platform_machine|python_full/.test(m))
    return /extra/.test(m) ? false : !/python_(full_)?version\s*</.test(m);
  const one = (s) => {
    const x = /(\w+)\s*(==|!=)\s*["']([^"']+)/.exec(s);
    return !x || !(x[1] in me) ? true : x[2] === "==" ? me[x[1]] === x[3] : me[x[1]] !== x[3];
  };
  return m.split(/\bor\b/).some((a) => a.split(/\band\b/).every(one));
}
function venvOf(p, dir) {
  const act = process.env.VIRTUAL_ENV;
  for (const d of [.../* @__PURE__ */ new Set([dir, ""])])
    for (const n2 of [".venv", "venv", "env", ".env"])
      if (exists(path4.join(p.abs(d || "."), n2, "pyvenv.cfg"))) return path4.join(p.abs(d || "."), n2);
  return act && exists(path4.join(act, "pyvenv.cfg")) ? act : null;
}
function pyInstalled(venv) {
  const s = sitePackages(venv), m = /* @__PURE__ */ new Map();
  if (s)
    for (const n2 of list(s)) {
      const d = /^(.+?)-([^-]+)\.(dist|egg)-info$/.exec(n2);
      if (d) m.set(norm(d[1]), d[2]);
    }
  return m;
}
function pyNeeds(p, f2, seen2 = /* @__PURE__ */ new Set()) {
  if (seen2.has(f2)) return [];
  seen2.add(f2);
  if (f2.endsWith("pyproject.toml")) {
    const t = p.toml(f2), a = t?.project?.dependencies ?? [], b = t?.tool?.poetry?.dependencies ?? {};
    return [
      ...a.filter((x) => typeof x === "string").map(requirement).filter((x) => !!x),
      ...Object.entries(b).filter(([k, v]) => k !== "python" && !v?.optional).map(([k, v]) => ({
        name: norm(k),
        range: typeof v === "string" ? pep440(v) : typeof v?.version === "string" ? pep440(v.version) : "*"
      }))
    ];
  }
  const out = [];
  for (const l of (p.text(f2) ?? "").replace(/\\\r?\n/g, " ").split(/\r?\n/)) {
    const r = /^\s*(?:-r|--requirement)[ =]+(\S+)/.exec(l);
    if (r) out.push(...pyNeeds(p, path4.posix.normalize(inDir(dirOf(f2), r[1])), seen2));
    else {
      const q = requirement(l);
      if (q) out.push(q);
    }
  }
  return out;
}
function checkPython(p) {
  const out = [], dirs = /* @__PURE__ */ new Map();
  for (const f2 of p.named("requirements.txt", "pyproject.toml", "Pipfile")) {
    const d = dirOf(f2);
    if (!isSide(f2) && !dirs.has(d)) dirs.set(d, p.has(inDir(d, "requirements.txt")) ? inDir(d, "requirements.txt") : f2);
  }
  for (const [dir, f2] of dirs) {
    if (dir && !p.has(inDir(dir, "uv.lock")) && p.up(dirOf(dir), "uv.lock") && dirs.has(dirOf(p.up(dirOf(dir), "uv.lock")))) continue;
    const want = f2.endsWith("Pipfile") ? [] : pyNeeds(p, f2), at = dir ? ` in ${dir}` : "", key = (s) => `python.${s}${dir ? `:${dir}` : ""}`, cwd = p.abs(dir || "."), uv = p.has(inDir(dir, "uv.lock")), poetry = p.has(inDir(dir, "poetry.lock")), pipenv = f2.endsWith("Pipfile"), tool = uv ? "uv" : poetry ? "poetry" : pipenv ? "pipenv" : null;
    if (f2.endsWith("pyproject.toml") && !want.length && !tool) continue;
    if (tool && !which(tool))
      out.push({
        id: key("tool"),
        level: "problem",
        scope: "machine",
        title: `The project uses ${tool}, which isn't installed`,
        where: uv ? inDir(dir, "uv.lock") : poetry ? inDir(dir, "poetry.lock") : f2,
        fix: { text: tool === "uv" && howTo("uv") || `pipx install ${tool}` }
      });
    const venv = venvOf(p, dir), rel = venv ? path4.relative(p.root, venv) || venv : "", inst = tool === "uv" ? ["uv", "sync"] : tool ? [tool, "install"] : [], bin = (v, n2) => WIN ? path4.join(v, "Scripts", n2 + ".exe") : path4.join(v, "bin", n2);
    if (!venv) {
      if (tool === "poetry" || tool === "pipenv") continue;
      const py = WIN ? "py" : "python3", name = "virtual environment";
      out.push({
        id: key("venv"),
        level: "problem",
        scope: "machine",
        title: `There is no ${name} yet${at}`,
        detail: want.length ? `${want.length === 1 ? "1 package" : `${want.length} packages`} from ${f2} ${want.length === 1 ? "needs" : "need"} a place to be installed.` : void 0,
        where: f2,
        fix: tool ? { text: inst.join(" "), command: inst, cwd, safe: true } : { text: `${py} -m venv .venv`, command: [py, "-m", "venv", ".venv"], cwd, safe: true }
      });
      continue;
    }
    const cfg = read(path4.join(venv, "pyvenv.cfg")) ?? "", home = /^home\s*=\s*(.+)$/m.exec(cfg)?.[1].trim(), ver = /^version(?:_info)?\s*=\s*(\d+\.\d+(?:\.\d+)?)/m.exec(cfg)?.[1], python = bin(venv, "python"), dead = (() => {
      try {
        fs4.realpathSync(python);
        return false;
      } catch {
        return true;
      }
    })();
    if (dead || home && !exists(home)) {
      out.push({
        id: key("deadvenv"),
        level: "problem",
        scope: "machine",
        title: `The virtual environment ${rel} is broken`,
        detail: `It points to a Python that is no longer there${home ? ` (${home})` : ""}. This happens after a Python upgrade, or when the folder is copied from another computer.`,
        where: rel,
        fix: { text: `Delete ${rel}, then run: ${tool ? inst.join(" ") : `${WIN ? "py" : "python3"} -m venv ${path4.basename(venv)}`}` }
      });
      continue;
    }
    const req = p.toml(inDir(dir, "pyproject.toml"))?.project?.["requires-python"];
    if (ver && typeof req === "string" && !satisfies(ver, pep440(req)))
      out.push({
        id: key("venvversion"),
        level: "problem",
        scope: "machine",
        title: `The virtual environment uses Python ${ver}, but the project needs ${req}`,
        where: rel,
        fix: { text: `Delete ${rel} and create it again with a matching Python.` }
      });
    const have = pyInstalled(venv), miss = want.filter((w) => !have.has(w.name)), wrong = want.filter((w) => have.has(w.name) && clean(have.get(w.name)) && !satisfies(have.get(w.name), w.range));
    if (miss.length || wrong.length) {
      const cmd = tool ? inst : [python, "-m", "pip", "install", ...f2.endsWith(".txt") ? ["-r", path4.basename(f2)] : ["-e", "."]];
      out.push({
        id: key("packages"),
        level: "problem",
        scope: "machine",
        title: `${miss.length + wrong.length} Python packages are missing or in the wrong version${at}`,
        detail: [
          miss.length ? `Missing: ${miss.slice(0, 5).map((m) => m.name).join(", ")}${miss.length > 5 ? ` and ${miss.length - 5} more` : ""}` : "",
          wrong.slice(0, 3).map((w) => `${w.name} is ${have.get(w.name)}, needs ${w.range}`).join(", ")
        ].filter(Boolean).join(". "),
        where: f2,
        fix: {
          text: tool ? cmd.join(" ") : `${path4.join(rel, WIN ? "Scripts\\python" : "bin/python")} -m pip install ${cmd.slice(4).join(" ")}`,
          command: cmd,
          cwd,
          safe: true
        }
      });
      const lib = {
        psycopg2: ["pg_config", "Or use psycopg2-binary, which needs no compiler."],
        mysqlclient: ["mysql_config", ""],
        pygraphviz: ["dot", ""],
        pyaudio: ["", ""]
      };
      for (const m of miss) {
        const l = lib[m.name];
        if (l?.[0] && !which(l[0]) && !WIN)
          out.push({
            id: `python.lib.${m.name}`,
            level: "warning",
            scope: "machine",
            title: `${m.name} will fail to install, because "${l[0]}" is missing`,
            detail: l[1] || void 0,
            where: f2,
            fix: { text: howTo(l[0]) }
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
        fix: { text: WIN ? `${rel}\\Scripts\\activate` : `source ${rel}/bin/activate` }
      });
  }
  return out;
}
function checkOthers(p) {
  const out = [];
  for (const f2 of p.named("composer.json")) {
    if (isSide(f2)) continue;
    const dir = dirOf(f2), j = p.json(f2), cwd = p.abs(dir || ".");
    if (!j?.require) continue;
    if (!which("composer"))
      out.push({
        id: "php.composer",
        level: "problem",
        scope: "machine",
        title: "Composer isn't installed",
        where: f2,
        fix: { text: howTo("composer") }
      });
    if (!exists(path4.join(cwd, "vendor", "autoload.php")))
      out.push({
        id: `php.missing${dir && ":" + dir}`,
        level: "problem",
        scope: "machine",
        title: `PHP packages aren't installed${dir && ` in ${dir}`}`,
        where: f2,
        fix: { text: "composer install", command: ["composer", "install"], cwd, safe: true }
      });
    else {
      const lock = json(path4.join(cwd, "composer.lock")), inst = json(path4.join(cwd, "vendor/composer/installed.json")), have = new Map((inst?.packages ?? inst ?? []).map((x) => [x.name, x.version])), off = (lock?.packages ?? []).filter((x) => have.get(x.name) !== x.version);
      if (lock && inst && off.length)
        out.push({
          id: `php.stale${dir && ":" + dir}`,
          level: "problem",
          scope: "machine",
          title: "PHP packages are out of date",
          detail: off.slice(0, 4).map((x) => `${x.name} should be ${x.version}`).join(", "),
          where: inDir(dir, "composer.lock"),
          fix: { text: "composer install", command: ["composer", "install"], cwd, safe: true }
        });
      else out.push({ id: "php.ok", level: "ok", scope: "machine", title: "PHP packages are installed" });
    }
  }
  for (const f2 of p.named("Gemfile")) {
    if (isSide(f2)) continue;
    const dir = dirOf(f2), lock = p.text(inDir(dir, "Gemfile.lock")), b = lock && /BUNDLED WITH\s+(\d+)/.exec(lock)?.[1];
    if (!which("bundle"))
      out.push({
        id: "ruby.bundler",
        level: "problem",
        scope: "machine",
        title: "Bundler isn't installed",
        where: f2,
        fix: { text: `gem install bundler${b ? ` -v ${b}` : ""}` }
      });
    if (lock && !new RegExp(`PLATFORMS[\\s\\S]*?^\\s+(ruby|${WIN ? "x64-mingw|x86-mingw" : MAC ? "[\\w]+-darwin" : "[\\w]+-linux"})`, "m").test(
      lock.split("\nDEPENDENCIES")[0]
    ))
      out.push({
        id: "ruby.platform",
        level: "warning",
        scope: "repo",
        title: "Gemfile.lock doesn't list this system",
        detail: "bundle install may refuse to run.",
        where: inDir(dir, "Gemfile.lock"),
        fix: {
          text: `bundle lock --add-platform ${WIN ? "x64-mingw-ucrt" : MAC ? `${process.arch === "arm64" ? "arm64" : "x86_64"}-darwin` : `${process.arch === "arm64" ? "aarch64" : "x86_64"}-linux`}`
        }
      });
  }
  for (const w of p.named("gradlew", "mvnw"))
    if (!WIN && !isSide(w)) {
      try {
        fs4.accessSync(p.abs(w), fs4.constants.X_OK);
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
              fs4.chmodSync(p.abs(w), 493);
              return `${w} can be run now`;
            },
            safe: true
          }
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
      detail: `gradlew can't start without it. It is often left out by a "*.jar" line in .gitignore.`,
      where: gw,
      fix: { text: "gradle wrapper, then: git add -f gradle/wrapper/gradle-wrapper.jar" }
    });
  for (const f2 of p.files.filter((f3) => f3.endsWith(".tf") && !isSide(f3) && !isOps(f3) && !/deploy/.test(f3)).slice(0, 1)) {
    const d = dirOf(f2);
    if (!isDir(p.abs(inDir(d, ".terraform"))))
      out.push({
        id: "terraform.init",
        level: "info",
        scope: "machine",
        title: `Terraform isn't initialized${d && ` in ${d}`}`,
        where: f2,
        fix: { text: "terraform init" }
      });
  }
  return out;
}
var import_semver2, LOCKS, musl, fits, installCommand, PLATFORM, WORD, norm, sitePackages;
var init_deps = __esm({
  "src/deps.ts"() {
    "use strict";
    init_install();
    init_project();
    init_sys();
    init_version();
    import_semver2 = __toESM(require_semver2(), 1);
    LOCKS = {
      "package-lock.json": "npm",
      "npm-shrinkwrap.json": "npm",
      "yarn.lock": "yarn",
      "pnpm-lock.yaml": "pnpm",
      "bun.lockb": "bun",
      "bun.lock": "bun"
    };
    musl = () => LINUX && !process.report?.getReport()?.header?.glibcVersionRuntime;
    fits = (e, name = "") => {
      if (LINUX && /-musl/.test(name) !== musl() && /-(musl|gnu)/.test(name)) return false;
      const ok = (l, v) => !l?.length || (l.some((x) => x.startsWith("!")) ? !l.includes("!" + v) : l.includes(v));
      return ok(e.os, process.platform) && ok(e.cpu, process.arch) && (!e.libc?.length || !LINUX || e.libc.includes(musl() ? "musl" : "glibc"));
    };
    installCommand = (pm, lock) => pm === "npm" ? ["npm", lock ? "ci" : "install"] : [pm, "install"];
    PLATFORM = /(?:^|[-/])(win32|darwin|linux|freebsd|android|windows|macos)(?:-|$)/;
    WORD = {
      win32: "Windows",
      darwin: "macOS",
      linux: "Linux",
      windows: "Windows",
      macos: "macOS",
      freebsd: "FreeBSD",
      android: "Android"
    };
    norm = (n2) => n2.toLowerCase().replace(/[-_.]+/g, "-");
    sitePackages = (venv) => (WIN ? [path4.join(venv, "Lib", "site-packages")] : list(path4.join(venv, "lib")).map((n2) => path4.join(venv, "lib", n2, "site-packages"))).find(isDir) ?? null;
  }
});

// src/env.ts
import fs5 from "node:fs";
import path5 from "node:path";
function homeOf(p, f2) {
  const names = [...LOCAL, ...EXAMPLES];
  for (let d = dirOf(f2); d; d = dirOf(d)) if (names.some((n2) => p.has(inDir(d, n2)) && !isDir(p.abs(inDir(d, n2))))) return d;
  if (names.some((n2) => p.has(n2))) return "";
  for (let d = dirOf(f2); d; d = dirOf(d)) {
    const j = p.json(inDir(d, "package.json"));
    if (j) return /^(apps?|services?|web|server|client|api|backend|frontend)\b/.test(d) && (j.scripts?.start || j.scripts?.dev) ? d : "";
    if (["pyproject.toml", "requirements.txt", "go.mod", "composer.json", "Gemfile", "pom.xml"].some((n2) => p.has(inDir(d, n2)))) return d;
  }
  return "";
}
function envUses(p) {
  const out = [], homes = /* @__PURE__ */ new Map(), home = (f2) => {
    const d = dirOf(f2);
    if (!homes.has(d)) homes.set(d, homeOf(p, f2));
    return homes.get(d);
  }, add = (name, f2, line, required, hard = false) => {
    if (!GIVEN.test(name) && /[A-Z]/.test(name))
      out.push({ name, file: f2, line, required, hard: required && hard, test: isTest(f2), dir: home(f2) });
  };
  for (const f2 of p.files) {
    const rules = RULES.filter((r) => r.ext.test(f2)), schema = /\.(m?[jt]s)$/.test(f2) && /(^|[/.])env(\.\w+)?\.m?[jt]s$|(^|\/)(env|config|environment)\/[^/]+$/i.test(f2), py = f2.endsWith(".py");
    if (!rules.length) continue;
    const t = p.text(f2);
    if (!t || t.length > 15e5 || !(schema || /env|config\(|\$\{|BaseSettings/i.test(t)) || /\.min\.js$/.test(f2)) continue;
    const lines = t.split("\n"), given = /* @__PURE__ */ new Map();
    lines.forEach((l, i) => {
      if (l.length > 3e3 || COMMENT.test(l)) return;
      for (const r of rules) {
        r.re.lastIndex = 0;
        for (let m; m = r.re.exec(l); ) {
          const name = m[0].startsWith("System.") && /fetch_env|get_env/.test(m[0]) ? m[2] : m[1] ?? m[2], after = l.slice(m.index + m[0].length) || " " + (lines[i + 1] ?? "").trim();
          given.set(name, i);
          const next = lines.slice(i, i + 4).join("\n"), guarded = (/if\s*\(?\s*(!|not\b)/.test(l) || /==\s*""|=== undefined|is None|\bif not\b/.test(next)) && /\bthrow\b|process\.exit|\braise\b|\bpanic!?\(|log\.Fatal|sys\.exit|\babort\(/.test(next);
          const v = /(?:const|let|var)\s+(\w+)\s*(?::[^=]+)?=\s*$/.exec(l.slice(0, m.index))?.[1], tested = !!v && new RegExp(`if\\s*\\(!?${v}\\b|\\b${v}\\s*(\\?|&&|\\|\\|)|!${v}\\b`).test(t);
          const need = guarded || !(tested || JS.test(f2) && /[a-z]/.test(name)) && r.need(m, after.trim() ? after : " " + (lines[i + 1] ?? "").trim(), l), top = /^\S/.test(l) || py && /^\s*[A-Z][A-Z0-9_]*\s*=/.test(l);
          add(
            name,
            f2,
            i + 1,
            need,
            /\.prisma$|application[\w-]*\.(ya?ml|properties)$/.test(f2) || /fetch|\benv!|:?\?/.test(m[0]) || top && (guarded || py && /environ\[|\benv\(|\benv\.|config\(/.test(m[0]))
          );
        }
      }
    });
    if (/\.(m?[jt]sx?|cjs|cts)$/.test(f2))
      for (const m of t.matchAll(/(?:const|let|var)\s*\{([^}]{1,1500})\}\s*=\s*(?:process|import\.meta)\.env\b(?!\.)/g))
        for (const part of m[1].split(",")) {
          const n2 = /^\s*([A-Z][A-Z0-9_]*)\s*(?::\s*\w+\s*)?(=)?/.exec(part.replace(/\/\/.*/g, ""));
          if (n2) add(n2[1], f2, t.slice(0, m.index).split("\n").length, !n2[2]);
        }
    if (schema && /\bz\.|\bv\.|envalid|joi/i.test(t))
      lines.forEach((l, i) => {
        const m = /^\s*([A-Z][A-Z0-9_]{2,})\s*:\s*((?:z|v|Joi|str|url|num|port|bool|email|host)\b[\s\S]*)/.exec(l);
        if (m && !COMMENT.test(l)) {
          let body = m[2];
          for (let k = i + 1; k < Math.min(lines.length, i + 8) && !/,\s*$/.test(body); k++) body += lines[k];
          for (let k = out.length - 1; k >= 0 && out[k].file === f2; k--) if (out[k].name === m[1]) out.splice(k, 1);
          add(m[1], f2, i + 1, !/optional|default|nullish|catch\(|fallback/i.test(body), true);
        }
      });
    if (py && /BaseSettings\b/.test(t)) {
      let inside = -1, prefix = "";
      lines.forEach((l, i) => {
        const c2 = /^(\s*)class\s+\w+\([^)]*BaseSettings/.exec(l);
        if (c2) {
          inside = c2[1].length;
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
            f2,
            i + 1,
            !/Optional|None/.test(m[2]) && (!m[4] || /Field\(\s*(\.\.\.|alias|env|\))/.test(m[4]) && !/default/.test(m[4])),
            true
          );
        }
      });
    }
  }
  return out;
}
function parseEnv(text, file = ".env") {
  const vars = /* @__PURE__ */ new Map(), issues = [], lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i], at = i + 1;
    if (!l.trim() || /^\s*#/.test(l)) continue;
    const m = /^\s*(?:export\s+)?([\w.-]+)(\s*)=(\s*)(.*)$/.exec(l);
    if (!m) {
      issues.push({ line: at, text: `This line has no "=" and is ignored: ${l.trim().split(/\s/)[0].slice(0, 30)}\u2026` });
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
      v = v.slice(1, end < 0 ? void 0 : end);
    } else {
      const c2 = v.search(/\s#/);
      if (c2 >= 0) v = v.slice(0, c2);
      v = v.trim();
      if (m[2] || m[3]) issues.push({ line: at, text: `${m[1]} has a space next to "=". Docker and shell scripts read that differently` });
      if (/^[“”‘’]/.test(v)) issues.push({ line: at, text: `${m[1]} uses curly quotes, which become part of the value` });
    }
    if (vars.has(m[1])) issues.push({ line: at, text: `${m[1]} is set twice. Only one of them counts` });
    vars.set(m[1], { name: m[1], value: v, line: at });
  }
  return { file, vars, issues };
}
function envState(p) {
  const cache = /* @__PURE__ */ new Map(), load2 = (f2) => {
    if (!cache.has(f2)) {
      const t = p.text(f2);
      cache.set(f2, t === null || !fs5.statSync(p.abs(f2)).isFile() ? null : parseEnv(t, f2));
    }
    return cache.get(f2);
  };
  const files = (d) => [.../* @__PURE__ */ new Set([d, ""])].flatMap((x) => LOCAL.map((n2) => load2(inDir(x, n2)))).filter((x) => !!x), example = (d) => {
    for (const x of [.../* @__PURE__ */ new Set([d, ""])])
      for (const n2 of EXAMPLES) {
        const e = load2(inDir(x, n2));
        if (e) return e;
      }
    return null;
  };
  const uses = envUses(p), dirs = [
    .../* @__PURE__ */ new Set([
      ...uses.filter((u) => !u.test).map((u) => u.dir),
      ...p.named(...EXAMPLES).filter((f2) => !isSide(f2)).map(dirOf)
    ])
  ];
  const value = (name, d) => {
    if (process.env[name] !== void 0) return process.env[name];
    for (const f2 of files(d).sort((a, b) => LOCAL.indexOf(path5.basename(b.file)) - LOCAL.indexOf(path5.basename(a.file))))
      if (f2.vars.has(name)) return f2.vars.get(name).value;
    if (!files(d).length) {
      for (const x of dirs) for (const f2 of x === d ? [] : files(x)) if (f2.vars.has(name)) return f2.vars.get(name).value;
    }
    return void 0;
  };
  return { uses, dirs, files, example, value };
}
function checkEnv(p, s) {
  const out = [], optional = new Set(p.config.optionalEnv ?? []), list2 = (a, n2 = 6) => a.slice(0, n2).join(", ") + (a.length > n2 ? ` and ${a.length - n2} more` : "");
  for (const dir of s.dirs) {
    const at = dir ? ` in ${dir}` : "", key = (k) => `env.${k}${dir ? `:${dir}` : ""}`, ex = s.example(dir), files = s.files(dir), uses = s.uses.filter((u) => u.dir === dir && !u.test && !optional.has(u.name)), names = [...new Set(uses.map((u) => u.name))], soft = new Set(uses.filter((u) => u.required).map((u) => u.name)), need = /* @__PURE__ */ new Set([...uses.filter((u) => u.hard).map((u) => u.name), ...dir ? [] : p.config.requireEnv ?? []]);
    const own = ex && dirOf(ex.file) === dir, target = inDir(dir, ".env"), wanted = [.../* @__PURE__ */ new Set([...need, ...[...soft].filter((n2) => ex?.vars.has(n2))])];
    if (own && !files.length && wanted.some((n2) => s.value(n2, dir) === void 0 || !need.size))
      out.push({
        id: key("file"),
        level: need.size ? "problem" : "warning",
        scope: "machine",
        title: `There is no .env file${at}`,
        detail: `${path5.basename(ex.file)} lists ${ex.vars.size} settings. ${need.size ? `The program stops without ${list2([...need], 4)}.` : `Parts of the program need ${list2(wanted, 4)}.`}`,
        where: ex.file,
        fix: copy(p, ex.file, target)
      });
    else if (own && !files.length)
      out.push({
        id: key("file"),
        level: "info",
        scope: "machine",
        title: `There is no .env file${at}`,
        detail: `${path5.basename(ex.file)} lists ${ex.vars.size} settings. The code seems to have a fallback for all of them.`,
        where: ex.file,
        fix: copy(p, ex.file, target)
      });
    const missing = [], blank = [], first = (n2) => {
      const u = uses.find((x) => x.name === n2 && x.hard) ?? uses.find((x) => x.name === n2 && x.required) ?? uses.find((x) => x.name === n2);
      return u ? `${u.file}:${u.line}` : void 0;
    };
    for (const n2 of /* @__PURE__ */ new Set([
      ...need,
      ...own && files.length ? [...ex.vars.values()].filter((v) => !optional.has(v.name) && (names.includes(v.name) || !names.length)).map((v) => v.name) : [],
      ...!ex ? soft : []
    ])) {
      const v = s.value(n2, dir);
      if (v === void 0) missing.push(n2);
      else if (v === "" && need.has(n2) || placeholder(v)) blank.push(n2);
    }
    const must = missing.filter((n2) => need.has(n2)), nice = missing.filter((n2) => !need.has(n2) && ex?.vars.has(n2)), maybe = missing.filter((n2) => !need.has(n2) && !ex);
    if (must.length && !(own && !files.length))
      out.push({
        id: key("missing"),
        level: "problem",
        scope: "machine",
        title: `${must.length === 1 ? `${must[0]} isn't` : `${must.length} settings aren't`} set${at}`,
        detail: `${must.length > 1 ? `${list2(must)}. ` : ""}The program stops without ${must.length > 1 ? "them" : "it"}.`,
        where: first(must[0]),
        fix: { text: `Add ${must.length > 1 ? "them" : must[0] + "=\u2026"} to ${files.at(-1)?.file ?? target}` },
        data: { names: must }
      });
    if (maybe.length)
      out.push({
        id: key("maybe"),
        level: "warning",
        scope: "machine",
        title: `${maybe.length === 1 ? `${maybe[0]} isn't` : `${maybe.length} settings aren't`} set${at}`,
        detail: `${maybe.length > 1 ? `${list2(maybe)}. ` : ""}The code reads ${maybe.length > 1 ? "them" : "it"} without a fallback, so some parts may not work.`,
        where: first(maybe[0]),
        fix: { text: `Add the ones you need to ${files.at(-1)?.file ?? target}` },
        data: { names: maybe }
      });
    if (nice.length)
      out.push({
        id: key("behind"),
        level: "warning",
        scope: "machine",
        title: `Your .env is older than ${path5.basename(ex.file)}${at}`,
        detail: `Not in your file: ${list2(nice)}.`,
        where: ex.file,
        fix: {
          text: `Add the new lines from ${ex.file}`,
          safe: true,
          apply: () => {
            const f2 = p.abs(files[0].file), cur = fs5.readFileSync(f2, "utf8"), add = nice.map(
              (n2) => `${n2}=${/[\s#"']/.test(ex.vars.get(n2).value) ? JSON.stringify(ex.vars.get(n2).value) : ex.vars.get(n2).value}`
            ).join("\n");
            fs5.writeFileSync(f2, `${cur}${cur.endsWith("\n") || !cur ? "" : "\n"}
# Added from ${path5.basename(ex.file)}
${add}
`);
            return `Added ${nice.length} settings to ${files[0].file}`;
          }
        },
        data: { names: nice }
      });
    if (blank.length)
      out.push({
        id: key("blank"),
        level: need.has(blank[0]) ? "problem" : "warning",
        scope: "machine",
        title: `${blank.length === 1 ? `${blank[0]} still has` : `${blank.length} settings still have`} an empty or example value${at}`,
        detail: blank.length > 1 ? list2(blank) : void 0,
        where: files.find((f2) => f2.vars.has(blank[0]))?.file,
        fix: { text: "Put your real value there." },
        data: { names: blank }
      });
    if (need.size && !missing.length && !blank.length && files.length)
      out.push({
        id: key("ok"),
        level: "ok",
        scope: "machine",
        title: `All required settings are there${at}`,
        detail: `${need.size} checked`
      });
    const undocumented = names.filter(
      (n2) => !ex?.vars.has(n2) && !s.uses.some((u) => u.name === n2 && /compose/.test(u.file) && !u.required) && (need.has(n2) || !!ex)
    ), un = undocumented.filter((n2) => need.has(n2));
    if (un.length || ex && undocumented.length)
      out.push({
        id: key("undocumented"),
        level: un.length ? "warning" : "info",
        scope: "repo",
        title: `${undocumented.length} ${undocumented.length === 1 ? "setting is" : "settings are"} used in the code but not listed in ${ex ? path5.basename(ex.file) : "any example file"}${at}`,
        detail: `${list2(un.length ? un : undocumented)}.`,
        where: first(un[0] ?? undocumented[0]),
        fix: { text: `wontrun env --write  (adds them to ${ex?.file ?? inDir(dir, ".env.example")})` },
        data: { names: undocumented }
      });
    if (own && names.length) {
      const words = (n2) => p.files.some(
        (f2) => f2 !== ex.file && !/\.env|\.lock$|lock\.(json|yaml)$/.test(f2) && (p.text(f2)?.length ?? 0) < 5e5 && p.text(f2)?.includes(n2)
      );
      const unused = [...ex.vars.keys()].filter((n2) => !names.includes(n2) && !GIVEN.test(n2) && !words(n2));
      if (unused.length)
        out.push({
          id: key("unused"),
          level: "info",
          scope: "repo",
          title: `${unused.length} ${unused.length === 1 ? "setting" : "settings"} in ${ex.file} ${unused.length === 1 ? "isn't" : "aren't"} used anywhere`,
          detail: list2(unused),
          where: ex.file,
          fix: { text: "Remove them if nothing outside this project needs them." }
        });
    }
    for (const f2 of files.filter((f3) => dirOf(f3.file) === dir)) {
      for (const i of f2.issues.slice(0, 5))
        out.push({ id: `env.syntax:${f2.file}:${i.line}`, level: "warning", scope: "machine", title: i.text, where: `${f2.file}:${i.line}` });
      const raw = p.text(f2.file) ?? "";
      if (/\r\n/.test(raw) && process.platform !== "win32")
        out.push({
          id: `env.crlf:${f2.file}`,
          level: "warning",
          scope: "machine",
          title: `${f2.file} has Windows line endings`,
          detail: "When a shell script or Docker loads it, each value gets an invisible extra character at the end.",
          where: f2.file,
          fix: {
            text: `Convert it to normal line endings`,
            safe: true,
            apply: () => {
              fs5.writeFileSync(p.abs(f2.file), fs5.readFileSync(p.abs(f2.file), "utf8").replace(/\r\n/g, "\n"));
              return `${f2.file} converted`;
            }
          }
        });
    }
  }
  if (p.git && which("git")) {
    const tracked = run("git", ["ls-files", "--", ".env", "*/.env", ".env.local", "*/.env.local", ".env.production", "*/.env.production"], {
      cwd: p.root
    }).out.split("\n").filter((f2) => f2 && !isSide(f2));
    for (const f2 of tracked) {
      const e = parseEnv(p.text(f2) ?? "", f2), secret = [...e.vars.values()].filter(
        (v) => /(SECRET|TOKEN|PASSWORD|PRIVATE|API_?KEY|CREDENTIAL)/i.test(v.name) && v.value.length > 7 && !placeholder(v.value) && !/^\w[\w-]*:\/\/[^@]*$|^\$|^(true|false|localhost|postgres|password|development)$/i.test(v.value)
      );
      if (secret.length)
        out.push({
          id: `env.tracked:${f2}`,
          level: "problem",
          scope: "repo",
          title: `${f2} is in Git and seems to contain private values`,
          detail: `${list2(secret.map((x) => x.name))}. Anyone who can see the repository can read them.`,
          where: f2,
          fix: { text: `git rm --cached ${f2}, add it to .gitignore, and replace the values with new ones` }
        });
    }
  }
  return out;
}
function writeExample(p, s) {
  const out = [];
  for (const dir of s.dirs) {
    const ex = s.example(dir), file = ex && dirOf(ex.file) === dir ? ex.file : inDir(dir, ".env.example"), known = ex?.vars ?? /* @__PURE__ */ new Map(), uses = s.uses.filter((u) => u.dir === dir && !u.test && !known.has(u.name)), names = [...new Set(uses.map((u) => u.name))].sort();
    if (!names.length) continue;
    const cur = p.text(file) ?? "", line = (n2) => {
      const u = uses.find((x) => x.name === n2 && x.required) ?? uses.find((x) => x.name === n2);
      return `# ${uses.some((x) => x.name === n2 && x.required) ? "Required" : "Optional"}. Used in ${u.file}:${u.line}
${n2}=`;
    };
    fs5.writeFileSync(p.abs(file), `${cur}${cur && !cur.endsWith("\n") ? "\n" : ""}${cur ? "\n" : ""}${names.map(line).join("\n\n")}
`);
    out.push({ file, added: names });
  }
  return out;
}
var GIVEN, N, JS, has, RULES, isTest, COMMENT, EXAMPLES, LOCAL, placeholder, copy;
var init_env = __esm({
  "src/env.ts"() {
    "use strict";
    init_project();
    init_sys();
    GIVEN = /^(NODE_ENV|NODE_OPTIONS|NODE_PATH|NODE_DEBUG|PATH|PATHEXT|HOME|HOMEPATH|HOMEDRIVE|USER|USERNAME|USERPROFILE|LOGNAME|SHELL|TERM\w*|COLORTERM|COLUMNS|LINES|LANG|LANGUAGE|LC_\w+|TZ|PWD|OLDPWD|TMP|TEMP|TMPDIR|EDITOR|VISUAL|PAGER|DISPLAY|HOSTNAME|APPDATA|LOCALAPPDATA|PROGRAMDATA|PROGRAMFILES|SYSTEMROOT|WINDIR|COMSPEC|OS|PROCESSOR_\w+|NUMBER_OF_PROCESSORS|XDG_\w+|SSH_\w+|WSL_\w+|CI|CONTINUOUS_INTEGRATION|BUILD_NUMBER|RUN_ID|GITHUB_(ACTIONS?|REF\w*|SHA|REPOSITORY\w*|WORKSPACE|EVENT\w*|RUN\w*|ACTOR|OUTPUT|ENV|STEP_SUMMARY|JOB|HEAD_REF|BASE_REF|SERVER_URL|API_URL|PATH|STATE|WORKFLOW)|GITLAB_CI|CI_\w+|CIRCLE\w*|TRAVIS\w*|JENKINS\w*|APPVEYOR|BUILDKITE\w*|TEAMCITY\w*|TF_BUILD|VERCEL|VERCEL_(ENV|URL|REGION|GIT\w*|BRANCH_URL|PROJECT\w*)|NETLIFY|RENDER|RENDER_\w+|DYNO|FLY_\w+|RAILWAY_\w+|K_SERVICE|K_REVISION|AWS_LAMBDA\w*|AWS_EXECUTION_ENV|LAMBDA_\w+|KUBERNETES_\w+|NO_COLOR|FORCE_COLOR|CLICOLOR\w*|DEBUG|DEBUG_COLORS|VERBOSE|npm_\w+|INIT_CWD|NEXT_RUNTIME|NEXT_PHASE|NEXT_MANUAL_\w+|__NEXT\w*|TURBOPACK|TURBO_\w+|JEST_WORKER_ID|VITEST\w*|PLAYWRIGHT_\w+|BABEL_ENV|ANALYZE|MODE|DEV|PROD|SSR|BASE_URL_|PYTHON\w*|VIRTUAL_ENV|CONDA\w*|DJANGO_SETTINGS_MODULE|WERKZEUG\w*|GOPATH|GOROOT|GOOS|GOARCH|GOFLAGS|CGO_\w+|CARGO\w*|RUST\w*|OUT_DIR|TARGET|HOST|PROFILE|OPT_LEVEL|DOCS_RS|JAVA_HOME|JAVA_OPTS|ANDROID_\w+|GEM_\w+|BUNDLE_\w+|RAILS_ENV|RACK_ENV|RAILS_(LOG_TO_STDOUT|SERVE_STATIC_FILES|MAX_THREADS|MIN_THREADS|MASTER_KEY)|PIDFILE|WEB_CONCURRENCY|SECRET_KEY_BASE_DUMMY|HTTPS?_PROXY|NO_PROXY|ALL_PROXY|https?_proxy|no_proxy|SHLVL|_|IFS|BASH\w*|EUID|UID|GID|RANDOM|LINENO|OPTARG|OPTIND|REPLY|HEROKU\w*|WS_NO_\w+)$/;
    N = "([A-Za-z_][A-Za-z0-9_]*)";
    JS = /\.(m?[jt]sx?|cjs|cts|vue|svelte|astro)$/;
    has = (s) => /^\s*(\?\?|\|\||\?\s|\?\.|,\s*\w+\s*=|===?|!==?)/.test(s);
    RULES = [
      {
        ext: /\.(m?[jt]sx?|cjs|cts|vue|svelte|astro)$/,
        re: new RegExp(`(?:process\\.env|import\\.meta\\.env|Bun\\.env)(?:\\.${N}|\\[\\s*["'\`]${N}["'\`]\\s*\\])`, "g"),
        need: (_m, a, l) => !has(a) && !/^\s*[,)]?\s*(\?|&&)/.test(a) && !/\bif\s*\(|&&|typeof|!!|\?/.test(l)
      },
      {
        ext: /\.(m?[jt]sx?|cjs|cts)$/,
        re: new RegExp(`(?:Deno\\.env\\.get|\\benv\\.get)\\(\\s*["']${N}["']\\s*\\)`, "g"),
        need: (_m, a) => !has(a)
      },
      { ext: /\.py$/, re: new RegExp(`os\\.environ\\[\\s*["']${N}["']\\s*\\]`, "g"), need: (_m, a) => !/^\s*=[^=]/.test(a) },
      {
        ext: /\.py$/,
        re: new RegExp(
          `(?:os\\.environ\\.get|os\\.getenv|\\bgetenv|\\benviron\\.get|\\benv(?:\\.(?:str|int|bool|list|url|db|db_url|cache|float|json))?|\\bconfig|\\bdecouple\\.config)\\(\\s*["']([A-Z][A-Z0-9_]*)["']\\s*(,|\\))`,
          "g"
        ),
        need: (m, a) => m[2] === ")" && /env\(|env\.|config\(/.test(m[0]) && !/getenv|environ/.test(m[0]) && !/^\s*or\b/.test(a)
      },
      {
        ext: /\.(rb|rake|ru|erb)$|Gemfile$|\.yml$/,
        re: new RegExp(`ENV\\.fetch\\(\\s*["']${N}["']\\s*(,|\\))`, "g"),
        need: (m, a) => m[2] === ")" && !/^\s*(\{|do\b)/.test(a)
      },
      { ext: /\.(rb|rake|ru|erb)$|Gemfile$/, re: new RegExp(`ENV\\[\\s*["']${N}["']\\s*\\]`, "g"), need: () => false },
      { ext: /\.php$/, re: new RegExp(`(?:\\benv|getenv)\\(\\s*["']${N}["']\\s*(,|\\))`, "g"), need: () => false },
      { ext: /\.go$/, re: new RegExp(`os\\.(?:Getenv|LookupEnv)\\(\\s*"${N}"\\s*\\)`, "g"), need: () => false },
      {
        ext: /\.rs$/,
        re: new RegExp(`(?:env::var(?:_os)?|dotenvy?::var)\\(\\s*"${N}"\\s*\\)`, "g"),
        need: (_m, a) => /^\s*(\?|\.unwrap\(\)|\.expect\()/.test(a)
      },
      { ext: /\.rs$/, re: new RegExp(`\\benv!\\(\\s*"${N}"`, "g"), need: () => true },
      { ext: /\.(java|kt|kts|scala)$/, re: new RegExp(`System\\.getenv\\(\\s*"${N}"\\s*\\)`, "g"), need: () => false },
      { ext: /\.(cs|fs)$/, re: new RegExp(`GetEnvironmentVariable\\(\\s*"${N}"`, "g"), need: () => false },
      { ext: /\.exs?$/, re: new RegExp(`System\\.(fetch_env!|get_env)\\(\\s*"${N}"`, "g"), need: (m) => m[1] === "fetch_env!" },
      { ext: /\.prisma$/, re: new RegExp(`\\benv\\(\\s*"${N}"\\s*\\)`, "g"), need: () => true },
      {
        ext: /(^|\/)application[\w-]*\.(ya?ml|properties)$/,
        re: new RegExp(`\\$\\{([A-Z][A-Z0-9_]*)(:[^}]*)?\\}`, "g"),
        need: (m) => m[2] === void 0
      },
      {
        ext: /(^|\/)(docker-)?compose[\w.-]*\.ya?ml$/,
        re: /(?<!\$)\$\{([A-Za-z_]\w*)(:?[-?+][^}]*)?\}/g,
        need: (m) => m[2] === void 0 || /^:?\?/.test(m[2])
      }
    ];
    isTest = (f2) => isSide(f2) || isOps(f2) || /(\.|_|-)(test|spec|stories|e2e)\.\w+$|(^|\/)(conftest|test_[^/]*)\.py$|(^|\/)(jest|vitest|playwright|cypress)\.config/.test(f2);
    COMMENT = /^\s*(\/\/|#(?!\{)|\*|\/\*|<!--|--\s)/;
    EXAMPLES = [
      ".env.example",
      ".env.sample",
      ".env.template",
      ".env.dist",
      "env.example",
      ".env.local.example",
      ".env.development.example",
      "example.env",
      "sample.env"
    ];
    LOCAL = [".env", ".env.local", ".env.development", ".env.development.local", ".env.dev"];
    placeholder = (v) => /^(<.*>|\[.*\]|\{.*\}|x{3,}|\*{3,}|\.{3}|change[_-]?(me|this|it).*|replace[_-]?(me|this).*|to[_-]?do|tbd|insert.*here|your[-_ ].*|.*[-_]your[-_].*|.*(your|enter)[-_ ]?(api|secret|key|token|password|id)\b.*|sk[-_](xxx.*|\.\.\.)|placeholder|secret[-_]?key[-_]?here|example)$/i.test(
      v.trim()
    );
    copy = (p, from2, to) => ({
      text: `Copy ${from2} to ${to}, then fill in your own values`,
      safe: true,
      apply: () => {
        if (exists(p.abs(to))) return `${to} already exists`;
        fs5.copyFileSync(p.abs(from2), p.abs(to));
        return `Created ${to}. Open it and fill in your own values`;
      }
    });
  }
});

// src/runtimes.ts
function needs(p) {
  const out = [], add = (tool, range, raw, source) => {
    if (range && raw) out.push({ tool, name: nameOf(tool), range, raw: raw.trim(), source });
  };
  for (const f2 of p.named(".nvmrc", ".node-version")) {
    const t = p.text(f2)?.replace(/#.*/g, "").trim();
    if (t) add("node", nodePin(t), t.split("\n")[0], f2);
  }
  for (const f2 of p.named("package.json")) {
    if (isSide(f2)) continue;
    const j = p.json(f2);
    if (!j || typeof j !== "object") continue;
    for (const k of ["node", "npm", "pnpm", "yarn", "bun", "deno"])
      if (typeof j.engines?.[k] === "string") add(k, j.engines[k], j.engines[k], f2);
    const m = /^(npm|pnpm|yarn|bun)@(\d+\.\d+\.\d+)/.exec(j.packageManager ?? "");
    if (m) add(m[1], `^${m[2]}`, m[2], f2 + " (packageManager)");
    for (const k of ["node", "npm", "pnpm", "yarn"])
      if (typeof j.volta?.[k] === "string") add(k, pin(j.volta[k]), j.volta[k], f2 + " (volta)");
    for (const r of [j.devEngines?.runtime ?? []].flat())
      if (r.version && r.name in NAMES) add(r.name, r.version, r.version, f2 + " (devEngines)");
  }
  const alias2 = { nodejs: "node", golang: "go", "dotnet-core": "dotnet" };
  for (const f2 of p.named(".tool-versions"))
    for (const l of (p.text(f2) ?? "").split("\n")) {
      const m = /^\s*([\w-]+)\s+(\S+)/.exec(l.replace(/#.*/, ""));
      if (m && /\d/.test(m[2])) {
        const t = alias2[m[1]] ?? m[1];
        add(t, t === "java" ? `${/\d+/.exec(m[2])[0]}.x` : pin(m[2]), m[2], f2);
      }
    }
  for (const f2 of p.named("mise.toml", ".mise.toml")) {
    const t = p.toml(f2)?.tools ?? {};
    for (const [k, v] of Object.entries(t)) {
      const raw = typeof v === "string" ? v : Array.isArray(v) ? String(v[0]) : v?.version ?? "";
      if (/^\d/.test(raw) && /^[\w-]+$/.test(k)) add(alias2[k] ?? k, pin(raw), raw, f2);
    }
  }
  for (const f2 of p.named(".python-version")) {
    const t = p.text(f2)?.trim().split("\n")[0];
    if (t && /^\d/.test(t)) add("python", pin(t.split(".").slice(0, 2).join(".")), t, f2);
  }
  for (const f2 of p.named("runtime.txt")) {
    const m = /python-(\d[\d.]*)/.exec(p.text(f2) ?? "");
    if (m) add("python", pin(m[1].split(".").slice(0, 2).join(".")), m[1], f2);
  }
  for (const f2 of p.named("pyproject.toml")) {
    if (isSide(f2)) continue;
    const t = p.toml(f2), r = t?.project?.["requires-python"] ?? t?.tool?.poetry?.dependencies?.python;
    if (typeof r === "string") add("python", pep440(r), r, f2);
  }
  for (const f2 of p.named("Pipfile")) {
    const r = p.toml(f2)?.requires?.python_version;
    if (r) add("python", pep440(`==${r}.*`), String(r), f2);
  }
  for (const f2 of p.named("go.mod")) {
    if (isSide(f2)) continue;
    const t = p.text(f2) ?? "", m = /^go\s+(\d[\d.]*)/m.exec(t);
    if (m) add("go", `>=${clean(m[1])}`, m[1], f2);
  }
  for (const f2 of p.named("rust-toolchain.toml", "rust-toolchain")) {
    const c2 = p.toml(f2)?.toolchain?.channel ?? (f2.endsWith(".toml") ? null : p.text(f2)?.trim());
    if (typeof c2 === "string") add("rust", /^\d/.test(c2) ? pin(c2) : "*", c2, f2);
  }
  for (const f2 of p.named("Cargo.toml")) {
    if (isSide(f2)) continue;
    const t = p.toml(f2), r = t?.package?.["rust-version"] ?? t?.workspace?.package?.["rust-version"];
    if (typeof r === "string") add("rust", `>=${clean(r)}`, r, f2);
    else if ((t?.package?.edition ?? t?.workspace?.package?.edition) === "2024") add("rust", ">=1.85.0", "edition 2024", f2);
  }
  for (const f2 of p.named(".ruby-version")) {
    const t = p.text(f2)?.trim().replace(/^ruby-/, "");
    if (t && /^\d/.test(t)) add("ruby", pin(t), t, f2);
  }
  for (const f2 of p.named("Gemfile")) {
    const m = /^\s*ruby\s+(?:file:|["']([^"']+)["'](?:\s*,\s*["']([^"']+)["'])?)/m.exec(p.text(f2) ?? "");
    if (m?.[1])
      add("ruby", /^\d/.test(m[1]) ? pin(m[1]) : gem([m[1], m[2]].filter(Boolean).join(",")), [m[1], m[2]].filter(Boolean).join(", "), f2);
  }
  for (const f2 of p.named("composer.json")) {
    if (isSide(f2)) continue;
    const r = p.json(f2)?.require?.php;
    if (typeof r === "string") add("php", r.replace(/\|\|?/g, " || ").replace(/,/g, " "), r, f2);
  }
  for (const f2 of p.named("pom.xml")) {
    if (f2.includes("/")) continue;
    const t = p.text(f2) ?? "", m = /<(?:maven\.compiler\.release|java\.version|maven\.compiler\.source|release)>\s*(?:1\.)?(\d+)\s*</.exec(t);
    if (m) add("java", `>=${m[1]}.0.0`, m[1], f2);
  }
  for (const f2 of p.named("build.gradle", "build.gradle.kts")) {
    const t = p.text(f2) ?? "", m = /JavaLanguageVersion\.of\(\s*(\d+)/.exec(t) ?? /jvmToolchain\(\s*(\d+)/.exec(t) ?? /sourceCompatibility\s*=?\s*(?:JavaVersion\.VERSION_|['"]?)(?:1[._])?(\d+)/.exec(t);
    if (m) add("java", `>=${m[1]}.0.0`, m[1], f2);
  }
  for (const f2 of p.named("global.json")) {
    const s = p.json(f2)?.sdk;
    if (s?.version) {
      const c2 = clean(s.version), [a, b] = c2.split("."), roll = s.rollForward;
      add(
        "dotnet",
        /major$/i.test(roll ?? "") ? `>=${c2}` : /minor$/i.test(roll ?? "") ? `^${c2}` : `>=${c2} <${a}.${+b + 1}.0`,
        s.version,
        f2
      );
    }
  }
  if (!out.some((n2) => n2.tool === "dotnet")) {
    let top = 0, at = "";
    for (const f2 of p.files.filter((f3) => /\.(cs|fs|vb)proj$/.test(f3) || f3.endsWith("Directory.Build.props")))
      for (const m of (p.text(f2) ?? "").matchAll(/<TargetFrameworks?>([^<]+)</g))
        for (const v of m[1].matchAll(/net(\d+)\.0/g))
          if (+v[1] > top && +v[1] >= 5) {
            top = +v[1];
            at = f2;
          }
    if (top) add("dotnet", `>=${top}.0.0`, `net${top}.0`, at);
  }
  for (const f2 of p.named("pubspec.yaml")) {
    const e = p.yaml(f2)?.environment;
    if (typeof e?.sdk === "string") add("dart", e.sdk, e.sdk, f2);
    if (typeof e?.flutter === "string") add("flutter", e.flutter, e.flutter, f2);
  }
  for (const f2 of p.named(".terraform-version")) {
    const t = p.text(f2)?.trim();
    if (t && /^\d/.test(t)) add("terraform", pin(t), t, f2);
  }
  for (const f2 of p.files.filter((f3) => f3.endsWith(".tf") && !isSide(f3) && !isOps(f3) && !/deploy/.test(f3))) {
    const m = /required_version\s*=\s*"([^"]+)"/.exec(p.text(f2) ?? "");
    if (m) {
      add("terraform", gem(m[1]), m[1], f2);
      break;
    }
  }
  for (const f2 of p.named("mix.exs")) {
    const m = /elixir:\s*"([^"]+)"/.exec(p.text(f2) ?? "");
    if (m) add("elixir", gem(m[1]), m[1], f2);
  }
  for (const [tool, v] of Object.entries(p.config.tools ?? {})) {
    const r = typeof v === "string" ? v : v.version;
    if (r) add(tool, r, r, ".wontrun.json");
  }
  const has2 = (t) => out.some((n2) => n2.tool === t), used = (t, f2) => {
    if (f2 && !isSide(f2) && !has2(t)) add(t, "*", "any version", f2);
  };
  used(
    "node",
    p.named("package.json").find((f2) => !isSide(f2))
  );
  used(
    "python",
    p.named("requirements.txt", "pyproject.toml", "setup.py", "Pipfile", "manage.py").find((f2) => !isSide(f2))
  );
  used("go", p.named("go.mod")[0]);
  used("rust", p.named("Cargo.toml")[0]);
  used("ruby", p.named("Gemfile")[0]);
  used("php", p.named("composer.json")[0]);
  used("java", p.named("pom.xml", "build.gradle", "build.gradle.kts")[0]);
  used("deno", p.named("deno.json", "deno.jsonc")[0]);
  return out;
}
function questions(tools) {
  return tools.flatMap((t) => {
    if (t === "dotnet") return [["dotnet", ["--list-sdks"]]];
    const [bins, args] = ASK[t] ?? [[t], ["--version"]], bin = bins.map((b) => which(b)).find(Boolean);
    return bin && bin !== process.execPath ? [[bin, args]] : [];
  });
}
function installed(tool) {
  if (seen.has(tool)) return seen.get(tool);
  let r = null;
  if (tool === "dotnet") {
    const w = which("dotnet");
    if (w) {
      const all = run("dotnet", ["--list-sdks"], { timeout: 15e3 }).out.split(/\r?\n/).map((l) => clean(l)).filter((x) => !!x);
      if (all.length) r = { version: all.at(-1), path: w, all };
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
      const o = run(w, args, { timeout: tool === "flutter" ? 6e4 : 15e3 }), t = `${o.out}
${o.err}`.replace(/^(Picked up|NOTE:|WARNING).*$/gm, ""), line = tool === "elixir" ? /Elixir\s+[\d.]+/.exec(t)?.[0] : t.split(/\r?\n/).find((l) => /\d+\.\d+|version "?\d+/.test(l)), v = line && (tool === "java" || tool === "kotlin" ? /(\d+(?:\.\d+)*)/.exec(line.replace(/"1\.(\d+)/, '"$1'))?.[1] : /(\d+(?:\.\d+)+)/.exec(line)?.[1]);
      if (v) {
        r = { version: v, path: w };
        break;
      }
    }
  }
  if (tool === "rust" && which("rustup")) {
    const all = run("rustup", ["toolchain", "list"]).out.split(/\r?\n/).map((l) => l.split(/[\s]/)[0]).filter(Boolean);
    if (r) r.all = all;
  }
  seen.set(tool, r);
  return r;
}
function otherPython(range) {
  const launcher = WIN && which("py") ? run("py", ["-0"]).out : "";
  for (let m = 15; m >= 8; m--)
    if (satisfies(`3.${m}.99`, range) || satisfies(`3.${m}.0`, range)) {
      if (launcher) {
        if (new RegExp(`\\b3\\.${m}\\b`).test(launcher)) return `py -3.${m}`;
      } else if (which(`python3.${m}`)) return `python3.${m}`;
    }
  return null;
}
function checkRuntimes(all, lock = { uv: false, root: false }) {
  const out = [], groups = /* @__PURE__ */ new Map();
  for (const n2 of all) groups.set(n2.tool, [...groups.get(n2.tool) ?? [], n2]);
  for (const [tool, list2] of groups) {
    const have = installed(tool), name = nameOf(tool), real = list2.filter((n2) => n2.range !== "*"), src = list2.map((n2) => n2.source).filter((s, i, a) => a.indexOf(s) === i).slice(0, 3).join(", ");
    const pinned = list2.every((n2) => /mise|tool-versions/.test(n2.source)), part = lock.root && list2.every((n2) => n2.source.includes("/")) ? list2[0].source.split("/")[0] : "", extra = pinned && !LANGS.has(tool), uvDoes = tool === "python" && !!which("uv") && lock.uv;
    if (!have) {
      const v = suggest(real[0]?.range ?? "") || "", manager2 = ["pnpm", "yarn"].includes(tool), viaCorepack = manager2 && which("corepack"), command = viaCorepack ? "corepack enable" : tool === "npm" ? "" : manager2 ? `npm install -g ${tool}` : switchTo(tool, v || (tool === "node" ? "22" : tool === "python" ? "3.12" : tool === "java" ? "21" : ""));
      if (tool === "bun" || tool === "deno") {
        if (!real.length || real.every((n2) => n2.source.endsWith("package.json"))) continue;
      }
      out.push({
        id: `version.${tool}`,
        level: extra || part ? "warning" : uvDoes ? "info" : "problem",
        scope: "machine",
        title: `${name} isn't installed`,
        detail: `${part ? `The "${part}" part of the project` : "The project"} needs ${name}${real[0] ? ` ${real[0].raw}` : ""}.`,
        where: src,
        ...command ? { fix: { text: command } } : {},
        data: { tool, need: real[0]?.raw }
      });
      continue;
    }
    const pins = real.filter((n2) => !isSide(n2.source)), bad = pins.filter(
      (n2) => tool === "dotnet" ? !have.all.some((v) => satisfies(v, n2.range)) : tool === "rust" && have.all?.length && /rust-toolchain/.test(n2.source) ? !have.all.some((t) => t.startsWith(n2.raw)) && !satisfies(have.version, n2.range) : !satisfies(have.version, n2.range)
    );
    const exact = pins.find((n2) => /nvmrc|node-version|tool-versions|python-version|ruby-version|mise/.test(n2.source)), limit = pins.find(
      (n2) => n2 !== exact && exact && clean(exact.raw) && exact.tool === n2.tool && !satisfies(clean(exact.raw.split(".").length < 3 ? `${exact.raw}.99` : exact.raw) ?? "", n2.range) && !satisfies(clean(exact.raw) ?? "", n2.range)
    );
    if (exact && limit)
      out.push({
        id: `version.${tool}.conflict`,
        level: "warning",
        scope: "repo",
        title: `The project asks for two different ${name} versions`,
        detail: `${exact.source} says ${exact.raw}, but ${limit.source} says ${limit.raw}. No single version fits both.`,
        where: exact.source,
        fix: { text: `Change one of the files so that they agree.` }
      });
    if (bad.length && extra) {
      out.push({
        id: `version.${tool}`,
        level: "info",
        scope: "machine",
        title: `${name} ${have.version} is installed, the project uses ${bad[0].raw}`,
        where: bad[0].source
      });
      continue;
    }
    if (bad.length) {
      const n2 = bad.find((b) => b === exact) ?? bad[0], hard = !(tool === "npm" || tool === "yarn" || tool === "pnpm"), want = suggest(n2.range), py = tool === "python" ? otherPython(n2.range) : null, newer = want && satisfies(have.version, `>=${want}`), same = have.version.split(".")[0] === want.split(".")[0], patch = newer && same && (tool === "node" || tool === "java" || have.version.split(".")[1] === (want.split(".")[1] ?? "0")), auto = uvDoes ? "uv downloads the right one when you run uv sync." : tool === "go" && +have.version.split(".")[1] >= 21 && process.env.GOTOOLCHAIN !== "local" ? "Go downloads the right one by itself when you build." : tool === "rust" && which("rustup") && /rust-toolchain/.test(n2.source) ? "rustup downloads the right one when you build." : tool === "pnpm" && /packageManager/.test(n2.source) && +have.version.split(".")[0] >= 10 ? "pnpm switches to the right one by itself." : "";
      const pm = tool === "pnpm" || tool === "yarn" ? which("corepack") ? "corepack enable" : `npm install -g ${tool}@${want}` : tool === "npm" ? `npm install -g npm@${want.split(".")[0]}` : "";
      out.push({
        id: `version.${tool}`,
        level: auto ? "info" : hard && !patch && !part ? "problem" : "warning",
        scope: "machine",
        title: `${name} ${have.version} is installed, but the project needs ${n2.raw}`,
        detail: auto || `${newer ? "Yours is newer. That can break packages that were made for the older version." : "Yours is too old."} Using ${tidyPath(have.path)}.${py ? ` A matching version is already here: ${py}` : ""}`,
        where: n2.source,
        fix: { text: py ? `${py} -m venv .venv` : pm || switchTo(tool, tool === "ruby" ? clean(n2.raw) : want) },
        data: { tool, have: have.version, need: n2.raw }
      });
    } else
      out.push({
        id: `version.${tool}`,
        level: "ok",
        scope: "machine",
        title: `${name} ${have.version}`,
        ...real[0] ? { detail: `needs ${real[0].raw}` } : {},
        data: { tool, have: have.version }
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
          text: tool === "node" ? `Add "engines": { "node": ">=${have.version.split(".")[0]}" } to package.json, or a .nvmrc file with ${have.version.split(".")[0]}` : `Add a .python-version file with ${have.version.split(".").slice(0, 2).join(".")}`
        }
      });
  }
  return out;
}
var LTS, NAMES, nameOf, nodePin, ASK, seen, forgetVersions, LANGS;
var init_runtimes = __esm({
  "src/runtimes.ts"() {
    "use strict";
    init_project();
    init_install();
    init_sys();
    init_version();
    LTS = { hydrogen: "18.x", iron: "20.x", jod: "22.x", krypton: "24.x" };
    NAMES = {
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
      swift: "Swift"
    };
    nameOf = (t) => NAMES[t] ?? t;
    nodePin = (s) => {
      const t = s.trim().split(/\s/)[0];
      const l = /^lts\/(\w+)/i.exec(t);
      return l ? LTS[l[1].toLowerCase()] ?? "*" : pin(t);
    };
    ASK = {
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
      swift: [["swift"], ["--version"]]
    };
    seen = /* @__PURE__ */ new Map();
    forgetVersions = () => seen.clear();
    LANGS = /* @__PURE__ */ new Set(["node", "python", "go", "rust", "ruby", "php", "java", "dotnet", "flutter", "dart", "elixir", "deno", "bun"]);
  }
});

// src/services.ts
function composeServices(p, s) {
  const out = [];
  for (const f2 of p.files.filter((x) => /(^|\/)(docker-)?compose([.-](dev|development|local|override|services))?\.ya?ml$/.test(x)).sort((a, b) => a.split("/").length - b.split("/").length || a.length - b.length)) {
    if (isSide(f2) || isOps(f2)) continue;
    const y = p.yaml(f2);
    if (!y?.services || typeof y.services !== "object") continue;
    const dir = dirOf(f2), fill = (t) => String(t).replace(/\$\{(\w+)(?::?[-?+]([^}]*))?\}|\$(\w+)/g, (_m, a, d, b) => s.value(a ?? b, dir) || d || "");
    for (const [name, v] of Object.entries(y.services)) {
      const ports = [];
      for (const x of v?.ports ?? []) {
        if (typeof x === "object" && x) {
          const h = Number(fill(x.published ?? "")), i = Number(x.target);
          if (h && x.protocol !== "udp") ports.push({ host: h, inside: i });
          continue;
        }
        const c2 = fill(x).replace(/\/(tcp)$/, "");
        if (c2.endsWith("/udp")) continue;
        const m = c2.replace(/^(\[.*?\]|\d+\.\d+\.\d+\.\d+|localhost):/, "").split(":");
        if (m.length === 2 && /^\d+$/.test(m[0]) && /^\d+$/.test(m[1])) ports.push({ host: +m[0], inside: +m[1] });
      }
      const old = out.findIndex((o) => o.name === name && dirOf(o.file) === dir);
      if (old >= 0) {
        if (ports.length) out[old].ports = ports;
      } else out.push({ name, image: fill(v?.image ?? ""), file: f2, ports });
    }
  }
  return out;
}
function targets(s) {
  const out = [], dirs = /* @__PURE__ */ new Set([...s.dirs, ""]);
  for (const dir of dirs)
    for (const f2 of s.files(dir)) {
      if (dirOf(f2.file) !== dir) continue;
      for (const v of f2.vars.values()) {
        const val = (s.value(v.name, dir) ?? v.value).replace(/\$\{?(\w+)\}?/g, (_m, n2) => s.value(n2, dir) ?? ""), m = /^([a-z][a-z0-9+]*):\/\/(?:[^@/?#]*@)?(\[[^\]]+\]|[^:/?#,]+)(?::(\d+))?/i.exec(val);
        if (m && SCHEME[m[1].toLowerCase()])
          out.push({
            env: v.name,
            host: m[2],
            port: Number(m[3]) || SCHEME[m[1].toLowerCase()],
            kind: KNOWN[SCHEME[m[1].toLowerCase()]],
            file: f2.file,
            line: v.line,
            dir
          });
        else {
          const h = /^(.*?)(_?HOST|_?HOSTNAME)$/.exec(v.name), port = h && Number(s.value(`${h[1]}_PORT`, dir) ?? s.value(`${h[1]}PORT`, dir));
          if (h && port && /^[\w.-]+$/.test(val) && (KNOWN[port] || /DB|DATABASE|PG|POSTGRES|MYSQL|REDIS|MONGO|RABBIT|KAFKA|ELASTIC/i.test(h[1])))
            out.push({ env: v.name, host: val, port, kind: KNOWN[port] ?? h[1].toLowerCase(), file: f2.file, line: v.line, dir });
        }
      }
    }
  return out.filter((t, i, a) => a.findIndex((x) => x.host === t.host && x.port === t.port && x.dir === t.dir) === i);
}
function docker() {
  if (dockerState) return dockerState;
  const none = { installed: false, running: false, compose: null, ports: /* @__PURE__ */ new Map() };
  if (!which("docker")) return dockerState = none;
  const r = run("docker", PS, { timeout: 6e3 }), ports = /* @__PURE__ */ new Map();
  if (r.ok)
    for (const l of r.out.split("\n")) {
      const [name, ps = "", project = "", dir = ""] = l.split("	");
      for (const m of ps.matchAll(/:(\d+)(?:-(\d+))?->/g))
        for (let i = +m[1]; i <= +(m[2] ?? m[1]); i++) ports.set(i, { name, project, dir });
    }
  return dockerState = {
    installed: true,
    running: r.ok,
    denied: /permission denied/i.test(r.err),
    compose: run("docker", ["compose", "version"]).ok ? ["docker", "compose"] : which("docker-compose") ? ["docker-compose"] : null,
    ports
  };
}
function appPorts(p, s) {
  const out = [];
  for (const dir of /* @__PURE__ */ new Set([...s.dirs, ""]))
    for (const f2 of s.files(dir))
      if (dirOf(f2.file) === dir)
        for (const n2 of ["PORT", "APP_PORT", "SERVER_PORT", "API_PORT", "HTTP_PORT"]) {
          const v = f2.vars.get(n2);
          if (v && /^\d{2,5}$/.test(v.value)) out.push({ port: +v.value, what: "this project", source: `${f2.file}:${v.line}` });
        }
  for (const f2 of p.named("package.json")) {
    if (isSide(f2)) continue;
    const sc = p.json(f2)?.scripts ?? {};
    for (const n2 of ["dev", "start", "serve"]) {
      const m = /(?:--port[= ]|-p[ =]?|PORT=)(\d{4,5})\b/.exec(sc[n2] ?? "");
      if (m) out.push({ port: +m[1], what: `"npm run ${n2}"${dirOf(f2) ? ` in ${dirOf(f2)}` : ""}`, source: f2 });
    }
  }
  for (const n2 of p.config.ports ?? []) out.push({ port: n2, what: "this project", source: ".wontrun.json" });
  return out.filter((x, i, a) => a.findIndex((y) => y.port === x.port) === i);
}
async function checkServices(p, s, o = {}) {
  const out = [], svc = composeServices(p, s), t = targets(s), d = svc.length ? docker() : null, up = (names2) => [...d?.compose ?? ["docker", "compose"], "up", "-d", ...names2], names = new Map(svc.map((x) => [x.name, x])), waiting = /* @__PURE__ */ new Set();
  const infra = svc.filter(
    (x) => x.ports.some((q) => KNOWN[q.inside]) || /postgres|mysql|mariadb|redis|valkey|mongo|rabbit|kafka|elastic|opensearch|minio|mailhog|mailpit|clickhouse|localstack/i.test(
      x.image
    )
  ), lv = infra.length ? t.some((x) => local(x.host) || names.has(x.host)) ? "problem" : "warning" : "info";
  if (d && !d.installed)
    out.push({
      id: "docker.missing",
      level: lv,
      scope: "machine",
      title: "Docker isn't installed",
      detail: `The project starts ${(infra.length ? infra : svc).map((x) => x.name).slice(0, 5).join(", ")} with it.`,
      where: svc[0].file,
      fix: { text: howTo("docker") }
    });
  else if (d && !d.running)
    out.push({
      id: "docker.stopped",
      level: lv,
      scope: "machine",
      title: d.denied ? "You aren't allowed to use Docker" : "Docker is installed, but it isn't running",
      where: svc[0].file,
      fix: { text: d.denied ? "sudo usermod -aG docker $USER, then sign out and in again" : startDocker() }
    });
  else if (d && !d.compose)
    out.push({
      id: "docker.compose",
      level: lv,
      scope: "machine",
      title: "Docker Compose isn't installed",
      where: svc[0].file,
      fix: { text: LINUX ? "sudo apt install docker-compose-v2" : howTo("docker") }
    });
  for (const x of t) {
    const at = `${x.file}:${x.line}`, inside = names.get(x.host), base = svc.find((q) => q.ports.some((r) => r.inside === x.port)) ?? svc.find((q) => q.ports.some((r) => KNOWN[r.inside] === x.kind));
    if (inside && !local(x.host)) {
      const pub = inside.ports.find((r) => r.inside === x.port);
      out.push({
        id: `service.dockername:${x.env}`,
        level: "problem",
        scope: "machine",
        title: `${x.env} points to "${x.host}", which only exists inside Docker`,
        detail: `That works when the app itself runs in Docker. When you start it on your computer, use localhost${pub ? ` and port ${pub.host}` : ""}.${pub ? "" : ` ${x.host} also needs a "ports" entry in ${inside.file}.`}`,
        where: at,
        fix: { text: `In ${x.file}, change ${x.host}:${x.port} to localhost:${pub?.host ?? x.port}` },
        data: { host: x.host }
      });
      continue;
    }
    if (x.host === "host.docker.internal" && !d) continue;
    if (local(x.host)) {
      if (await openPort(x.port)) {
        const c2 = d?.ports.get(x.port), h = !c2 && base ? holderOf(x.port) : null;
        if (h && !isDocker(h) && base?.ports.some((r) => r.host === x.port))
          out.push({
            id: `service.shadow:${x.port}`,
            level: "warning",
            scope: "machine",
            title: `Port ${x.port} belongs to ${h.name}, not to the ${base.name} container`,
            detail: `A ${x.kind} installed on this computer answers instead of the one in ${base.file}. Logins and data will be different.`,
            where: at,
            fix: { text: `Stop the other one, or change the port in ${base.file} and ${x.file}` }
          });
        else
          out.push({
            id: `service.up:${x.port}`,
            level: "ok",
            scope: "machine",
            title: `${x.kind} answers on port ${x.port}`,
            detail: c2 ? `container ${c2.name}` : void 0
          });
        continue;
      }
      const other = base?.ports.find((r) => KNOWN[r.inside] === x.kind || r.inside === x.port);
      if (other && other.host !== x.port) {
        out.push({
          id: `service.port:${x.env}`,
          level: "problem",
          scope: "machine",
          title: `${x.env} uses port ${x.port}, but ${base.name} is published on ${other.host}`,
          detail: `${base.file} maps it to port ${other.host} on your computer.`,
          where: at,
          fix: { text: `In ${x.file}, change the port of ${x.env} to ${other.host}` }
        });
        if (!await openPort(other.host)) waiting.add(base.name);
      } else if (base) waiting.add(base.name);
      else
        out.push({
          id: `service.down:${x.port}`,
          level: "problem",
          scope: "machine",
          title: `${x.kind[0].toUpperCase() + x.kind.slice(1)} isn't running on port ${x.port}`,
          detail: `${x.env} needs it.`,
          where: at,
          fix: { text: startLocal(x.kind) },
          data: { port: x.port, kind: x.kind }
        });
    } else if (o.network && !await listening(x.port, x.host, 4e3))
      out.push({
        id: `service.remote:${x.env}`,
        level: "warning",
        scope: "machine",
        title: `${x.host}:${x.port} can't be reached`,
        detail: `${x.env} needs it. Check your VPN, firewall or the address.`,
        where: at
      });
  }
  if (waiting.size) {
    const w = [...waiting], bad = d && (!d.installed || !d.running);
    out.push({
      id: "service.compose",
      level: "problem",
      scope: "machine",
      title: `${w.join(" and ")} ${w.length > 1 ? "aren't" : "isn't"} running`,
      detail: bad ? "Start Docker first." : void 0,
      where: names.get(w[0])?.file,
      fix: { text: up(w).join(" "), command: up(w), cwd: p.abs(dirOf(names.get(w[0]).file) || "."), safe: true },
      data: { services: w }
    });
  }
  for (const x of svc)
    for (const q of x.ports) {
      const c2 = d?.ports.get(q.host);
      if (c2 || !await openPort(q.host)) {
        if (c2 && c2.dir && c2.name && !c2.name.includes(x.name))
          out.push({
            id: `port.${q.host}`,
            level: "problem",
            scope: "machine",
            title: `Port ${q.host} is taken by another container, ${c2.name}`,
            detail: `${x.name} needs it.`,
            where: x.file,
            fix: { text: `docker stop ${c2.name}` }
          });
        continue;
      }
      const h = holderOf(q.host);
      if (isDocker(h) || out.some((o2) => o2.id === `service.shadow:${q.host}`)) continue;
      out.push({
        id: `port.${q.host}`,
        level: "problem",
        scope: "machine",
        title: `Port ${q.host} is taken${h ? ` by ${h.name}` : ""}, so ${x.name} can't start`,
        detail: h?.command ? `Process ${h.pid}: ${h.command}` : void 0,
        where: `${x.file}:${p.line(x.file, String(q.host))}`,
        fix: { text: h ? stop(h.pid) : `Find it with: ${LINUX ? `sudo ss -ltnp 'sport = :${q.host}'` : `lsof -i :${q.host}`}` }
      });
    }
  for (const x of appPorts(p, s))
    if (!svc.some((v) => v.ports.some((q) => q.host === x.port)) && await openPort(x.port)) {
      const h = holderOf(x.port);
      out.push({
        id: `port.${x.port}`,
        level: "warning",
        scope: "machine",
        title: `Port ${x.port} is already in use${h ? ` by ${h.name}` : ""}`,
        detail: `${x.what[0].toUpperCase() + x.what.slice(1)} wants it. If that is this project already running, all is well.${h?.command ? ` Process ${h.pid}: ${h.command}` : ""}`,
        where: x.source,
        fix: { text: h ? stop(h.pid) : "Stop the other program or choose another port." },
        data: { port: x.port }
      });
    }
  for (const x of p.config.services ?? [])
    if (!await openPort(x.port))
      out.push({
        id: `service.down:${x.port}`,
        level: "problem",
        scope: "machine",
        title: `${x.name} isn't running on port ${x.port}`,
        where: ".wontrun.json",
        fix: { text: x.start ?? startLocal(x.name) }
      });
  return out;
}
function startLocal(kind) {
  const u = {
    PostgreSQL: ["postgresql", "postgresql@17", "docker run -d -p 5432:5432 -e POSTGRES_PASSWORD=postgres postgres:17"],
    Redis: ["redis-server", "redis", "docker run -d -p 6379:6379 redis:8"],
    MySQL: ["mysql", "mysql", "docker run -d -p 3306:3306 -e MYSQL_ROOT_PASSWORD=root mysql:8"],
    MongoDB: ["mongod", "mongodb-community", "docker run -d -p 27017:27017 mongo:8"],
    RabbitMQ: ["rabbitmq-server", "rabbitmq", "docker run -d -p 5672:5672 rabbitmq:4"]
  };
  const x = u[kind];
  if (!x) return `Start ${kind}`;
  const bin = {
    PostgreSQL: "postgres",
    Redis: "redis-server",
    MySQL: "mysqld",
    MongoDB: "mongod",
    RabbitMQ: "rabbitmq-server"
  };
  const here = which(bin[kind]) || kind === "PostgreSQL" && which("pg_ctlcluster");
  if (here) return MAC ? `brew services start ${x[1]}` : LINUX ? `sudo systemctl start ${x[0]}` : `Start the ${kind} service`;
  return x[2];
}
var KNOWN, SCHEME, local, PS, dockerQuestions, dockerState, forgetDocker, startDocker, isDocker, stop;
var init_services = __esm({
  "src/services.ts"() {
    "use strict";
    init_project();
    init_install();
    init_sys();
    KNOWN = {
      5432: "PostgreSQL",
      3306: "MySQL",
      6379: "Redis",
      27017: "MongoDB",
      5672: "RabbitMQ",
      9092: "Kafka",
      9200: "Elasticsearch",
      11211: "Memcached",
      1433: "SQL Server",
      4222: "NATS",
      9e3: "MinIO",
      1025: "a mail catcher",
      8123: "ClickHouse",
      7687: "Neo4j",
      6333: "Qdrant"
    };
    SCHEME = {
      postgres: 5432,
      postgresql: 5432,
      "postgresql+psycopg2": 5432,
      "postgresql+asyncpg": 5432,
      "postgresql+psycopg": 5432,
      mysql: 3306,
      "mysql+pymysql": 3306,
      mysql2: 3306,
      mariadb: 3306,
      redis: 6379,
      rediss: 6379,
      mongodb: 27017,
      amqp: 5672,
      nats: 4222,
      clickhouse: 8123,
      bolt: 7687,
      neo4j: 7687
    };
    local = (h) => /^(localhost|127\.\d+\.\d+\.\d+|\[?::1\]?|0\.0\.0\.0)$/i.test(h);
    PS = [
      "ps",
      "--format",
      '{{.Names}}	{{.Ports}}	{{.Label "com.docker.compose.project"}}	{{.Label "com.docker.compose.project.working_dir"}}'
    ];
    dockerQuestions = [
      ["docker", PS, 6e3],
      ["docker", ["compose", "version"], 6e3]
    ];
    dockerState = null;
    forgetDocker = () => {
      dockerState = null;
    };
    startDocker = () => MAC || WIN ? "Open Docker Desktop and wait until it says it's running" : "sudo systemctl start docker";
    isDocker = (h) => !!h && /docker|com\.docke|vpnkit|rootlesskit|wslrelay|containerd/i.test(h.name);
    stop = (pid) => WIN ? `taskkill /PID ${pid} /F` : `kill ${pid}`;
  }
});

// src/engine.ts
import path6 from "node:path";
async function inspect(root, o = {}) {
  const t = Date.now();
  ignoreBinsIn([path6.resolve(root)]);
  const project = new Project(root), n2 = needs(project), env = envState(project), findings = [];
  forgetVersions();
  forgetDocker();
  const wants = (a) => !o.only?.length || o.only.includes(a);
  await ahead([
    ...wants("version") ? questions([...new Set(n2.map((x) => x.tool))]) : [],
    ...wants("services") && !o.repoOnly && composeServices(project, env).length ? dockerQuestions : []
  ]);
  const parts2 = [
    ["git", () => checkGit(project)],
    [
      "version",
      () => checkRuntimes(n2, {
        uv: project.named("uv.lock").length > 0,
        root: [
          "package.json",
          "pyproject.toml",
          "requirements.txt",
          "go.mod",
          "Cargo.toml",
          "Gemfile",
          "composer.json",
          "pom.xml",
          "build.gradle"
        ].some((f2) => project.has(f2))
      })
    ],
    ["deps", () => [...checkNode(project), ...checkPython(project), ...checkOthers(project)]],
    ["env", () => checkEnv(project, env)],
    ["services", () => o.repoOnly ? [] : checkServices(project, env, { network: o.network })],
    ["tools", () => checkTools(project, new Set(n2.map((x) => x.tool === "rust" ? "cargo" : x.tool === "python" ? "python3" : x.tool)))],
    ["machine", () => o.repoOnly ? [] : checkMachine(project)]
  ];
  for (const [name, f2] of parts2) {
    if (o.only?.length && !o.only.includes(name)) continue;
    try {
      findings.push(...await f2());
    } catch (e) {
      findings.push({
        id: `internal.${name}`,
        level: "info",
        scope: "machine",
        title: `The "${name}" checks stopped with an error`,
        detail: e.stack?.split("\n").slice(0, 3).join(" ")
      });
    }
  }
  for (const [t2, v] of Object.entries(project.config.tools ?? {}))
    for (const x of findings)
      if (x.id === `version.${t2}` && x.level !== "ok" && x.where === ".wontrun.json") {
        x.id = `tool.${t2}`;
        if (typeof v === "object" && v.install) x.fix = { text: v.install };
      }
  const off = project.config.ignore ?? [], hidden = (id) => off.some((i) => id === i || id.startsWith(i + ".") || id.startsWith(i + ":") || i.endsWith("*") && id.startsWith(i.slice(0, -1))), seen2 = /* @__PURE__ */ new Set();
  const list2 = findings.filter((f2) => !hidden(f2.id) && (!o.repoOnly || f2.scope === "repo") && !seen2.has(f2.id) && seen2.add(f2.id)).sort((a, b) => RANK[a.level] - RANK[b.level] || ORDER.indexOf(area(a)) - ORDER.indexOf(area(b)));
  return { project, env, needs: n2, findings: list2, ms: Date.now() - t };
}
var RANK, ORDER, area;
var init_engine = __esm({
  "src/engine.ts"() {
    "use strict";
    init_checks();
    init_deps();
    init_env();
    init_project();
    init_runtimes();
    init_services();
    init_sys();
    RANK = { problem: 0, warning: 1, info: 2, ok: 3 };
    ORDER = [
      "git",
      "file",
      "version",
      "tool",
      "machine",
      "node",
      "python",
      "php",
      "ruby",
      "java",
      "terraform",
      "docker",
      "env",
      "service",
      "port",
      "script"
    ];
    area = (f2) => f2.id.split(/[.:]/)[0];
  }
});

// src/output.ts
function wrap(s, indent = 4) {
  const w = Math.max(40, Math.min(100, process.stdout.columns || 100)) - indent, out = [];
  for (const part of s.split("\n")) {
    let l = "";
    for (const x of part.split(" ")) {
      if (l && (l + " " + x).length > w) {
        out.push(l);
        l = x;
      } else l = l ? l + " " + x : x;
    }
    out.push(l);
  }
  return out.map((l) => " ".repeat(indent) + l).join("\n");
}
function finding(f2) {
  return [
    `  ${PAINT[f2.level](MARK[f2.level])} ${f2.level === "ok" ? f2.title + (f2.detail ? dim(`  ${f2.detail}`) : "") : bold(f2.title)}`,
    ...f2.level === "ok" ? [] : [f2.detail ? wrap(f2.detail) : "", f2.fix ? `    ${green("Fix:")} ${f2.fix.text}` : "", f2.where ? dim(`    ${f2.where}`) : ""].filter(
      Boolean
    )
  ].join("\n");
}
function report(r, all = false) {
  const f2 = r.findings, p = count(f2, "problem"), w = count(f2, "warning"), out = [""], show = (l, title) => {
    const x = f2.filter((y) => y.level === l);
    if (x.length) out.push(bold(title), "", ...x.map((y) => finding(y) + (l === "ok" ? "" : "\n")), ...l === "ok" ? [""] : []);
  };
  show("problem", "Stops the project from running");
  show("warning", "May cause trouble");
  if (all) show("info", "Good to know");
  if (all || !p && !w) show("ok", "Fine");
  const hidden = all ? "" : [count(f2, "info") ? n(count(f2, "info"), "note") : "", p || w ? `${count(f2, "ok")} fine` : ""].filter(Boolean).join(", ");
  out.push(
    p ? red(bold(`${n(p, "problem")}${w ? `, ${n(w, "warning")}` : ""}`)) : w ? yellow(bold(`Nothing blocks it, ${n(w, "warning")}`)) : f2.length ? green(bold("This project should run here.")) : "Nothing to check in this folder. Is it a project?",
    dim(`${r.project.files.length} files read in ${(r.ms / 1e3).toFixed(1)} s${hidden ? `. Not shown: ${hidden} (--all)` : ""}`)
  );
  if (f2.some((x) => x.level !== "ok" && (x.fix?.command || x.fix?.apply)))
    out.push(dim(`Run "wontrun fix" to solve what can be solved automatically.`));
  return out.join("\n") + "\n";
}
function asMarkdown(r) {
  const f2 = r.findings, part = (l, t) => {
    const x = f2.filter((y) => y.level === l);
    return x.length ? `### ${t}

${x.map((y) => `- **${y.title}**${y.where ? ` (\`${y.where}\`)` : ""}${y.detail ? `  
  ${y.detail.replace(/\n/g, " ")}` : ""}${y.fix ? `  
  Fix: \`${y.fix.text}\`` : ""}`).join("\n")}
` : "";
  };
  return [
    "## wontrun report\n",
    part("problem", "Stops the project from running"),
    part("warning", "May cause trouble"),
    part("info", "Good to know"),
    `<details><summary>${count(f2, "ok")} checks are fine</summary>

${f2.filter((x) => x.level === "ok").map((x) => `- ${x.title}${x.detail ? ` (${x.detail})` : ""}`).join("\n")}

</details>`
  ].filter(Boolean).join("\n") + "\n";
}
function asGithub(r) {
  const e = (s) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A"), p = (s) => e(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
  return r.findings.filter((f2) => f2.level !== "ok").map((f2) => {
    const m = /^(.+?)(?::(\d+))?$/.exec(f2.where ?? "");
    return `::${f2.level === "problem" ? "error" : f2.level === "warning" ? "warning" : "notice"} ${f2.where && r.project.has(m[1]) ? `file=${p(m[1])}${m[2] ? `,line=${m[2]}` : ""},` : ""}title=${p(f2.title)}::${e([f2.detail, f2.fix && `Fix: ${f2.fix.text}`].filter(Boolean).join("\n") || f2.title)}`;
  }).join("\n");
}
function answers(e) {
  const out = ["", bold(e.answers.length ? "Why it failed" : "No known error matches exactly"), ""];
  e.answers.forEach((a, i) => {
    out.push(`  ${red(MARK.problem)} ${bold(a.what)}${e.answers.length > 1 && i ? dim("  (also possible)") : ""}`);
    if (a.why) out.push(wrap(a.why));
    if (a.fix) out.push(`    ${green("Fix:")} ${a.fix.text}`);
    if (a.at) out.push(dim(`    ${a.at}`));
    out.push("");
  });
  if (!e.answers.length) {
    if (e.line) out.push(`  The most important line is probably:`, `    ${yellow(e.line)}`, "");
    if (e.suspects.length)
      out.push(bold("These problems in the project could be the cause"), "", ...e.suspects.slice(0, 4).map((s) => finding(s) + "\n"));
    else out.push(wrap("The project itself looks fine here. The error may come from its own code.", 2), "");
  }
  return out.join("\n");
}
var color, setColor, c, red, yellow, green, blue, dim, bold, plain, MARK, PAINT, count, n, clean2, asJson;
var init_output = __esm({
  "src/output.ts"() {
    "use strict";
    color = !process.env.NO_COLOR && (!!process.env.FORCE_COLOR || !!process.stdout.isTTY);
    setColor = (v) => {
      color = v;
    };
    c = (n2) => (s) => color ? `\x1B[${n2}m${s}\x1B[0m` : s;
    red = c(31);
    yellow = c(33);
    green = c(32);
    blue = c(36);
    dim = c(2);
    bold = c(1);
    plain = process.platform === "win32" && !process.env.WT_SESSION && !process.env.TERM_PROGRAM && !process.env.TERM;
    MARK = plain ? { problem: "x", warning: "!", info: "i", ok: "+" } : { problem: "\u2717", warning: "!", info: "i", ok: "\u2713" };
    PAINT = { problem: red, warning: yellow, info: blue, ok: green };
    count = (f2, l) => f2.filter((x) => x.level === l).length;
    n = (k, one, many = one + "s") => `${k} ${k === 1 ? one : many}`;
    clean2 = (f2) => ({
      id: f2.id,
      level: f2.level,
      scope: f2.scope,
      title: f2.title,
      ...f2.detail ? { detail: f2.detail } : {},
      ...f2.where ? { where: f2.where } : {},
      ...f2.fix ? { fix: f2.fix.text } : {}
    });
    asJson = (r) => JSON.stringify(
      {
        tool: "wontrun",
        version: 1,
        problems: count(r.findings, "problem"),
        warnings: count(r.findings, "warning"),
        findings: r.findings.map(clean2)
      },
      null,
      2
    );
  }
});

// src/snapshot.ts
var snapshot_exports = {};
__export(snapshot_exports, {
  differences: () => differences,
  load: () => load,
  showDifferences: () => showDifferences,
  take: () => take
});
import { createHash } from "node:crypto";
import fs6 from "node:fs";
import os4 from "node:os";
import path9 from "node:path";
async function take(root) {
  const r = await inspect(root), p = r.project, versions = {}, tools = {}, settings = {}, services = {}, packages = {}, files = {}, git = {};
  for (const t of /* @__PURE__ */ new Set([...r.needs.map((n2) => n2.tool), ...p.named("package.json").length ? ["npm", manager(p, "").pm] : []]))
    versions[nameOf(t)] = installed(t)?.version ?? "not installed";
  if (process.versions.node && versions["Node.js"] === void 0) versions["Node.js"] = process.versions.node;
  const d = composeServices(p, r.env).length || which("docker") ? docker() : null;
  tools.Docker = !d?.installed ? "not installed" : d.running ? "running" : "not running";
  for (const t of ["git", "make", "gcc", "python3"])
    tools[t] = which(t) ? run(t, ["--version"]).out.match(/\d+\.\d+(?:\.\d+)?/)?.[0] ?? "installed" : "not installed";
  if (p.git) {
    const g = (...a) => run("git", a, { cwd: p.root }).out;
    git.branch = g("rev-parse", "--abbrev-ref", "HEAD");
    git.commit = g("rev-parse", "--short=10", "HEAD");
    git["changed files"] = String(g("status", "--porcelain", "--untracked-files=no").split("\n").filter(Boolean).length);
    git["core.autocrlf"] = g("config", "--get", "core.autocrlf") || "not set";
  }
  const names = /* @__PURE__ */ new Set([
    ...r.env.uses.filter((u) => !u.test).map((u) => u.name),
    ...r.env.dirs.flatMap((x) => [...r.env.example(x)?.vars.keys() ?? []]),
    ...["", ...r.env.dirs].flatMap((x) => r.env.files(x).flatMap((f2) => [...f2.vars.keys()]))
  ]);
  for (const n2 of [...names].sort()) {
    const v2 = [.../* @__PURE__ */ new Set(["", ...r.env.dirs])].map((x) => r.env.value(n2, x)).find((x) => x !== void 0);
    settings[n2] = v2 === void 0 ? "missing" : v2 === "" ? "empty" : placeholder(v2) ? "example value" : "set";
  }
  for (const t of targets(r.env))
    services[`${t.env} (${t.kind})`] = `${/^(localhost|127\.|\[?::1)/.test(t.host) ? "localhost" : composeServices(p, r.env).some((s) => s.name === t.host) ? t.host : "another host"}:${t.port}${/^(localhost|127\.)/.test(t.host) ? await openPort(t.port) ? ", answers" : ", no answer" : ""}`;
  for (const x of appPorts(p, r.env)) services[`port ${x.port}`] = await openPort(x.port) ? "in use" : "free";
  for (const f2 of p.named("package.json").filter((f3) => !isSide(f3)).slice(0, 30)) {
    const j = p.json(f2);
    for (const n2 of Object.keys({ ...j?.dependencies, ...j?.devDependencies })) {
      let v2 = "";
      for (let x = p.abs(dirOf(f2) || "."); ; x = path9.dirname(x)) {
        try {
          v2 = JSON.parse(fs6.readFileSync(path9.join(x, "node_modules", n2, "package.json"), "utf8")).version;
          break;
        } catch {
        }
        if (x === p.root || path9.dirname(x) === x) break;
      }
      packages[n2] = v2 || "not installed";
    }
  }
  const v = venvOf(p, "");
  if (v) for (const [k, x] of pyInstalled(v)) packages[`${k} (Python)`] = x;
  for (const f2 of [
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
      ".npmrc"
    )
  ].filter((f3) => !isSide(f3)).slice(0, 60)) {
    const t = p.text(f2);
    if (t !== null) files[f2] = sum(t);
  }
  let insensitive = false;
  try {
    const f2 = p.files.find((x) => /[a-z]/i.test(path9.basename(x)));
    if (f2) {
      const b = path9.basename(f2), o = b === b.toUpperCase() ? b.toLowerCase() : b.toUpperCase();
      insensitive = fs6.existsSync(path9.join(p.root, dirOf(f2), o)) && !p.files.includes(dirOf(f2) ? `${dirOf(f2)}/${o}` : o);
    }
  } catch {
  }
  const locale = Intl.DateTimeFormat().resolvedOptions();
  return {
    tool: "wontrun-snapshot",
    version: 1,
    project: p.json("package.json")?.name ?? path9.basename(p.root),
    machine: {
      system: `${{ win32: "Windows", darwin: "macOS", linux: WSL ? "Linux (WSL)" : "Linux" }[process.platform] ?? process.platform} ${os4.release()}`,
      processor: process.arch,
      "capital letters in file names": insensitive ? "ignored" : "matter",
      "memory (GB)": String(Math.round(os4.totalmem() / 1e9)),
      language: locale.locale,
      "time zone": locale.timeZone,
      NODE_ENV: process.env.NODE_ENV || "not set",
      NODE_OPTIONS: process.env.NODE_OPTIONS ? "set" : "not set",
      proxy: process.env.HTTPS_PROXY || process.env.https_proxy ? "set" : "not set",
      "active Python environment": process.env.VIRTUAL_ENV || process.env.CONDA_PREFIX ? "yes" : "no"
    },
    versions,
    tools,
    git,
    settings,
    services,
    packages,
    files,
    problems: r.findings.filter((f2) => f2.level === "problem" && f2.scope === "machine").map((f2) => ({ id: f2.id, title: f2.title }))
  };
}
function differences(a, b) {
  const out = [], each = (k, f2, none = "not there") => {
    for (const n2 of /* @__PURE__ */ new Set([...Object.keys(a[k]), ...Object.keys(b[k])])) {
      const x = a[k][n2] ?? none, y = b[k][n2] ?? none;
      if (x !== y) {
        const w = f2(n2, x, y);
        if (w) out.push({ what: n2, a: x, b: y, ...w });
      }
    }
  };
  const pre = (v) => /^0\./.test(v);
  each(
    "settings",
    (_n, x, y) => {
      const s = [x, y];
      return s.includes("set") ? { weight: s.includes("missing") ? 95 : 90, why: "Only one computer has a real value for this setting." } : { weight: 20 };
    },
    "missing"
  );
  each(
    "versions",
    (_n, x, y) => x === "not installed" || y === "not installed" || major(x) !== major(y) ? { weight: 92, why: "Another main version can change how everything behaves." } : two(x) !== two(y) ? { weight: 55 } : { weight: 25 },
    "not installed"
  );
  each(
    "services",
    (_n, x, y) => /answer/.test(x + y) && /no answer/.test(x) !== /no answer/.test(y) ? { weight: 94, why: "On one computer nothing answers there." } : { weight: 45 }
  );
  each(
    "packages",
    (_n, x, y) => x === "not installed" || y === "not installed" ? { weight: 88, why: "Missing on one computer." } : major(x) !== major(y) || pre(x) && two(x) !== two(y) ? { weight: 80, why: "Another main version." } : two(x) !== two(y) ? { weight: 48 } : { weight: 35 },
    "not installed"
  );
  each(
    "files",
    (n2, x, y) => n2 in LOCKS || /\.lock$|lock\.(json|yaml)$|go\.sum$/.test(n2) ? { weight: 85, why: "Different lockfiles install different packages." } : x === "not there" || y === "not there" ? { weight: 60 } : { weight: 58, why: "The file has different content." }
  );
  each(
    "git",
    (n2, x, y) => n2 === "commit" ? { weight: 90, why: "You aren't running the same code." } : n2 === "changed files" ? Number(x) || Number(y) ? { weight: 60, why: "Someone has changes that aren't committed." } : null : n2 === "core.autocrlf" ? {
      weight: x === "true" || y === "true" ? 40 : 8,
      why: "Git changes line endings on one computer. That can break shell scripts."
    } : { weight: 50 }
  );
  each(
    "tools",
    (n2, x, y) => n2 === "Docker" ? { weight: 70 } : x === "not installed" || y === "not installed" ? { weight: 50 } : { weight: 8 }
  );
  each(
    "machine",
    (n2, x, y) => n2 === "system" ? x.split(" ")[0] !== y.split(" ")[0] || /WSL/.test(x) !== /WSL/.test(y) ? { weight: 65, why: "Paths, line endings and shell commands differ between systems." } : { weight: 5 } : n2 === "processor" ? { weight: 62, why: "Native packages and Docker images differ between processors." } : n2 === "capital letters in file names" ? { weight: 64, why: "An import with wrong capital letters works on one computer and fails on the other." } : n2 === "NODE_ENV" ? { weight: 78, why: "npm leaves out development packages when this is production." } : /NODE_OPTIONS|proxy|Python/.test(n2) ? { weight: 42 } : n2 === "time zone" ? { weight: 22, why: "Matters for tests with dates." } : { weight: 6 }
  );
  return out.sort((x, y) => y.weight - x.weight || x.what.localeCompare(y.what));
}
function showDifferences(a, b, na, nb, all = false, md = false) {
  const d = differences(a, b), top = all ? d : d.filter((x) => x.weight >= 40), row = (x) => `  ${x.weight >= 75 ? red("\u25CF") : x.weight >= 40 ? yellow("\u25CF") : dim("\xB7")} ${bold(x.what)}
      ${na}: ${x.a}
      ${nb}: ${x.b}${x.why ? "\n" + dim(wrap(x.why, 6)) : ""}`;
  if (md)
    return `## ${na} and ${nb}

| | ${na} | ${nb} | Why it matters |
|---|---|---|---|
${top.map((x) => `| ${x.what} | ${x.a} | ${x.b} | ${x.why ?? ""} |`).join("\n")}
`;
  if (!d.length)
    return green("\nThe two computers look the same to this project. The cause is probably in the data, the account or the network.\n");
  const g = (t, l) => l.length ? [bold(t), "", ...l.map(row), ""] : [];
  return [
    "",
    ...g(
      "Most likely causes",
      top.filter((x) => x.weight >= 75)
    ),
    ...g(
      "Worth a look",
      top.filter((x) => x.weight >= 40 && x.weight < 75)
    ),
    ...all ? g(
      "Small differences",
      top.filter((x) => x.weight < 40)
    ) : [],
    ...[
      [na, a, b],
      [nb, b, a]
    ].flatMap(([n2, s, other]) => {
      const only = s.problems.filter((x) => !other.problems.some((y) => y.id === x.id));
      return only.length ? [bold(`Problems only on ${n2}`), "", ...only.map((x) => `  ${red("-")} ${x.title}`), ""] : [];
    }),
    ...!all && d.length > top.length ? [dim(`${d.length - top.length} small differences not shown (--all)`)] : []
  ].join("\n") + "\n";
}
function load(file) {
  let s;
  try {
    s = JSON.parse(fs6.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch (e) {
    throw new Error(`${file} can't be read: ${e.message}`);
  }
  if (s?.tool !== "wontrun-snapshot") throw new Error(`${file} isn't a wontrun snapshot. Create one with: wontrun snapshot`);
  const o = (v) => v && typeof v === "object" ? Object.fromEntries(
    Object.entries(v).map(([k, x]) => [
      String(k).replace(/[\u0000-\u001f\u007f-\u009f]/g, ""),
      String(x).replace(/[\u0000-\u001f\u007f-\u009f]/g, "").slice(0, 300)
    ])
  ) : {};
  return {
    ...s,
    machine: o(s.machine),
    versions: o(s.versions),
    tools: o(s.tools),
    git: o(s.git),
    settings: o(s.settings),
    services: o(s.services),
    packages: o(s.packages),
    files: o(s.files),
    problems: Array.isArray(s.problems) ? s.problems.map((x) => ({
      id: String(x?.id),
      title: String(x?.title).replace(/[\u0000-\u001f\u007f-\u009f]/g, "").slice(0, 300)
    })) : []
  };
}
var sum, major, two;
var init_snapshot = __esm({
  "src/snapshot.ts"() {
    "use strict";
    init_deps();
    init_engine();
    init_env();
    init_project();
    init_output();
    init_runtimes();
    init_services();
    init_sys();
    sum = (t) => createHash("sha256").update(t.replace(/\r\n/g, "\n")).digest("hex").slice(0, 12);
    major = (v) => v.split(".")[0];
    two = (v) => v.split(".").slice(0, 2).join(".");
  }
});

// src/cli.ts
init_engine();
init_env();
import { spawn as spawn2 } from "node:child_process";
import fs7 from "node:fs";
import path10 from "node:path";

// src/explain.ts
import path8 from "node:path";

// src/rules.ts
init_deps();
init_install();
init_project();
init_runtimes();
init_services();
init_sys();
import path7 from "node:path";
var f = (text, command, cwd, safe = false) => ({ text, ...command ? { command, cwd, safe } : {} });
var pmFix = (c2) => {
  const m = manager(c2.r.project, c2.dir), cmd = installCommand(m.pm, !!m.lock);
  return f(cmd.join(" "), cmd, c2.r.project.abs(m.root || c2.dir || "."), true);
};
var allDeps = (c2) => Object.assign(
  {},
  ...c2.r.project.named("package.json").map((x) => {
    const j = c2.r.project.json(x);
    return { ...j?.dependencies, ...j?.devDependencies, ...j?.optionalDependencies };
  })
);
var pkgOf = (s) => s.startsWith("@") ? s.split("/").slice(0, 2).join("/") : s.split("/")[0];
var from = (c2, ...ids) => c2.r.findings.find((x) => x.level !== "ok" && ids.some((i) => x.id.startsWith(i)));
var PY = {
  cv2: "opencv-python",
  PIL: "pillow",
  yaml: "PyYAML",
  bs4: "beautifulsoup4",
  sklearn: "scikit-learn",
  skimage: "scikit-image",
  dotenv: "python-dotenv",
  dateutil: "python-dateutil",
  jwt: "PyJWT",
  Crypto: "pycryptodome",
  OpenSSL: "pyOpenSSL",
  serial: "pyserial",
  MySQLdb: "mysqlclient",
  psycopg2: "psycopg2-binary",
  google: "google-cloud (choose the part you need)",
  attr: "attrs",
  docx: "python-docx",
  pptx: "python-pptx",
  fitz: "PyMuPDF",
  telegram: "python-telegram-bot",
  discord: "discord.py",
  magic: "python-magic",
  usb: "pyusb",
  zmq: "pyzmq",
  git: "GitPython",
  jose: "python-jose",
  multipart: "python-multipart",
  slugify: "python-slugify",
  rest_framework: "djangorestframework",
  corsheaders: "django-cors-headers",
  environ: "django-environ",
  decouple: "python-decouple",
  pkg_resources: "setuptools",
  speech_recognition: "SpeechRecognition",
  win32api: "pywin32",
  flask_sqlalchemy: "Flask-SQLAlchemy",
  flask_cors: "Flask-Cors"
};
var ABI = {
  83: "14",
  93: "16",
  108: "18",
  111: "19",
  115: "20",
  120: "21",
  127: "22",
  131: "23",
  137: "24",
  141: "25"
};
var service = (c2, port, host = "localhost") => {
  const { project: p, env } = c2.r, svc = composeServices(p, env), known = from(c2, `service.port:`, "service.compose", `service.down:${port}`, "docker.stopped", "docker.missing"), s = svc.find((x) => x.ports.some((q) => q.host === port || q.inside === port)), t = targets(env).find((x) => x.port === port), kind = t?.kind ?? {
    5432: "PostgreSQL",
    3306: "MySQL",
    6379: "Redis",
    27017: "MongoDB",
    5672: "RabbitMQ",
    9092: "Kafka",
    9200: "Elasticsearch"
  }[port];
  if (known && (t || s))
    return {
      what: known.title,
      why: [`Something in the program tried to connect to ${host}:${port} and nobody answered.`, known.detail].filter(Boolean).join(" "),
      fix: known.fix,
      at: known.where,
      sure: 0.97
    };
  if (s) {
    const d = docker(), cmd = [...d.compose ?? ["docker", "compose"], "up", "-d", s.name];
    return {
      what: `${s.name} from ${s.file} isn't running`,
      why: `The program tried to connect to ${host}:${port}.`,
      fix: d.installed && !d.running ? f(startDocker()) : f(cmd.join(" "), cmd, p.abs(dirOf(s.file) || "."), true),
      at: s.file,
      sure: 0.95
    };
  }
  return {
    what: kind ? `${kind} isn't running on port ${port}` : `Nothing is listening on port ${port}`,
    why: `The program tried to connect to ${host}:${port}.${t ? ` The address comes from ${t.env} in ${t.file}.` : ""}`,
    fix: f(kind ? startLocal(kind) : `Start the program that should answer on port ${port} first.`),
    sure: 0.85
  };
};
var busy = (c2, port) => {
  const h = holderOf(port), d = docker(), box = d.ports.get(port), own = h?.command && h.command.includes(c2.r.project.root);
  return {
    what: `Port ${port} is already in use${box ? ` by the Docker container ${box.name}` : h ? ` by ${h.name}` : ""}`,
    why: box ? void 0 : h ? `Process ${h.pid}${h.command ? `: ${h.command}` : ""}.${own ? " It belongs to this project, so an earlier start is probably still running." : ""}` : "Often it's an earlier start of the same project that is still running.",
    fix: f(box ? `docker stop ${box.name}` : h ? stop(h.pid) : WIN ? `netstat -ano | findstr :${port}` : `lsof -i :${port}`),
    sure: 0.96
  };
};
var setting = (c2, name, sure = 0.93) => {
  if (!/_|KEY|URL|SECRET|TOKEN|HOST|PORT/.test(name) || /^(ERR_|E[A-Z]+$|NODE_|SIG|HTTP|TS\d)/.test(name)) return null;
  const u = c2.r.env.uses.find((x) => x.name === name && !x.test), v = c2.r.env.value(name, u?.dir ?? c2.dir), ex = c2.r.env.example(u?.dir ?? c2.dir), files = c2.r.env.files(u?.dir ?? c2.dir);
  if (v)
    return {
      what: `${name} is set, but the program doesn't see it`,
      why: `It is in ${files.find((x) => x.vars.has(name))?.file ?? "your terminal"}. Plain Node.js and Python don't read .env files by themselves, and the file must be in the folder the command starts from.`,
      fix: f("Load the file when starting (node --env-file=.env \u2026), or start from the folder where .env is."),
      at: u ? `${u.file}:${u.line}` : void 0,
      sure: 0.75
    };
  return {
    what: `${name} isn't set`,
    why: `${u ? `The code reads it in ${u.file}:${u.line}.` : ""}${ex?.vars.has(name) ? ` ${ex.file} lists it.` : ""}`.trim() || void 0,
    fix: files.length ? f(
      files.some((x) => x.vars.has(name)) ? `Fill in ${name} in ${files.find((x) => x.vars.has(name)).file}` : `Add ${name}=\u2026 to ${files.at(-1).file}`
    ) : ex ? from(c2, "env.file")?.fix ?? f(`Copy ${ex.file} to .env and fill in your values`) : f(`Create a .env file with ${name}=\u2026`),
    at: u ? `${u.file}:${u.line}` : void 0,
    sure
  };
};
var versionOf = (c2, tool) => c2.r.findings.find((x) => x.id === `version.${tool}` && x.level !== "ok");
var needsVersion = (c2, tool, name, want, why) => ({
  what: `This needs ${name} ${want}${installed(tool) ? `, and you have ${installed(tool).version}` : ""}`,
  why,
  fix: versionOf(c2, tool)?.fix ?? (/\d/.test(want) ? f(switchTo(tool, want.replace(/[^\d.]/g, ""))) : howTo(tool) ? f(howTo(tool)) : null)
});
function place(c2) {
  let hit = null;
  for (const m of c2.text.matchAll(/(?:File "|--> |\(|^|\s|file:\/\/)((?:[A-Za-z]:)?[^\s"'():]+\.\w{1,5})(?:", line |:|\()(\d+)/gm)) {
    const abs = path7.resolve(c2.r.project.root, c2.dir, m[1]), rel = path7.relative(c2.r.project.root, abs).replace(/\\/g, "/");
    if (!rel.startsWith("..") && !path7.isAbsolute(rel) && !/node_modules|site-packages|\.venv|(^|\/)vendor\//.test(rel) && c2.r.project.files.includes(rel)) {
      const at = `${rel}:${m[2]}`;
      if (/File "/.test(m[0])) hit = at;
      else return hit ?? at;
    }
  }
  return hit;
}
var RULES2 = [
  // Mistakes in the code itself. Every other rule is more certain than this one.
  [
    "code",
    /(?:^|\n)\s*(?:Uncaught )?(TypeError|ReferenceError|SyntaxError|RangeError|IndentationError|TabError|NameError|AttributeError|ValueError|IndexError|NoMethodError|NameError|AssertionError|KeyError|ZeroDivisionError)\b[^\n]*|error(?:\[E\d+\])?: (?!could not|failed)[^\n]+\n\s*-->[^\n]+|error TS\d+: [^\n]+|(?:^|\n)\S+\.go:\d+:\d+: [^\n]+|PHP (?:Parse|Fatal) error: [^\n]+/,
    (m, c2) => {
      const at = place(c2);
      return at ? {
        what: `This looks like a mistake in the code, not in your setup: ${at}`,
        why: m[0].trim().split("\n")[0].slice(0, 220),
        sure: 0.5
      } : null;
    }
  ],
  // Ports and connections
  [
    "port",
    /(?:EADDRINUSE|[Aa]ddress already in use|[Pp]ort \d+ is (?:already )?(?:in use|allocated|being used)|bind: Only one usage|WinError 10048|port is already allocated)/,
    (_m, c2) => {
      const all = [
        ...c2.text.matchAll(/(?:EADDRINUSE[^\n]*?:|0\.0\.0\.0:|127\.0\.0\.1:|\[::\]:|localhost:|[Pp]ort:?\s+|:::)(\d{2,5})\b/g)
      ].map((x) => +x[1]);
      const port = all[0] ?? (/(manage\.py|django|uvicorn|gunicorn)/.test(c2.text + c2.cmd.join(" ")) ? 8e3 : /flask/i.test(c2.text) ? 5e3 : 0);
      return port ? busy(c2, port) : { what: "Another program already uses the port", fix: f("Stop the other program, or start this one on another port.") };
    }
  ],
  [
    "dockerhost",
    /(?:getaddrinfo (?:ENOTFOUND|EAI_AGAIN)|could not translate host name|Unknown (?:MySQL server )?host|Name or service not known|no such host|nodename nor servname provided|php_network_getaddresses)[^\n]*?["' :]([a-z][\w.-]*)/i,
    (m, c2) => {
      const all = new Set(composeServices(c2.r.project, c2.r.env).map((x) => x.name)), name = [...c2.text.matchAll(/["' :/@]([a-z][\w-]{1,40})(?=["' :,\n)]|$)/gi)].map((x) => x[1]).find((x) => all.has(x)) ?? m[1];
      const g = c2.r.findings.find((x) => x.id.startsWith("service.dockername") && x.data?.host === name);
      if (g) return { what: g.title, why: g.detail, fix: g.fix, at: g.where, sure: 0.98 };
      if (all.has(name))
        return {
          what: `"${name}" is a Docker service name, which only exists inside Docker`,
          why: "The program runs on your computer, where that name means nothing.",
          fix: f(`Use localhost instead of ${name} in your settings, or start the app with docker compose.`),
          sure: 0.95
        };
      if (/^[a-z][a-z0-9_-]*$/i.test(name) && name !== "localhost")
        return {
          what: `"${name}" isn't a real address. It looks like the name of a Docker service`,
          why: "Such names only work between Docker containers. A program that runs directly on your computer can't use them.",
          fix: f(`In your settings, use localhost instead of ${name}, with the port that Docker publishes.`),
          sure: 0.75
        };
      return {
        what: `The address "${name}" can't be found`,
        why: "Either the name is wrong, or this computer has no internet or VPN connection.",
        fix: f("Check the address in your settings and your connection."),
        sure: 0.7
      };
    }
  ],
  [
    "refused",
    /ECONNREFUSED|[Cc]onnection refused|actively refused|Can't reach database server|MongooseServerSelectionError|MongoServerSelectionError|could not connect to server|Can't connect to (?:local )?MySQL server/,
    (_m, c2) => {
      const x = /(?:ECONNREFUSED\s+|server at [`"']?|connect(?:ion)? to (?:server at )?[`"']?|dial tcp |host[= ]"?|Error \d+ connecting to )([\w.:[\]-]+?)[`"']?(?:[,:]?\s*(?:\([^)]*\),?\s*)?(?:port\s*[= ]?\s*|:))[`"']?(\d{2,5})/.exec(
        c2.text
      ) ?? /(127\.0\.0\.1|localhost|\[?::1\]?)[`"']?:[`"']?(\d{2,5})/.exec(c2.text);
      if (x) return service(c2, +x[2], x[1]);
      const t = targets(c2.r.env)[0];
      if (/[Mm]ongo/.test(c2.text)) return service(c2, 27017);
      if (/MySQL|SQLSTATE\[HY000\] \[2002\]/.test(c2.text)) return service(c2, 3306);
      return t ? service(c2, t.port, t.host) : { what: "A service that the program needs isn't running", fix: f("Start the database or server it connects to."), sure: 0.6 };
    }
  ],
  // Database logins and contents
  [
    "dbauth",
    /password authentication failed for user "?([\w-]+)|Access denied for user '([\w-]+)'|P1000[\s\S]{0,200}?`?(\w+)?|WRONGPASS|NOAUTH|Authentication failed\.[\s\S]{0,60}Mongo/,
    (m, c2) => {
      const t = targets(c2.r.env)[0], shadow = from(c2, "service.shadow");
      return shadow ? {
        what: shadow.title,
        why: "That is why the password is refused: you are talking to a different database than the project's.",
        fix: shadow.fix,
        at: shadow.where,
        sure: 0.95
      } : {
        what: `The database refuses the password${m[1] || m[2] ? ` of user "${m[1] || m[2]}"` : ""}`,
        why: `${t ? `The address comes from ${t.env} in ${t.file}:${t.line}.` : ""} If you changed the password in a Docker file later, note that the old one stays in the existing volume.`.trim(),
        fix: f(
          "Correct the user and password in your settings. To recreate a Docker database from scratch (deletes its data): docker compose down -v"
        ),
        at: t && `${t.file}:${t.line}`
      };
    }
  ],
  [
    "dbmissing",
    /database "([\w-]+)" does not exist|Unknown database '([\w-]+)'|P1003[\s\S]{0,120}?`([\w-]+)`/,
    (m) => {
      const n2 = m[1] || m[2] || m[3], my = !!m[2];
      return {
        what: `The database "${n2}" doesn't exist yet`,
        why: "The server is running and the login works, but nobody has created this database.",
        fix: f(
          my ? `mysql -u root -p -e "CREATE DATABASE ${n2}"` : which("createdb") ? `createdb ${n2}` : `docker compose exec <database service> createdb -U postgres ${n2}`
        )
      };
    }
  ],
  [
    "dbrole",
    /role "([\w-]+)" does not exist/,
    (m) => ({
      what: `PostgreSQL has no user called "${m[1]}"`,
      why: "Without a user in the address, your computer's user name is used.",
      fix: f(`createuser -s ${m[1]}, or put the right user in your database address`)
    })
  ],
  [
    "migrate",
    /relation "([\w."]+)" does not exist|no such table: ([\w.]+)|Table '([\w.]+)' doesn't exist|P2021|PendingMigrationError|unapplied migration|Base table or view not found/,
    (m, c2) => {
      const d = allDeps(c2), p = c2.r.project, t = m[1] || m[2] || m[3], cmd = p.named("schema.prisma").length ? "npx prisma migrate dev" : p.named("manage.py").length ? "python manage.py migrate" : d["drizzle-kit"] ? "npx drizzle-kit migrate" : d.typeorm ? "npx typeorm migration:run" : d.knex ? "npx knex migrate:latest" : d.sequelize ? "npx sequelize-cli db:migrate" : p.has("bin/rails") ? "bin/rails db:migrate" : p.has("artisan") ? "php artisan migrate" : p.named("alembic.ini").length ? "alembic upgrade head" : "";
      return {
        what: `The database is there, but its tables haven't been created${t ? ` (${t.replace(/"/g, "")} is missing)` : ""}`,
        fix: f(cmd || "Run the project's database migrations.")
      };
    }
  ],
  [
    "dbssl",
    /server does not support SSL|SSL connection has been closed|no pg_hba\.conf entry for host[^\n]*(?:no encryption|SSL off)/,
    (m) => /not support/.test(m[0]) ? {
      what: "The program wants an encrypted connection, but the local database has none",
      fix: f("Add ?sslmode=disable to the database address, or turn SSL off in development.")
    } : { what: "The database only accepts encrypted connections", fix: f("Add ?sslmode=require to the database address.") }
  ],
  // Prisma
  [
    "prismagen",
    /@prisma\/client did not initialize yet|Cannot find module '\.prisma\/client|PrismaClientInitializationError[\s\S]{0,300}generate/,
    (_m, c2) => ({
      what: "The Prisma client hasn't been generated",
      fix: f("npx prisma generate", ["npx", "prisma", "generate"], c2.r.project.abs(c2.dir || "."), true)
    })
  ],
  [
    "prismaengine",
    /Query [Ee]ngine library for current platform "([\w.-]+)"|Prisma Client could not locate the Query Engine for runtime "([\w.-]+)"/,
    (m) => ({
      what: `Prisma was generated for another system, not for ${m[1] || m[2]}`,
      why: "This happens when node_modules is copied between computers or into Docker.",
      fix: f(`Add binaryTargets = ["native", "${m[1] || m[2]}"] to the generator in schema.prisma, then: npx prisma generate`)
    })
  ],
  ["prismaenv", /Environment variable not found: ([A-Z_]\w*)/, (m, c2) => setting(c2, m[1], 0.97)],
  // Native packages for another system
  [
    "native",
    /Cannot find (?:module|native binding)[^\n]*?['"]?(@rollup\/rollup-[\w-]+|@esbuild\/[\w-]+|@next\/swc-[\w-]+|@swc\/core-[\w-]+|@tailwindcss\/oxide-[\w-]+|@rolldown\/binding-[\w-]+|@biomejs\/cli-[\w-]+|lightningcss[\w./-]*node)|You installed esbuild for another platform|"([@\w/-]+)" could not be found, and is needed by esbuild|invalid ELF header|not a valid Win32 application|mach-o[^\n]*(?:incompatible architecture|wrong architecture)|ERR_DLOPEN_FAILED(?![\s\S]*NODE_MODULE_VERSION)/,
    (m, c2) => {
      const g = from(c2, "node.platform", "node.lockplatform", "node.optional"), pm = manager(c2.r.project, c2.dir), cmd = installCommand(pm.pm, !!pm.lock);
      return g ? { what: g.title, why: g.detail, fix: g.fix, sure: 0.98 } : {
        what: `The installed packages don't fit this system${m[1] ? `: ${m[1]} is missing` : ""}`,
        why: "Either node_modules was copied from another computer, or npm skipped an optional package (a known bug).",
        fix: f(
          `Delete node_modules${pm.pm === "npm" ? " and package-lock.json, then run: npm install" : `, then run: ${cmd.join(" ")}`}`
        ),
        sure: 0.93
      };
    }
  ],
  [
    "abi",
    /NODE_MODULE_VERSION (\d+)[\s\S]{0,200}?NODE_MODULE_VERSION (\d+)/,
    (m, c2) => ({
      what: `A native package was built for Node.js ${ABI[m[1]] ?? "?"}, but you now use Node.js ${ABI[m[2]] ?? "?"}`,
      why: "You changed the Node.js version after installing.",
      fix: f("npm rebuild", ["npm", "rebuild"], c2.r.project.abs(c2.dir || "."), true)
    })
  ],
  // Node.js modules
  [
    "module",
    /Cannot find (?:module|package) ['"]([^'"\n]+)['"]|Module not found:(?: Error:)? Can't resolve ['"]([^'"\n]+)['"]|Failed to resolve import ["']([^"'\n]+)["']|Could not resolve ["']([^"'\n]+)["']/,
    (m, c2) => {
      const n2 = m[1] || m[2] || m[3] || m[4], p = c2.r.project;
      if (/^(node:|\.prisma)/.test(n2))
        return n2.startsWith("node:") ? needsVersion(c2, "node", "a newer", "version of Node.js", `${n2} doesn't exist in yours.`) : null;
      if (/^[./~@]\/|^\.|^[/\\]|^[A-Za-z]:\\/.test(n2)) {
        const want = n2.replace(/^(\.\.?\/|[~@]\/)+/, "").toLowerCase().replace(/\.\w+$/, ""), hit = !path7.isAbsolute(n2) && p.files.find((x) => {
          const y = x.toLowerCase().replace(/\.\w+$/, "").replace(/\/index$/, "");
          return y.endsWith(want) && !x.replace(/\.\w+$/, "").replace(/\/index$/, "").endsWith(n2.replace(/^(\.\.?\/|[~@]\/)+/, "").replace(/\.\w+$/, ""));
        });
        if (hit)
          return {
            what: `The file is called ${path7.basename(hit)}, but the code asks for ${path7.basename(n2)}`,
            why: "Capital letters matter on Linux and in Docker. On Windows and most Macs they don't, so it works there.",
            fix: f(`Write the import exactly like the file name: ${hit}`),
            sure: 0.95
          };
        if (/[/\\](dist|build|out|generated|\.next)[/\\]/.test(n2)) {
          const sc = p.json("package.json")?.scripts ?? {};
          return {
            what: "The project has to be built before it can start",
            why: `${path7.isAbsolute(n2) ? path7.relative(p.root, n2) : n2} is a file that the build creates.`,
            fix: sc.build ? f("npm run build", ["npm", "run", "build"], p.root, true) : f("Run the project's build step first."),
            sure: 0.9
          };
        }
        return {
          what: `The file ${path7.isAbsolute(n2) ? tidyPath(n2) : n2} doesn't exist`,
          why: c2.cmd[0] === "node" ? "Check the path and the folder you are in." : "It may be generated by a build step, or missing from Git.",
          sure: 0.6
        };
      }
      const name = pkgOf(n2), d = allDeps(c2);
      if (d[name]) return { what: `${name} is listed in package.json, but isn't installed`, fix: pmFix(c2), sure: 0.95 };
      if (!p.named("package.json").length)
        return {
          what: `The package ${name} isn't installed`,
          why: `If the project's package.json lists it, run npm install in the project's folder. If not, add it with the command below.`,
          fix: f(`npm install ${name}`),
          sure: 0.88
        };
      const pm = manager(p, c2.dir).pm, add = [pm, pm === "npm" ? "install" : "add", name];
      return {
        what: `${name} is used in the code, but it's missing from package.json`,
        why: "It may be installed on the author's computer by accident, for example as a part of another package.",
        fix: f(add.join(" "), add, p.abs(c2.dir || ".")),
        sure: 0.88
      };
    }
  ],
  [
    "esm",
    /require\(\) of ES Module ([^\s]+)[\s\S]*?not supported|ERR_REQUIRE_ESM/,
    (m, c2) => {
      const n2 = /node_modules[/\\]((?:@[^/\\]+[/\\])?[^/\\]+)/.exec(m[1] ?? c2.text)?.[1];
      return {
        what: `${n2 ?? "A package"} only supports import, but it is loaded with require()`,
        why: "Its newer versions dropped the old format. Node.js 22.12 and later can load both.",
        fix: f(`Use Node.js 22.12 or newer${n2 ? `, or install the last version of ${n2} that supports require()` : ""}.`)
      };
    }
  ],
  [
    "import",
    /Cannot use import statement outside a module|Unexpected token 'export'/,
    () => ({
      what: "The file uses import, but Node.js treats it as the older module type",
      fix: f('Add "type": "module" to package.json, or rename the file to .mjs. For TypeScript, start it with: npx tsx file.ts')
    })
  ],
  [
    "esmrequire",
    /ReferenceError: (require|module|exports|__dirname|__filename) is not defined(?: in ES module scope)?/,
    (m, c2) => ({
      what: `The file uses ${m[1]}, which newer JavaScript modules don't have`,
      why: 'It counts as a new module because of its .mjs name, or because package.json has "type": "module".',
      fix: f(
        /dirname|filename/.test(m[1]) ? `Use import.meta.${m[1] === "__dirname" ? "dirname" : "filename"} instead (Node.js 20.11 or newer).` : "Rename the file to .cjs, or replace require with import."
      ),
      at: place(c2) ?? void 0
    })
  ],
  [
    "asgi",
    /Could not import module "([\w.]+)"|Error loading ASGI app\. Attribute "(\w+)" not found in module "([\w.]+)"|Failed to find (?:Flask )?application or factory|Could not locate a Flask application|Error: Could not import '([\w.]+)'/,
    (m, c2) => {
      const p = c2.r.project, app = p.files.map((x) => ({
        x,
        v: x.endsWith(".py") && !/test/.test(x) ? /^(\w+)\s*(?::\s*\w+)?\s*=\s*(FastAPI|Flask|Starlette)\(/m.exec(p.text(x) ?? "") : null
      })).find((x) => x.v);
      if (!app)
        return {
          what: `Python can't find the module ${m[1] || m[3] || m[4] || "with your app"}`,
          why: "Start the command from the folder that contains it."
        };
      const mod = app.x.replace(/\.py$/, "").replace(/\//g, ".");
      return {
        what: `The app isn't where the command looks. It is in ${app.x}`,
        fix: f(app.v[2] === "Flask" ? `flask --app ${mod} run` : `uvicorn ${mod}:${app.v[1]} --reload`)
      };
    }
  ],
  [
    "openssl",
    /ERR_OSSL_EVP_UNSUPPORTED|digital envelope routines::unsupported/,
    (_m, c2) => ({
      what: `The project's build tool is too old for Node.js ${installed("node")?.version ?? "17 and later"}`,
      why: "Old webpack versions use a kind of encryption that newer Node.js versions have turned off.",
      fix: f(
        `${WIN ? "set" : "export"} NODE_OPTIONS=--openssl-legacy-provider  (quick), or update webpack or react-scripts to version 5 (better)`
      ),
      sure: c2 ? 0.96 : 0
    })
  ],
  [
    "oldnode",
    /(fetch|crypto|File|FormData|structuredClone|ReadableStream|CustomEvent|WebSocket) is not defined|(crypto\.hash|\w+\.(?:toSorted|toReversed|findLast|at|hasOwn|replaceAll|groupBy|withResolvers)|styleText|getRandomValues) is not a function|SyntaxError: Unexpected token '(?:\?\?=|\|\|=|\?|\.|\?\?)'|does not provide an export named '(styleText|parseArgs|parseEnv|registerHooks)'|(?:bad option|not allowed in NODE_OPTIONS)/,
    (m, c2) => {
      const v = versionOf(c2, "node"), have = installed("node")?.version ?? "", need = m[1] === "WebSocket" ? "22" : m[2] === "crypto.hash" || m[3] ? "20.12" : m[1] === "crypto" || m[1] === "File" ? "20" : "18";
      if (!v && have && +have.split(".")[0] >= 22) return null;
      return {
        what: `Your Node.js ${have} is too old for this code`,
        why: `${m[1] || m[2] || m[3] || "It uses syntax that"} ${m[1] || m[2] || m[3] ? "exists only" : "is only understood"} from Node.js ${need}.`,
        fix: v?.fix ?? f(switchTo("node", "22"))
      };
    }
  ],
  [
    "heap",
    /JavaScript heap out of memory/,
    () => ({ what: "Node.js ran out of memory", fix: f(`${WIN ? "set" : "export"} NODE_OPTIONS=--max-old-space-size=4096`) })
  ],
  [
    "watchers",
    /ENOSPC: System limit for number of file watchers/,
    () => ({
      what: "Linux has reached its limit for watching files",
      why: "The disk isn't full, although the message looks like it.",
      fix: f("echo fs.inotify.max_user_watches=524288 | sudo tee -a /etc/sysctl.conf && sudo sysctl -p"),
      sure: 0.99
    })
  ],
  [
    "disk",
    /ENOSPC|[Nn]o space left on device|There is not enough space on the disk/,
    () => ({ what: "The disk is full", fix: f("Free some space. Good places to start: docker system prune, npm cache clean --force") })
  ],
  // npm and friends
  [
    "npmscript",
    /[Mm]issing script:? "?([\w:.-]+)"?|ERR_PNPM_NO_SCRIPT[^\n]*?([\w:.-]+)$|Command "([\w:.-]+)" not found/m,
    (m, c2) => {
      const n2 = m[1] || m[2] || m[3], sc = Object.keys(c2.r.project.json(c2.dir ? `${c2.dir}/package.json` : "package.json")?.scripts ?? {}), same = {
        start: ["dev", "serve", "develop", "preview"],
        dev: ["start", "develop", "serve", "watch"],
        test: ["test:unit", "tests"],
        serve: ["dev", "start"]
      }[n2]?.find((x) => sc.includes(x)) ?? sc.find((x) => x.includes(n2) || n2.includes(x)), other = c2.r.project.named("package.json").find((x) => x !== "package.json" && c2.r.project.json(x)?.scripts?.[n2]);
      if (!sc.length && !c2.r.project.has("package.json"))
        return {
          what: `There is no script called "${n2}", because this folder has no package.json`,
          fix: f(
            c2.r.project.named("package.json")[0] ? `cd ${dirOf(c2.r.project.named("package.json")[0])}` : "Go to the project's folder first."
          )
        };
      return {
        what: `There is no script called "${n2}"`,
        why: other && !same ? `${other} has one.` : sc.length ? `Available: ${sc.slice(0, 10).join(", ")}.` : void 0,
        fix: same ? f(`npm run ${same}`) : other ? f(`cd ${dirOf(other)}, then: npm run ${n2}`) : null
      };
    }
  ],
  [
    "npmci",
    /npm (?:ERR!|error)[^\n]*(?:can only install packages when your package\.json and package-lock\.json|EUSAGE)/,
    (_m, c2) => ({
      what: "package.json and package-lock.json don't match",
      why: from(c2, "node.lockdrift")?.detail,
      fix: f("npm install", ["npm", "install"], c2.r.project.abs(c2.dir || "."), true)
    })
  ],
  [
    "eresolve",
    /ERESOLVE[\s\S]{0,1500}?(?:peer |Could not resolve dependency:[\s\S]*?peer )(\S+?)@"([^"]+)" from ((?:@[\w.-]+\/)?[\w.-]+)@/,
    (m) => ({
      what: `${m[3]} wants ${m[1]} ${m[2]}, but the project uses another version`,
      why: "npm stops when two packages ask for versions that don't fit together.",
      fix: f(`Install a version of ${m[3]} that supports your ${m[1]}. To continue anyway: npm install --legacy-peer-deps`)
    })
  ],
  [
    "registryauth",
    /(?:E401|E403|code E404[\s\S]{0,300}?'(@[\w-]+\/[\w.-]+))|401 Unauthorized[^\n]*npm|Unable to authenticate, need/,
    (m, c2) => {
      const rc = c2.r.project.text(".npmrc") ?? "", v = /\$\{(\w+)\}/.exec(rc)?.[1];
      return {
        what: m[1] ? `${m[1]} isn't public, or doesn't exist` : "The package registry didn't accept your login",
        why: v ? `.npmrc reads the login from ${v}${process.env[v] ? "" : ", which isn't set in this terminal"}.` : "The project uses private packages.",
        fix: f(v && !process.env[v] ? `Set ${v} to your access token` : "npm login, or ask the team for an access token")
      };
    }
  ],
  [
    "etarget",
    /(?:ETARGET|No matching version found for) ([^\s.]+@[^\s]+?)\.?(?:\s|$)/,
    (m) => ({
      what: `${m[1]} doesn't exist`,
      why: "The version was never published, was removed, or your registry mirror doesn't have it yet.",
      fix: f("Correct the version in package.json.")
    })
  ],
  [
    "integrity",
    /EINTEGRITY|integrity checksum failed/,
    () => ({
      what: "A downloaded package is damaged, or differs from the lockfile",
      fix: f("npm cache clean --force, then install again. If it stays, delete package-lock.json's entry for that package.")
    })
  ],
  [
    "eperm",
    /(?:EPERM|EBUSY): [\s\S]{0,40}?(?:operation not permitted|resource busy)/,
    (_m, c2) => ({
      what: "Another program is holding a file that has to change",
      why: from(c2, "machine.sync")?.detail ?? "Usually an editor, a dev server that is still running, or a virus scanner.",
      fix: f("Stop running dev servers, close the editor and try again.")
    })
  ],
  [
    "eacces",
    /EACCES: permission denied[^\n]*?'([^']+)'|EACCES[^\n]*(\d+\.\d+\.\d+\.\d+|::):(\d+)/,
    (m, c2) => m[3] ? {
      what: `Port ${m[3]} needs administrator rights`,
      why: "Ports below 1024 are protected.",
      fix: f("Use a port above 1024, for example 3000.")
    } : {
      what: `You aren't allowed to change ${tidyPath(m[1])}`,
      why: "It was probably created with sudo or by Docker.",
      fix: from(c2, "machine.root", "machine.npmcache")?.fix ?? f(
        /lib\/node_modules/.test(m[1]) ? "Don't use sudo with npm install -g. Install Node.js with a version manager such as fnm or nvm." : `sudo chown -R $(id -u):$(id -g) "${tidyPath(path7.dirname(m[1]))}"`
      )
    }
  ],
  [
    "gyppython",
    /gyp ERR! find Python(?:[\s\S]*?(?:not found|could not be))|gyp ERR! stack Error: Could not find any Python/,
    () => ({ what: "A package has to be compiled, and that needs Python", fix: f(switchTo("python", "3.12")) })
  ],
  [
    "gypvs",
    /gyp ERR! find VS|Could not find any Visual Studio installation|Microsoft Visual C\+\+ 14\.0 or greater is required|link\.exe` not found/,
    () => ({
      what: "A package has to be compiled, and that needs Microsoft's C++ tools",
      fix: f(
        'winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"'
      )
    })
  ],
  [
    "compiler",
    /(?:make|cc|gcc|g\+\+|cl): (?:not found|command not found|No such file)|not found: make|linker `cc` not found|C compiler cannot create executables|exec: "gcc": executable file not found|command '(?:x86_64-linux-gnu-)?gcc' failed: No such file/,
    () => ({ what: "Something has to be compiled, and there is no C compiler", fix: f(MAC ? "xcode-select --install" : howTo("gcc")) })
  ],
  [
    "nextlock",
    /Unable to acquire lock at ([^\s,]+)|Another next (?:dev|build) (?:server )?(?:instance )?is (?:already )?running/,
    () => ({
      what: "Next.js is already running for this project",
      fix: f("Stop the other one. If none is running, delete .next/dev/lock (or .next/lock).")
    })
  ],
  // Settings
  [
    "setting",
    /KeyError: '([A-Z][A-Z0-9_]{2,})'|ImproperlyConfigured: Set the ([A-Z][A-Z0-9_]+)|key not found: "([A-Z][A-Z0-9_]+)"|([A-Z][A-Z0-9_]{3,}) (?:not found\. Declare it as envvar|environment variable is (?:missing|required|not set)|must be set|is not set|is required|is missing|is undefined|is not defined in|env(?:ironment)? var)|[Mm]issing (?:required )?(?:environment|env)(?: variables?| vars?)?:?\s*[`"']?([A-Z][A-Z0-9_]{2,})|environment variable [`"']?([A-Z][A-Z0-9_]{2,})[`"']? (?:is |was |not )/,
    (m, c2) => setting(c2, m.slice(1).find(Boolean))
  ],
  [
    "settings",
    /[Ii]nvalid environment variables|ValidationError: \d+ validation errors? for \w*[Ss]ettings|Environment validation failed/,
    (_m, c2) => {
      const bad = [
        ...new Set(
          [...c2.text.matchAll(/^\s*[-•*✖]?\s*["'`]?([A-Za-z]\w*_\w+|[A-Z]{3,})["'`]?(?::|\n\s+Field required|\s*\[)/gm)].map(
            (x) => x[1].toUpperCase()
          )
        )
      ].filter((n2) => c2.r.env.uses.some((u) => u.name === n2)).slice(0, 8), g = from(c2, "env.file", "env.missing", "env.blank");
      return {
        what: bad.length ? `These settings are missing or wrong: ${bad.join(", ")}` : "Some settings are missing or wrong",
        why: g?.title,
        fix: g?.fix ?? f("Correct them in your .env file."),
        at: g?.where,
        sure: 0.94
      };
    }
  ],
  [
    "apikey",
    /(supabaseUrl|supabaseKey) is required|The (\w+_API_KEY) environment variable is missing|(?:Incorrect|Invalid) API key provided|Neither apiKey nor config\.authenticator provided|secretOrPrivateKey must have a value|\[next-auth\]\[error\]\[NO_SECRET\]|MissingSecret/,
    (m, c2) => {
      if (m[2]) return setting(c2, m[2], 0.96);
      if (/Incorrect|Invalid/.test(m[0]))
        return {
          what: "The API key is there, but the service rejects it",
          why: from(c2, "env.blank")?.title,
          fix: f("Create a new key on the service's website and put it in your .env file.")
        };
      const g = from(c2, "env.missing", "env.file", "env.blank");
      return {
        what: `A private key or address is empty${g ? `: ${g.title}` : ""}`,
        why: g?.detail,
        fix: g?.fix ?? f("Fill in the missing value in your .env file."),
        sure: 0.9
      };
    }
  ],
  [
    "laravelkey",
    /No application encryption key has been specified/,
    (_m, c2) => ({
      what: "Laravel has no encryption key yet",
      fix: f("php artisan key:generate", ["php", "artisan", "key:generate"], c2.r.project.abs(c2.dir || "."), true)
    })
  ],
  // Python
  [
    "distutils",
    /No module named '(distutils|imp|asyncore|cgi|pkg_resources)'/,
    (m) => ({
      what: `${m[1]} was removed from ${m[1] === "pkg_resources" ? "new Python environments" : `Python ${m[1] === "cgi" ? "3.13" : "3.12"}`}`,
      why: "The project, or a package it uses, was written for an older version.",
      fix: f(
        /distutils|pkg_resources/.test(m[1]) ? "pip install setuptools  (quick), or use Python 3.11" : "Use Python 3.11, or update the package that needs it."
      )
    })
  ],
  [
    "pymodule",
    /(?:ModuleNotFoundError|ImportError): No module named '?([\w.]+)'?/,
    (m, c2) => {
      const p = c2.r.project, top = m[1].split(".")[0], v = venvOf(p, c2.dir), pkg = PY[top] ?? top, reqs = p.named("requirements.txt", "pyproject.toml").flatMap((x) => pyNeeds(p, x)), id = requirement(pkg)?.name ?? pkg.toLowerCase(), listed = reqs.some(
        (r) => r.name === id || r.name === top.toLowerCase().replace(/_/g, "-") || top === "psycopg2" && r.name.startsWith("psycopg2")
      ), local2 = p.files.some((x) => x === `${top}.py` || x.startsWith(`${top}/`) || x.endsWith(`/${top}/__init__.py`)), there = v && pyInstalled(v).has(id), broken = from(c2, "python.venv", "python.packages", "python.deadvenv"), py = v ? path7.join(path7.relative(p.root, v), WIN ? "Scripts\\python" : "bin/python") : "python3";
      if (there)
        return {
          what: `${pkg} is installed in ${path7.basename(v)}, but you started another Python`,
          fix: f(
            `${WIN ? `${path7.relative(p.root, v)}\\Scripts\\activate` : `source ${path7.relative(p.root, v)}/bin/activate`}, then start it again`
          ),
          sure: 0.97
        };
      if (local2)
        return {
          what: `${top} is a folder of this project, and Python doesn't look there`,
          why: "Python searches from the folder of the file you start.",
          fix: f("Start it from the project's main folder as a module, for example: python -m package.file"),
          sure: 0.85
        };
      if (listed)
        return {
          what: `${pkg} is listed as needed, but isn't installed`,
          why: broken?.title,
          fix: broken?.fix ?? f(`${py} -m pip install -r requirements.txt`),
          sure: 0.95
        };
      return {
        what: reqs.length ? `The package ${pkg} is missing, and the project doesn't list it` : `The Python package ${pkg} isn't installed`,
        why: PY[top] ? `The code imports it as "${top}", but it is installed under the name ${pkg}.` : void 0,
        fix: f(`${py} -m pip install ${pkg}`),
        sure: 0.88
      };
    }
  ],
  [
    "pymanaged",
    /externally-managed-environment/,
    () => ({
      what: "Your system's Python doesn't allow installing packages into it",
      why: "It protects tools of the operating system. Every project should have its own environment.",
      fix: f(`${WIN ? "py" : "python3"} -m venv .venv, then: ${WIN ? ".venv\\Scripts\\activate" : "source .venv/bin/activate"}`),
      sure: 0.99
    })
  ],
  [
    "pyvenv",
    /ensurepip is not available|No module named (?:venv|ensurepip|pip)\b/,
    () => ({
      what: "Python's venv or pip part isn't installed",
      fix: f(
        LINUX ? `sudo apt install python${(installed("python")?.version ?? "3").split(".").slice(0, 2).join(".")}-venv python3-pip` : "python -m ensurepip --upgrade"
      )
    })
  ],
  [
    "pgconfig",
    /pg_config executable not found/,
    () => ({
      what: "psycopg2 has to be compiled, and the PostgreSQL files for that are missing",
      fix: f(`pip install psycopg2-binary, or: ${howTo("pg_config")}`),
      sure: 0.98
    })
  ],
  [
    "pydist",
    /No matching distribution found for ([\w.[\]-]+)([^\s]*)/,
    (m, c2) => {
      const v = installed("python")?.version ?? "", none = /from versions: none/.test(c2.text);
      if (none && !versionOf(c2, "python"))
        return {
          what: `pip can't find any ${m[1]} for your Python ${v}`,
          why: "Either the name is misspelled, or the package has nothing for this Python version or this system.",
          fix: f(`Check the name on https://pypi.org/project/${m[1].replace(/\[.*/, "")}/ and which Python versions it lists there.`)
        };
      return {
        what: `There is no ${m[1]}${m[2]} for your Python ${v}`,
        why: /Requires-Python|requires a different python/i.test(c2.text) ? "The package says it needs another Python version." : "Often the package isn't ready for the newest Python yet, or it doesn't support your system.",
        fix: versionOf(c2, "python")?.fix ?? f("Try a slightly older Python, such as 3.12, or correct the version.")
      };
    }
  ],
  [
    "numpy",
    /compiled using NumPy 1\.x cannot be run in|module 'numpy' has no attribute '(\w+)'|numpy\.dtype size changed/,
    () => ({
      what: "The project was made for an older NumPy",
      fix: f('pip install "numpy<2"  (for np.float and similar: pip install "numpy<1.24")')
    })
  ],
  [
    "pycollections",
    /cannot import name '(Mapping|MutableMapping|Iterable|Callable|Sequence)' from 'collections'/,
    () => ({
      what: "A package is too old for Python 3.10 and later",
      fix: f("pip install --upgrade the package named in the lines above, or use Python 3.9")
    })
  ],
  [
    "pysyntax",
    /File "([^"]+)", line \d+\s+(?:match \w|.*:=|.*\bexcept\*|type \w+ =)[\s\S]{0,200}?SyntaxError/,
    (_m, c2) => needsVersion(c2, "python", "a newer", "Python", "The code uses syntax that yours doesn't know.")
  ],
  // Docker
  [
    "dockerperm",
    /permission denied while trying to connect to the [Dd]ocker (?:daemon|API)|docker\.sock: connect: permission denied/,
    () => ({ what: "You aren't allowed to use Docker", fix: f("sudo usermod -aG docker $USER, then sign out and in again"), sure: 0.99 })
  ],
  [
    "dockerdown",
    /Cannot connect to the Docker daemon|error during connect[\s\S]{0,200}docker|Is the docker daemon running|failed to connect to the docker API|docker_engine: The system cannot find the file/,
    () => ({
      what: which("docker") ? "Docker isn't running" : "Docker isn't installed",
      fix: f(which("docker") ? startDocker() : howTo("docker")),
      sure: 0.99
    })
  ],
  [
    "dockerarch",
    /exec format error|no matching manifest for linux\/(\w+)/,
    (m) => ({
      what: `The image or program was made for another processor${m[1] ? `, not for ${m[1]}` : ""}`,
      why: "Typical on Apple Silicon Macs and ARM servers.",
      fix: f("Add platform: linux/amd64 to the service in the compose file, or: docker run --platform linux/amd64 \u2026")
    })
  ],
  [
    "dockerenv",
    /env file ([^\s]+) not found/,
    (m, c2) => ({
      what: `Docker Compose needs ${path7.basename(m[1])}, which doesn't exist`,
      fix: from(c2, "env.file")?.fix ?? f(`Create ${m[1]}`),
      sure: 0.98
    })
  ],
  // Shell
  [
    "crlf",
    /bad interpreter[^\n]*\^M|\$'\\r': command not found|(?:bash|sh|node|python3?)\\r[’']?: No such file|exec [^\s]*\.sh: no such file or directory|syntax error near unexpected token `\$'(?:\{|do)?\\r''/,
    (_m, c2) => {
      const g = from(c2, "git.crlf");
      return {
        what: "A script has Windows line endings, which Linux can't read",
        why: g?.detail,
        fix: g?.fix ?? f(`sed -i 's/\\r$//' the-script.sh, and add "*.sh text eol=lf" to .gitattributes`),
        at: g?.where,
        sure: 0.97
      };
    }
  ],
  [
    "policy",
    /running scripts is disabled on this system|UnauthorizedAccess[\s\S]{0,100}\.ps1/,
    () => ({
      what: "PowerShell isn't allowed to run scripts, and npm is one",
      fix: f("Set-ExecutionPolicy -Scope CurrentUser RemoteSigned   (or use cmd instead of PowerShell)"),
      sure: 0.99
    })
  ],
  [
    "winenv",
    /'([A-Z_][A-Z0-9_]*)' is not recognized as an internal or external command/,
    (m) => ({
      what: `The npm script sets ${m[1]}=\u2026 in a way that Windows doesn't understand`,
      fix: f('Use cross-env in the script, or run once: npm config set script-shell "C:\\\\Program Files\\\\Git\\\\bin\\\\bash.exe"'),
      sure: 0.97
    })
  ],
  [
    "interpreter",
    /(\.{0,2}\/[\w./-]+): (?:not found|cannot execute: required file not found|No such file or directory|bad interpreter)/,
    (m, c2) => {
      const file = path7.resolve(c2.r.project.root, c2.dir, m[1]), first = exists(file) ? (read(file) ?? "").split("\n")[0] : null;
      if (first === null) return { what: `${m[1]} doesn't exist`, why: "Check the name and the folder you are in.", sure: 0.8 };
      if (first.endsWith("\r"))
        return {
          what: `${m[1]} has Windows line endings, which Linux and Mac can't read`,
          why: "The message says that a file is missing, because the hidden character becomes a part of the program's name.",
          fix: f(`sed -i${MAC ? " ''" : ""} 's/\\r$//' ${m[1]}`),
          sure: 0.98
        };
      const s = /^#!\s*(\S+)(?:\s+(\S+))?/.exec(first), bin = s && (s[1].endsWith("/env") ? s[2] : s[1]);
      return bin && !which(path7.basename(bin)) ? {
        what: `${m[1]} needs ${path7.basename(bin)}, which isn't installed`,
        fix: howTo(path7.basename(bin)) ? f(howTo(path7.basename(bin))) : null,
        sure: 0.95
      } : bin ? {
        what: `${m[1]} looks for ${bin}, which isn't there`,
        why: `On this computer it is ${which(path7.basename(bin))}.`,
        fix: f(`Change its first line to: #!/usr/bin/env ${path7.basename(bin)}`),
        sure: 0.95
      } : null;
    }
  ],
  [
    "composefile",
    /no configuration file provided/,
    (_m, c2) => {
      const x = c2.r.project.files.find((y) => /(^|\/)(docker-)?compose[\w.-]*\.ya?ml$/.test(y));
      return { what: "There is no Docker Compose file in this folder", fix: x ? f(`docker compose -f ${x} up`) : null, sure: 0.96 };
    }
  ],
  [
    "makefile",
    /no makefile found|No rule to make target [`']([^`']+)'/,
    (m, c2) => {
      const x = c2.r.project.named("Makefile")[0];
      return m[1] ? { what: `The Makefile has no target called "${m[1]}"`, sure: 0.8 } : { what: "There is no Makefile in this folder", fix: x ? f(`cd ${dirOf(x)}`) : null };
    }
  ],
  [
    "execbit",
    /(?:^|\n)[^\n]*?((?:\.\/)[\w./-]+): (?:line \d+: )?[Pp]ermission denied/,
    (m) => ({ what: `${m[1]} isn't marked as executable`, fix: f(`chmod +x ${m[1]}`) })
  ],
  [
    "command",
    /(?:sh|bash|zsh|\/bin\/sh)?:?\s*(?:\d+:|line \d+:|command not found:)?\s*'?([\w@.+-]+)'?(?:: (?:command )?not found| is not recognized as an internal or external command|: The term)|command not found: ([\w@.+-]+)|spawn ([\w.+-]+) ENOENT|The term '([\w.+-]+)' is not recognized|(?:executable file not found in \$PATH: |No such file or directory: ['"])([\w.+-]+)/,
    (m, c2) => {
      const n2 = (m[1] || m[2] || m[3] || m[4] || m[5] || "").replace(/\.(cmd|exe)$/, ""), p = c2.r.project;
      if (!n2 || /^(sh|bash|zsh|\d+|line|provided|not|file|module|was|is|page|be)$/.test(n2)) return null;
      const d = allDeps(c2), owner = d[n2] ? n2 : {
        tsc: "typescript",
        next: "next",
        "vue-cli-service": "@vue/cli-service",
        "react-scripts": "react-scripts",
        ng: "@angular/cli",
        nest: "@nestjs/cli",
        prisma: "prisma",
        jest: "jest",
        drizzle: "drizzle-kit",
        remix: "@remix-run/dev",
        "react-router": "@react-router/dev",
        expo: "expo",
        playwright: "@playwright/test",
        svelte: "@sveltejs/kit",
        biome: "@biomejs/biome"
      }[n2];
      if (owner && d[owner]) {
        const prod = from(c2, "machine.nodeenv");
        return {
          what: `${n2} is part of the project's packages, and they aren't installed`,
          why: prod?.title ?? from(c2, "node.missing", "node.stale")?.title,
          fix: prod?.fix ?? pmFix(c2),
          sure: 0.96
        };
      }
      if (exists(p.abs("node_modules/.bin/" + n2)))
        return {
          what: `${n2} is installed inside the project, not on your computer`,
          fix: f(`npx ${c2.cmd[0] === n2 ? c2.cmd.join(" ") : n2}`),
          sure: 0.95
        };
      if (n2 === "python" && which("python3"))
        return {
          what: "Python is called python3 on this computer",
          fix: f(`Use python3 instead of python${LINUX && which("apt-get") ? ", or: sudo apt install python-is-python3" : ""}`),
          sure: 0.95
        };
      if (["pnpm", "yarn"].includes(n2))
        return { what: `${n2} isn't installed`, fix: f(which("corepack") ? "corepack enable" : `npm install -g ${n2}`), sure: 0.95 };
      const v = venvOf(p, c2.dir), b = v && path7.join(v, WIN ? "Scripts" : "bin", n2 + (WIN ? ".exe" : ""));
      if (b && exists(b))
        return {
          what: `${n2} is installed in the project's Python environment, which isn't active`,
          fix: f(WIN ? `${path7.relative(p.root, v)}\\Scripts\\activate` : `source ${path7.relative(p.root, v)}/bin/activate`),
          sure: 0.96
        };
      const missing = from(c2, `version.${n2}`, `tool.${n2}`), how = howTo(n2);
      return {
        what: `${n2} isn't installed${which(n2) ? " for this program" : ""}`,
        why: missing?.detail,
        fix: missing?.fix ?? (how ? f(how) : p.files.length ? null : f("If the project brings it along, install the project's packages first, for example with npm install.")),
        sure: how || missing ? 0.92 : 0.65
      };
    }
  ],
  // Go, Rust, Java, Ruby, PHP, .NET
  [
    "goversion",
    /go\.mod requires go >= ([\d.]+) \(running go ([\d.]+)/,
    (m) => ({
      what: `The project needs Go ${m[1]}, and you have ${m[2]}`,
      fix: f(`go env -w GOTOOLCHAIN=auto  (downloads it when needed), or ${switchTo("go", m[1])}`),
      sure: 0.98
    })
  ],
  [
    "gosum",
    /missing go\.sum entry|no required module provides package ([^\s;]+)|updates to go\.(?:mod|sum) needed/,
    (m, c2) => ({
      what: m[1] ? `${m[1]} is used, but go.mod doesn't list it` : "go.sum isn't complete",
      fix: f("go mod tidy", ["go", "mod", "tidy"], c2.r.project.abs(c2.dir || "."), true)
    })
  ],
  [
    "rustversion",
    /(?:requires rustc|is not supported by the following package|rustc) ([\d.]+) or newer|feature `edition2024` is required|cannot be built because it requires rustc ([\d.]+)/,
    (m) => ({
      what: `The project needs a newer Rust${m[1] || m[2] ? ` (${m[1] || m[2]})` : " (1.85)"}`,
      fix: f(which("rustup") ? "rustup update stable" : switchTo("rust", "stable")),
      sure: 0.97
    })
  ],
  [
    "rustssl",
    /Could not find directory of OpenSSL installation|failed to run custom build command for `openssl-sys/,
    () => ({
      what: "The OpenSSL files needed for compiling are missing",
      fix: f(
        MAC ? "brew install openssl@3 pkg-config" : which("dnf") ? "sudo dnf install openssl-devel pkgconf" : "sudo apt install libssl-dev pkg-config"
      ),
      sure: 0.97
    })
  ],
  [
    "pkgconfig",
    /pkg-config[^\n]*(?:could not be found|not found|did not exit successfully)[\s\S]{0,900}?(?:The system library `([\w.+-]+)`|Package ([\w.+-]+) was not found)|The pkg-config command could not be found/,
    (m) => ({
      what: m[1] || m[2] ? `The system library ${m[1] || m[2]} is missing` : "pkg-config isn't installed",
      fix: f(
        m[1] || m[2] ? LINUX && which("apt-get") ? `sudo apt install lib${(m[1] || m[2]).replace(/^lib/, "")}-dev  (the name can differ slightly)` : `Install the development files of ${m[1] || m[2]}` : howTo("pkg-config")
      )
    })
  ],
  [
    "javaclass",
    /UnsupportedClassVersionError[\s\S]{0,300}?class file version (\d+)|class file has wrong version (\d+)/,
    (m, c2) => {
      const v = +(m[1] || m[2]) - 44;
      return {
        what: `The program was built for Java ${v}, and yours is ${installed("java")?.version ?? "older"}`,
        fix: versionOf(c2, "java")?.fix ?? f(switchTo("java", String(v))),
        sure: 0.98
      };
    }
  ],
  [
    "javarelease",
    /invalid (?:target|source) release: (\d+)|error: release version (\d+) not supported/,
    (m) => ({
      what: `The project needs Java ${m[1] || m[2]}, and yours is ${installed("java")?.version ?? "older"}`,
      fix: f(`${switchTo("java", m[1] || m[2])}. If it's installed, point JAVA_HOME to it.`),
      sure: 0.97
    })
  ],
  [
    "gradlejava",
    /Unsupported class file major version (\d+)/,
    (m) => ({
      what: `Your Java ${+m[1] - 44} is too new for the project's Gradle`,
      fix: f(`Use an older Java, such as 21, or update Gradle: ./gradlew wrapper --gradle-version latest`),
      sure: 0.96
    })
  ],
  [
    "javahome",
    /JAVA_HOME is (?:not set|set to an invalid directory)/,
    () => {
      const j = installed("java");
      return {
        what: j ? "Java is installed, but JAVA_HOME doesn't point to it" : "Java isn't installed",
        fix: f(
          j ? MAC ? "export JAVA_HOME=$(/usr/libexec/java_home)" : LINUX ? "export JAVA_HOME=$(dirname $(dirname $(readlink -f $(which java))))" : "Set JAVA_HOME to your Java folder in Windows' environment variables." : switchTo("java", "21")
        )
      };
    }
  ],
  [
    "gradlejar",
    /Could not find or load main class org\.gradle\.wrapper\.GradleWrapperMain/,
    () => ({
      what: "gradle-wrapper.jar is missing from the project",
      why: 'Often a "*.jar" line in .gitignore keeps it out of Git.',
      fix: f("gradle wrapper"),
      sure: 0.98
    })
  ],
  [
    "rubyversion",
    /Your Ruby version is ([\d.]+), but your Gemfile specified ([^\n]+)/,
    (m) => ({
      what: `The project needs Ruby ${m[2].trim()}, and you have ${m[1]}`,
      fix: f(switchTo("ruby", m[2].replace(/[^\d.]/g, ""))),
      sure: 0.98
    })
  ],
  [
    "gems",
    /Could not find [^\n]+ in (?:any of the sources|locally installed gems)|Run `bundle install` to install missing gems|cannot load such file -- bundler/,
    (_m, c2) => ({
      what: "The project's Ruby packages aren't installed",
      fix: f("bundle install", ["bundle", "install"], c2.r.project.abs(c2.dir || "."), true)
    })
  ],
  [
    "rubygem",
    /cannot load such file -- ([\w/-]+)/,
    (m, c2) => {
      const g = m[1].split("/")[0], t = c2.r.project.text("Gemfile") ?? "";
      return new RegExp(`gem ["']${g}["']`).test(t) ? {
        what: `${g} is in the Gemfile, but Ruby can't load it`,
        why: "Either it isn't installed, or the command was started without Bundler.",
        fix: f("bundle install, then start with: bundle exec \u2026"),
        sure: 0.92
      } : { what: `The Ruby package ${g} is missing`, fix: f(t ? `bundle add ${g}` : `gem install ${g}`), sure: 0.8 };
    }
  ],
  [
    "railspid",
    /A server is already running[^\n]*?(?:Check |\(pid: )?([^\s]*server\.pid)?/,
    () => ({ what: "Rails thinks it is already running", fix: f("Stop the other server. If none is running: rm tmp/pids/server.pid") })
  ],
  [
    "phpvendor",
    /vendor\/autoload\.php[^\n]*(?:[Nn]o such file|[Ff]ailed to open stream)|Failed opening required '[^']*vendor\/autoload\.php/,
    (_m, c2) => ({
      what: "The project's PHP packages aren't installed",
      fix: f("composer install", ["composer", "install"], c2.r.project.abs(c2.dir || "."), true),
      sure: 0.98
    })
  ],
  [
    "phpext",
    /requires? (?:PHP extension )?ext-(\w+)|(could not find driver)|Call to undefined function (mb_|curl_|imagecreate|gd_|simplexml_|bcadd|intl)/,
    (m) => {
      const e = m[1] ?? (m[2] ? "mysql (or pgsql, sqlite3)" : { mb_: "mbstring", curl_: "curl", imagecreate: "gd", gd_: "gd", simplexml_: "xml", bcadd: "bcmath", intl: "intl" }[m[3]]);
      return {
        what: `The PHP extension ${e} is missing`,
        fix: f(
          LINUX ? `sudo apt install php-${e.split(" ")[0]}` : `Turn on extension=${e.split(" ")[0]} in php.ini (find it with: php --ini)`
        )
      };
    }
  ],
  [
    "dotnetruntime",
    /[Ff]ramework:? 'Microsoft\.(?:NETCore|AspNetCore)\.App', version '([\d.]+)'|compatible \.NET SDK was not found[\s\S]{0,200}?([\d.]{5,})/,
    (m) => ({ what: `The project needs .NET ${m[1] || m[2]}`, fix: f(switchTo("dotnet", m[1] || m[2])), sure: 0.96 })
  ],
  // Git, network and certificates
  [
    "publickey",
    /Permission denied \(publickey\)/,
    () => ({
      what: "GitHub, or another server, doesn't know your SSH key",
      fix: f("Use the https:// address instead, or add your key: gh ssh-key add ~/.ssh/id_ed25519.pub")
    })
  ],
  [
    "cert",
    /SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_GET_ISSUER_CERT|unable to get local issuer certificate|CERTIFICATE_VERIFY_FAILED|self-signed certificate in certificate chain/,
    () => ({
      what: "The secure connection can't be verified",
      why: "Usually a company network or virus scanner opens encrypted traffic and puts its own certificate in.",
      fix: f(
        MAC && /3\.\d+/.test(installed("python")?.path ?? "") ? "Run Install Certificates.command in your Python folder." : "Ask your IT team for the root certificate file, then set NODE_EXTRA_CA_CERTS (Node.js) or REQUESTS_CA_BUNDLE (Python) to it. Don't turn verification off."
      )
    })
  ],
  [
    "timeout",
    /ETIMEDOUT|ENETUNREACH|network timeout at|Could not resolve host/,
    () => ({
      what: "The network connection failed",
      why: "The internet, a VPN, or a proxy setting may be the cause.",
      fix: f("Check your connection, then try again. Behind a proxy, set HTTPS_PROXY."),
      sure: 0.65
    })
  ],
  [
    "maketabs",
    /\*\*\* missing separator/,
    () => ({
      what: "The Makefile is indented with spaces, but needs tabs",
      fix: f("Replace the spaces at the start of the command lines with a tab.")
    })
  ]
];

// src/explain.ts
var strip = (s) => s.replace(/\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g, "").replace(/\r(?!\n)/g, "\n").replace(/\r\n/g, "\n");
function mainLine(text) {
  const l = text.split("\n").map((x) => x.trim()).filter(Boolean), good = /^(\w*(Error|Exception)\b[^:]*:|error(\[\w+\])?:|fatal:|panic:|ERROR\b|\[ERROR\]|npm error (?!code|errno|path|A complete|command)|E {2,}|FAILED|✖|×|Caused by:)/, bad = /^(at |npm (ERR!|error) (A complete log|code|errno))|exit(ed)? (with )?(code|status)|ELIFECYCLE|Traceback/i;
  for (let i = l.length - 1; i >= 0; i--) if (good.test(l[i]) && !bad.test(l[i])) return l[i].slice(0, 300);
  return l.filter((x) => /error|fail|cannot|not found|denied|unable/i.test(x) && !bad.test(x)).at(-1)?.slice(0, 300) ?? l.at(-1)?.slice(0, 300) ?? null;
}
function explain(raw, r, cmd = [], dir = r.project.root) {
  const text = strip(raw).slice(-3e5), rel = path8.relative(r.project.root, dir).replace(/\\/g, "/"), c2 = { r, dir: rel.startsWith("..") ? "" : rel, cmd, text }, out = [];
  RULES2.forEach(([id, re, make]) => {
    const all = [...text.matchAll(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"))].slice(0, 12);
    for (const m of all) {
      let a = null;
      try {
        a = make(m, c2);
      } catch {
      }
      if (a) {
        const next = { sure: 0.9, ...a, id };
        if (!out.some((o) => o.what === next.what)) out.push(next);
        break;
      }
    }
  });
  const beats = {
    native: ["module", "command"],
    javahome: ["setting"],
    watchers: ["disk"],
    abi: ["native"],
    distutils: ["pymodule"],
    pgconfig: ["pydist", "command"],
    dockerhost: ["refused", "timeout"],
    dockerperm: ["dockerdown", "execbit"],
    winenv: ["command"],
    prismagen: ["module"],
    prismaenv: ["setting", "settings"],
    phpvendor: ["module"],
    pyvenv: ["pymodule"],
    openssl: ["module"],
    port: ["refused"],
    compiler: ["command"],
    npmscript: ["command"],
    settings: ["setting"],
    apikey: ["setting"],
    dbauth: ["refused"],
    dockerdown: ["refused", "command"],
    gems: ["rubygem"],
    crlf: ["interpreter", "command", "module"],
    interpreter: ["command"],
    composefile: ["command"],
    gyppython: ["command", "compiler"],
    eacces: ["execbit"],
    command: ["module"]
  };
  const ids = new Set(out.map((a) => a.id)), kept = out.filter((a) => ![...ids].some((i) => beats[i]?.includes(a.id))).sort((a, b) => b.sure - a.sure), top = kept[0]?.sure ?? 0;
  const suspects = r.findings.filter((x) => x.level === "problem" && !kept.some((a) => a.what === x.title));
  return { answers: kept.filter((a) => a.sure >= top - 0.12).slice(0, 3), line: mainLine(text), suspects };
}

// src/fix.ts
init_engine();
init_output();
init_sys();
import { spawnSync as spawnSync2 } from "node:child_process";
import readline from "node:readline/promises";
function execute(x) {
  if (x.apply) {
    try {
      console.log("  " + x.apply());
      return true;
    } catch (e) {
      console.log(red("  " + e.message));
      return false;
    }
  }
  const [name, ...args] = x.command, bin = name.includes("/") || name.includes("\\") ? name : which(name);
  if (!bin) {
    console.log(red(`  ${name} isn't installed, so this can't be run.`));
    return false;
  }
  console.log(dim(`  $ ${x.command.join(" ")}`));
  const l = launch(bin, args), r = spawnSync2(l.file, l.args, { cwd: x.cwd, stdio: "inherit", windowsVerbatimArguments: l.verbatim, env: process.env });
  return r.status === 0;
}
async function ask(q) {
  if (!process.stdin.isTTY) return "n";
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });
  try {
    return (await rl.question(q)).trim().toLowerCase();
  } catch {
    return "q";
  } finally {
    rl.close();
  }
}
var able = (f2) => f2.level !== "ok" && f2.level !== "info" && !!(f2.fix?.command || f2.fix?.apply);
async function fixAll(root, o) {
  const tried = /* @__PURE__ */ new Set();
  let done = 0, r = await inspect(root, o);
  if (o.dry) {
    const l = r.findings.filter(able);
    console.log(
      l.length ? `
${bold("These can be solved automatically")}

${l.map(finding).join("\n\n")}
` : "Nothing can be solved automatically."
    );
    return 0;
  }
  for (; ; ) {
    const f2 = r.findings.find((x) => able(x) && !tried.has(x.id));
    if (!f2) break;
    tried.add(f2.id);
    console.log("\n" + finding(f2));
    let go = false;
    if (o.yes) {
      go = !!f2.fix.safe;
      if (!go) console.log(yellow("    Skipped, because this one needs your decision."));
    } else {
      const a = await ask(`    ${f2.fix.apply ? "Do it" : "Run it"}? [Y/n/q] `);
      if (a === "q") break;
      go = a === "" || a === "y" || a === "yes";
      if (!process.stdin.isTTY) {
        console.log(yellow("    There is no keyboard to ask. Use --yes to run the safe ones."));
        break;
      }
    }
    if (!go) continue;
    const ok = execute(f2.fix);
    console.log(ok ? green("  Done") : red("  That didn't work"));
    if (ok) done++;
    r = await inspect(root, o);
    if (ok && r.findings.some((x) => x.id === f2.id && x.level === f2.level))
      console.log(yellow("  The problem is still there. Look at the output above."));
  }
  const left = r.findings.filter((x) => x.level === "problem");
  console.log(
    `
${done ? green(`${done} solved. `) : ""}${left.length ? bold(`${left.length} left for you:`) + "\n\n" + left.map((x) => finding(x)).join("\n\n") : green(bold("Nothing blocks the project any more."))}${count(r.findings, "warning") ? dim(`

${count(r.findings, "warning")} warnings, see: wontrun`) : ""}
`
  );
  return left.length ? 1 : 0;
}

// src/guide.ts
init_deps();
init_project();
init_runtimes();
init_services();
init_checks();
function guide(r) {
  const p = r.project, out = [], needs2 = /* @__PURE__ */ new Map();
  for (const n2 of r.needs)
    if (!needs2.has(n2.tool) || needs2.get(n2.tool).raw === "any version") needs2.set(n2.tool, { raw: n2.raw, source: n2.source });
  const pkg = p.json("package.json"), name = pkg?.name ?? p.toml("pyproject.toml")?.project?.name ?? p.root.split(/[\\/]/).at(-1), svc = composeServices(p, r.env), tools = [...usedTools(p)].filter(
    ([t]) => !needs2.has(t) && !["python3", "cargo", "curl", "docker-compose"].includes(t) && !(t === "docker" && svc.length)
  );
  out.push(
    `# Setting up ${name}`,
    "",
    "## What you need",
    "",
    ...[...needs2].map(([t, n2]) => `- ${nameOf(t)}${n2.raw === "any version" ? "" : ` ${n2.raw}`}`),
    ...svc.length ? ["- Docker"] : [],
    ...tools.map(([t]) => `- ${t}`),
    "",
    "## Steps",
    ""
  );
  let i = 1;
  const step = (t, code) => {
    out.push(`${i++}. ${t}`);
    if (code) out.push("", "   ```bash", ...code.split("\n").map((l) => "   " + l), "   ```");
    out.push("");
  };
  if (p.has(".gitmodules")) step("Download the submodules.", "git submodule update --init --recursive");
  const roots = /* @__PURE__ */ new Map();
  for (const f2 of p.named("package.json"))
    if (!isSide(f2)) {
      const m = manager(p, dirOf(f2));
      if (!roots.has(m.root)) roots.set(m.root, installCommand(m.pm, !!m.lock).join(" "));
    }
  const ws = pkg?.workspaces || p.has("pnpm-workspace.yaml");
  for (const [d, c2] of roots) if (!d || !ws) step(`Install the packages${d ? ` in \`${d}\`` : ""}.`, d ? `cd ${d}
${c2}` : c2);
  const py = p.named("requirements.txt", "pyproject.toml").find((f2) => !isSide(f2));
  if (py)
    step(
      "Create a Python environment and install the packages.",
      p.named("uv.lock").length ? "uv sync" : p.named("poetry.lock").length ? "poetry install" : `python3 -m venv .venv
source .venv/bin/activate   # Windows: .venv\\Scripts\\activate
pip install ${py.endsWith(".txt") ? `-r ${py}` : `-e ${dirOf(py) || "."}`}`
    );
  if (p.named("composer.json").some((f2) => !isSide(f2))) step("Install the PHP packages.", "composer install");
  if (p.named("Gemfile").some((f2) => !isSide(f2))) step("Install the Ruby packages.", "bundle install");
  for (const d of r.env.dirs) {
    const ex = r.env.example(d), uses = r.env.uses.filter((u) => u.dir === d && !u.test), need = [...new Set(uses.filter((u) => u.required).map((u) => u.name))].sort(), opt = [...new Set(uses.map((u) => u.name))].filter((n2) => !need.includes(n2)).sort();
    if (!ex && !need.length) continue;
    const own = ex && dirOf(ex.file) === d;
    step(
      own ? `Create your settings file${d ? ` in \`${d}\`` : ""} and fill it in.` : `Create a file called \`${d ? d + "/" : ""}.env\` with your settings.`,
      own ? `cp ${ex.file} ${d ? d + "/" : ""}.env` : void 0
    );
    if (need.length || opt.length)
      out.push(
        ...need.length ? [
          "   | Required setting | Used in |",
          "   |---|---|",
          ...need.map((n2) => {
            const u = uses.find((x) => x.name === n2);
            return `   | \`${n2}\` | \`${u.file}\` |`;
          }),
          ""
        ] : [],
        ...opt.length ? [`   Optional: ${opt.map((n2) => `\`${n2}\``).join(", ")}`, ""] : []
      );
  }
  if (svc.length) step(`Start ${svc.map((s) => s.name).join(", ")}.`, "docker compose up -d");
  const mig = p.named("schema.prisma").some((f2) => !isSide(f2)) ? "npx prisma migrate dev" : p.named("manage.py").length ? "python manage.py migrate" : p.has("bin/rails") ? "bin/rails db:prepare" : p.has("artisan") ? "php artisan key:generate\nphp artisan migrate" : p.named("alembic.ini").length ? "alembic upgrade head" : "";
  if (mig) step("Create the database tables.", mig);
  const sc = pkg?.scripts ?? {}, pm = manager(p, "").pm, start2 = ["dev", "start", "serve", "develop"].find((x) => sc[x]), go = start2 ? `${pm} run ${start2}` : p.has("manage.py") ? "python manage.py runserver" : p.has("bin/rails") ? "bin/rails server" : p.has("artisan") ? "php artisan serve" : p.has("go.mod") ? "go run ." : p.has("Cargo.toml") ? "cargo run" : "";
  if (go) step("Start it.", go);
  if (sc.test) step("Run the tests.", `${pm} test`);
  out.push(
    "## When something doesn't work",
    "",
    "```bash",
    "npx github:Fhiroj93/wontrun",
    "```",
    "",
    "This checks your computer against everything above and tells you what to fix.",
    ""
  );
  return out.join("\n");
}

// src/cli.ts
init_output();
init_sys();
init_snapshot();

// package.json
var version = "1.0.0";

// src/about.ts
var VERSION = version;

// src/cli.ts
var HELP = `${bold("wontrun")} finds out why a project won't run on your computer.

  wontrun                     Check the project in this folder
  wontrun run npm run dev     Start a command. If it fails, explain why
  wontrun explain error.log   Explain an error from a file, or: \u2026 | wontrun explain
  wontrun fix                 Solve problems one by one, and ask before each
  wontrun snapshot            Save what this computer looks like to the project
  wontrun compare mine.json yours.json   Show why it works on one and not the other
  wontrun env                 List the settings the code uses. --write adds missing ones
                              to .env.example
  wontrun guide               Write setup instructions. --write saves SETUP.md

Options
  -C, --dir <folder>   Use another folder
  --all                Show everything, also what is fine
  --only <areas>       git, version, deps, env, services, tools, machine
  --repo               Only problems of the project itself, not of this computer
  --network            Also try to reach databases on other hosts
  --yes                With fix: run the safe fixes without asking
  --dry-run            With fix: only show what would be done
  --json, --markdown, --github   Other kinds of output
  --strict             Warnings also count as failure
  --version, --help

It reads files and asks installed programs for their version. It never runs the
project's own code unless you use "run" or "fix", and it sends nothing anywhere.
Exit code: 0 when nothing blocks the project, 1 when something does.
`;
function parse2(argv) {
  const o = {}, rest = [], CMD = ["check", "run", "explain", "fix", "snapshot", "compare", "env", "guide", "help"], VALUE = /* @__PURE__ */ new Set(["dir", "only", "out"]), KNOWN2 = /* @__PURE__ */ new Set([
    "all",
    "repo",
    "network",
    "yes",
    "dry-run",
    "json",
    "markdown",
    "github",
    "strict",
    "version",
    "help",
    "write",
    "color",
    "no-color"
  ]);
  let cmd = "";
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--") {
      cmd ||= "run";
      rest.push(...argv.slice(i + 1));
      break;
    }
    const m = /^--?([\w-]+)(?:=(.*))?$/.exec(a);
    if (m) {
      const k = { C: "dir", o: "out", h: "help", v: "version", y: "yes" }[m[1]] ?? m[1];
      if (VALUE.has(k)) o[k] = m[2] ?? argv[++i] ?? "";
      else if (KNOWN2.has(k)) o[k] = true;
      else throw new Error(`Unknown option ${a}. See: wontrun --help`);
      continue;
    }
    if (!cmd && CMD.includes(a)) {
      cmd = a;
      if (a === "run") {
        let k = i + 1;
        while (argv[k] && /^(-C|--dir)$/.test(argv[k])) {
          o.dir = argv[k + 1];
          k += 2;
        }
        if (argv[k] === "--") k++;
        rest.push(...argv.slice(k));
        break;
      }
      continue;
    }
    rest.push(a);
  }
  return { cmd: cmd || "check", rest, o };
}
async function start(cmd, cwd) {
  const q = (s) => /^[\w./:=@%+,-]+$/.test(s) ? s : WIN ? `"${s.replace(/"/g, '\\"')}"` : `'${s.replace(/'/g, `'\\''`)}'`, line = cmd.length === 1 ? cmd[0] : cmd.map(q).join(" ");
  let text = "", stopped = false;
  return new Promise((done) => {
    const p = spawn2(line, {
      cwd,
      shell: true,
      stdio: ["inherit", "pipe", "pipe"],
      env: { ...process.env, ...process.stdout.isTTY && !process.env.NO_COLOR ? { FORCE_COLOR: process.env.FORCE_COLOR ?? "1" } : {} }
    }), keep = (d, to) => {
      to.write(d);
      text = (text + d.toString("utf8")).slice(-4e5);
    };
    p.stdout.on("data", (d) => keep(d, process.stdout));
    p.stderr.on("data", (d) => keep(d, process.stderr));
    const stop2 = () => {
      stopped = true;
    };
    process.on("SIGINT", stop2);
    process.on("SIGTERM", () => {
      stopped = true;
      p.kill("SIGTERM");
    });
    p.on("error", (e) => done({ code: 127, text: text + e.message, stopped }));
    p.on("close", (code, sig) => {
      process.off("SIGINT", stop2);
      done({ code: code ?? (sig ? 130 : 1), text, stopped });
    });
  });
}
var stdin = async () => {
  const l = [];
  for await (const c2 of process.stdin) l.push(c2);
  return Buffer.concat(l).toString("utf8");
};
async function main(argv) {
  const { cmd, rest, o } = parse2(argv);
  if (o["no-color"]) setColor(false);
  if (o.color) setColor(true);
  if (o.version) {
    console.log(VERSION);
    return 0;
  }
  if (o.help || cmd === "help") {
    console.log(HELP);
    return 0;
  }
  const dir = path10.resolve(typeof o.dir === "string" ? o.dir : cmd === "check" && rest[0] ? rest[0] : ".");
  if (!isDir(dir)) {
    console.error(
      `${dir} isn't a folder.${cmd === "check" && rest.length ? ` To start a command, use: wontrun run ${rest.join(" ")}` : ""}`
    );
    return 2;
  }
  const areas = typeof o.only === "string" ? o.only.split(",").map((x) => x.trim()) : void 0, bad = areas?.find((a) => !["git", "version", "deps", "env", "services", "tools", "machine"].includes(a));
  if (bad) throw new Error(`Unknown area "${bad}". Use: git, version, deps, env, services, tools, machine`);
  const opt = { only: areas, network: !!o.network, repoOnly: !!o.repo };
  switch (cmd) {
    case "check": {
      const r = await inspect(dir, opt);
      console.log(o.json ? asJson(r) : o.markdown ? asMarkdown(r) : o.github ? asGithub(r) : report(r, !!o.all));
      if (o.github && process.env.GITHUB_STEP_SUMMARY) fs7.appendFileSync(process.env.GITHUB_STEP_SUMMARY, asMarkdown(r));
      return count(r.findings, "problem") || o.strict && count(r.findings, "warning") ? 1 : 0;
    }
    case "run": {
      if (!rest.length) throw new Error("Which command? For example: wontrun run npm run dev");
      const r = await start(rest, dir);
      if (r.code === 0) return 0;
      const root = await inspect(dir), e = explain(r.text, root, rest.length === 1 ? rest[0].split(/\s+/) : rest, dir);
      if (r.stopped && !e.answers.length) return r.code;
      console.error(dim(`
${"\u2500".repeat(Math.min(60, process.stdout.columns || 60))}`));
      console.error(answers(e));
      const x = e.answers[0]?.fix;
      if (process.stdin.isTTY && !r.stopped && x && (x.command || x.apply)) {
        const a = await ask(`${bold("Run the fix now?")} [y/N] `);
        if (a === "y" || a === "yes") {
          const ok = execute(x);
          console.log(ok ? green("Done. Start your command again.") : red("That didn't work."));
        }
      }
      return r.code;
    }
    case "explain": {
      const text = rest[0] && rest[0] !== "-" ? fs7.readFileSync(rest[0], "utf8") : process.stdin.isTTY ? "" : await stdin();
      if (!text.trim()) throw new Error("Give me a file, or send the text: npm run dev 2>&1 | wontrun explain");
      const e = explain(text, await inspect(dir), [], dir);
      console.log(
        o.json ? JSON.stringify(
          { answers: e.answers.map((a) => ({ ...a, fix: a.fix?.text })), line: e.line, suspects: e.suspects.map((s) => s.title) },
          null,
          2
        ) : answers(e)
      );
      return e.answers.length ? 0 : 1;
    }
    case "fix":
      return fixAll(dir, { ...opt, yes: !!o.yes, dry: !!o["dry-run"] });
    case "snapshot": {
      const s = await take(dir), t = JSON.stringify(s, null, 2) + "\n";
      if (o.json || o.out === "-") {
        process.stdout.write(t);
        return 0;
      }
      const f2 = typeof o.out === "string" && o.out ? o.out : `wontrun-${s.project.replace(/[^\w.-]+/g, "-").replace(/^-/, "")}.json`;
      fs7.writeFileSync(f2, t);
      console.log(
        `
Saved ${bold(f2)}

It has versions, package versions, names of settings (never their values) and
which services answer. Look through it, then send it to the person whose computer
behaves differently. They run:

  wontrun compare ${f2}
`
      );
      return 0;
    }
    case "compare": {
      if (!rest.length) throw new Error("Give me one or two snapshots, for example: wontrun compare theirs.json");
      const one = rest.length === 1, a = one ? await take(dir) : load(rest[0]), b = load(rest.at(-1)), n2 = (f2) => path10.basename(f2, ".json");
      if (o.json) {
        const { differences: differences2 } = await Promise.resolve().then(() => (init_snapshot(), snapshot_exports));
        console.log(JSON.stringify(differences2(a, b), null, 2));
      } else console.log(showDifferences(a, b, one ? "this computer" : n2(rest[0]), n2(rest.at(-1)), !!o.all, !!o.markdown));
      return 0;
    }
    case "env": {
      const r = await inspect(dir, { only: ["env"] });
      if (o.write) {
        const w = writeExample(r.project, r.env);
        console.log(
          w.length ? w.map((x) => `${green("Added")} ${x.added.length} to ${x.file}: ${x.added.join(", ")}`).join("\n") : "Every setting is already listed."
        );
        return 0;
      }
      const list2 = r.env.dirs.map((d) => {
        const u = r.env.uses.filter((x) => x.dir === d && !x.test), names = [...new Set(u.map((x) => x.name))].sort();
        return {
          folder: d || ".",
          settings: names.map((n2) => {
            const x = u.filter((y) => y.name === n2), v = r.env.value(n2, d);
            return {
              name: n2,
              required: x.some((y) => y.required),
              status: v === void 0 ? "missing" : v === "" ? "empty" : "set",
              documented: !!r.env.example(d)?.vars.has(n2),
              used: x.map((y) => `${y.file}:${y.line}`)
            };
          })
        };
      }).filter((x) => x.settings.length);
      if (o.json) console.log(JSON.stringify(list2, null, 2));
      else if (!list2.length) console.log("The code doesn't read any settings of its own.");
      else
        for (const l of list2) {
          console.log(`
${bold(l.folder === "." ? "This project" : l.folder)}
`);
          const w = Math.max(...l.settings.map((s) => s.name.length));
          for (const s of l.settings)
            console.log(
              `  ${s.name.padEnd(w)}  ${(s.status === "set" ? green : s.required ? red : dim)(s.status.padEnd(7))}  ${s.required ? "required" : dim("optional")}  ${dim(s.used[0] + (s.used.length > 1 ? ` and ${s.used.length - 1} more` : ""))}`
            );
        }
      if (!o.json && list2.length) console.log();
      return 0;
    }
    case "guide": {
      const g = guide(await inspect(dir, { only: ["env"] }));
      if (o.write) {
        const f2 = typeof o.out === "string" && o.out ? o.out : path10.join(dir, "SETUP.md");
        if (fs7.existsSync(f2) && !/npx github:Fhiroj93\/wontrun/.test(fs7.readFileSync(f2, "utf8")))
          throw new Error(`${f2} already exists and wasn't made by wontrun. Choose another name with --out.`);
        fs7.writeFileSync(f2, g);
        console.log(`${green("Saved")} ${path10.relative(process.cwd(), f2) || f2}`);
      } else process.stdout.write(g);
      return 0;
    }
  }
  return 2;
}
main(process.argv.slice(2)).then(
  (c2) => {
    process.exitCode = c2;
  },
  (e) => {
    console.error(red(e.message));
    if (process.env.WONTRUN_DEBUG) console.error(e.stack);
    process.exitCode = 2;
  }
);
export {
  main,
  parse2 as parse
};
