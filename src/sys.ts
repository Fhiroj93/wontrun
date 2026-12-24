import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import type { Ran } from "./types";

export const WIN = process.platform === "win32",
  MAC = process.platform === "darwin",
  LINUX = process.platform === "linux";
export const WSL = LINUX && /microsoft/i.test(os.release());
/** A neutral folder. Tools are asked for their version from here, so that nothing inside the project gets executed. */
const NEUTRAL = os.homedir() || os.tmpdir();
const QUIET = {
  COREPACK_ENABLE_DOWNLOAD_PROMPT: "0",
  COREPACK_ENABLE_PROJECT_SPEC: "0",
  RUSTUP_AUTO_INSTALL: "0",
  GOTOOLCHAIN: "local",
  DOTNET_CLI_TELEMETRY_OPTOUT: "1",
  DOTNET_NOLOGO: "1",
  NO_COLOR: "1",
  NO_UPDATE_NOTIFIER: "1",
  PYTHONDONTWRITEBYTECODE: "1",
};

let ignored: string[] = [];
/** Folders whose programs must not be picked up, such as the project itself and npx's own cache. */
export const ignoreBinsIn = (dirs: string[]) => {
  ignored = dirs.map((d) => path.resolve(d));
  found.clear();
};
const found = new Map<string, string | null>();
/** Finds a program on PATH without running anything. */
export function which(name: string): string | null {
  if (found.has(name)) return found.get(name)!;
  const exts = WIN
    ? path.extname(name)
      ? [""]
      : (process.env.PATHEXT ?? ".COM;.EXE;.BAT;.CMD").split(";").map((e) => e.toLowerCase())
    : [""];
  let hit: string | null = null;
  outer: for (const raw of (process.env.PATH ?? process.env.Path ?? "").split(path.delimiter)) {
    const dir = raw.replace(/^"|"$/g, "");
    if (
      !dir ||
      !path.isAbsolute(dir) ||
      /[\\/]node_modules[\\/]\.bin$/.test(dir) ||
      /[\\/]_npx[\\/]/.test(dir) ||
      ignored.some((i) => dir === i || dir.startsWith(i + path.sep))
    )
      continue;
    for (const e of exts) {
      const p = path.join(dir, name + e);
      try {
        if (!fs.statSync(p).isFile()) continue;
        if (!WIN) fs.accessSync(p, fs.constants.X_OK);
        hit = p;
        break outer;
      } catch {
        /* not here */
      }
    }
  }
  // The Microsoft Store puts fake python.exe files on PATH that only open the Store.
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
const quote = (a: string) => (/^[\w./:=@%+,-]+$/.test(a) ? a : `"${a.replace(/"/g, '\\"')}"`);
export function launch(bin: string, args: string[]): { file: string; args: string[]; verbatim: boolean } {
  return WIN && /\.(cmd|bat)$/i.test(bin)
    ? { file: process.env.ComSpec ?? "cmd.exe", args: ["/d", "/s", "/c", `"${[bin, ...args].map(quote).join(" ")}"`], verbatim: true }
    : { file: bin, args, verbatim: false };
}
/** Runs a known program by its full path, with a time limit. */
/** Answers that were collected ahead of time. */
const early = new Map<string, Ran>();
/** Starts slow programs at the same time. On Windows each of them can take a second or more. */
export async function ahead(commands: [name: string, args: string[], timeout?: number][]): Promise<void> {
  early.clear();
  await Promise.all(
    commands.map(async ([name, args, timeout]) => {
      const bin = path.isAbsolute(name) ? name : which(name);
      if (bin) early.set([bin, ...args].join("\0"), await runAsync(bin, args, timeout ?? 15000));
    }),
  );
}
export function run(name: string, args: string[], o: { cwd?: string; timeout?: number; env?: Record<string, string> } = {}): Ran {
  const bin = path.isAbsolute(name) ? name : which(name);
  if (!bin) return { ok: false, out: "", err: "not found", code: null };
  const known = o.cwd || o.env ? undefined : early.get([bin, ...args].join("\0"));
  if (known) return known;
  const l = launch(bin, args),
    r = spawnSync(l.file, l.args, {
      cwd: o.cwd ?? NEUTRAL,
      timeout: o.timeout ?? 8000,
      encoding: "utf8",
      windowsHide: true,
      windowsVerbatimArguments: l.verbatim,
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 32e6,
      env: { ...process.env, ...QUIET, ...o.env },
    });
  return { ok: r.status === 0, out: (r.stdout ?? "").trim(), err: (r.stderr ?? "").trim() || (r.error?.message ?? ""), code: r.status };
}
export function runAsync(name: string, args: string[], timeout = 8000, cwd = NEUTRAL): Promise<Ran> {
  const bin = path.isAbsolute(name) ? name : which(name);
  if (!bin) return Promise.resolve({ ok: false, out: "", err: "not found", code: null });
  return new Promise((done) => {
    const l = launch(bin, args);
    let out = "",
      err = "",
      over = false;
    const end = (code: number | null) => {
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
        env: { ...process.env, ...QUIET },
      }),
      t = setTimeout(() => {
        p.kill("SIGKILL");
        err += " timed out";
        end(null);
      }, timeout);
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("error", (e) => {
      err += e.message;
      end(null);
    });
    p.on("close", end);
  });
}
export const read = (p: string, max = 4e6): string | null => {
  try {
    const s = fs.statSync(p);
    return s.isFile() && s.size <= max ? fs.readFileSync(p, "utf8").replace(/^\uFEFF/, "") : null;
  } catch {
    return null;
  }
};
export const exists = (p: string) => {
  try {
    fs.accessSync(p);
    return true;
  } catch {
    return false;
  }
};
export const isDir = (p: string) => {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
};
export const list = (p: string): string[] => {
  try {
    return fs.readdirSync(p);
  } catch {
    return [];
  }
};
export const json = <T = Record<string, unknown>>(p: string): T | null => {
  const t = read(p, 64e6);
  if (t === null) return null;
  try {
    return JSON.parse(t) as T;
  } catch {
    return null;
  }
};
/** Is something listening? Only ever used for this computer unless --network is given. */
export const listening = (port: number, host = "127.0.0.1", timeout = 700): Promise<boolean> =>
  new Promise((done) => {
    const s = net.connect({ port, host });
    const end = (v: boolean) => {
      s.destroy();
      done(v);
    };
    s.setTimeout(timeout, () => end(false));
    s.once("connect", () => end(true));
    s.once("error", () => end(false));
  });
export const openPort = async (port: number) => (await listening(port)) || (await listening(port, "::1"));

export interface Holder {
  pid: number;
  name: string;
  command?: string;
}
export function holderOf(port: number): Holder | null {
  if (WIN) {
    const r = run("netstat", ["-ano", "-p", "TCP"]),
      m = r.out
        .split(/\r?\n/)
        .map((l) => l.trim().split(/\s+/))
        .find((c) => c[0] === "TCP" && c[1]?.endsWith(":" + port) && /LISTEN|ABH/i.test(c[3] ?? "")),
      pid = Number(m?.[4]);
    if (!pid) return null;
    const t = run("tasklist", ["/FI", `PID eq ${pid}`, "/FO", "CSV", "/NH"]).out;
    return { pid, name: /^"([^"]+)"/.exec(t)?.[1] ?? "unknown program" };
  }
  const l = which("lsof") ? run("lsof", ["-nP", `-iTCP:${port}`, "-sTCP:LISTEN", "-Fpc"]).out : "";
  let pid = Number(/^p(\d+)/m.exec(l)?.[1]),
    name = /^c(.+)/m.exec(l)?.[1] ?? "";
  if (!pid && which("ss")) {
    const m = /users:\(\("([^"]+)",pid=(\d+)/.exec(run("ss", ["-ltnpH", `sport = :${port}`]).out);
    if (m) {
      name = m[1];
      pid = Number(m[2]);
    }
  }
  if (!pid) return null;
  const command = run("ps", ["-o", "command=", "-p", String(pid)]).out.slice(0, 160);
  return { pid, name, ...(command ? { command } : {}) };
}
export const tidyPath = (p: string) => {
  const h = os.homedir();
  return h && p.startsWith(h) ? "~" + p.slice(h.length) : p;
};
