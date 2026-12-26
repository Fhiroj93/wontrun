import type { Ran } from "../../src/types";
import fs from "./fs";
/** Stands in for src/sys.ts. A website can't look at the computer, so nothing is asked and nothing is claimed about it. */
export const WIN = process.platform === "win32",
  MAC = process.platform === "darwin",
  LINUX = process.platform === "linux",
  WSL = false;
const none: Ran = { ok: false, out: "", err: "", code: null };
let absent = "";
/** Programs that the pasted message itself calls missing. */
export const setMessage = (text: string) => {
  absent = text;
};
/** Nobody knows whether the visitor has one of these, so no answer may depend on it. */
const EXTRA = /^(mise|asdf|volta|fnm|nvm|pyenv|rbenv|sdk|dnf|yum|pacman|zypper|apk|port|choco|scoop|corepack|uv)$/;
export const which = (name: string): string | null => {
  if (EXTRA.test(name) || new RegExp(`no '${name.replace(/\W/g, "\\$&")}' command could be found`).test(absent)) return null;
  const n = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(
    `(?:^|[\\s:"'\`/])${n}(?:['"\`]? is not recognized|: (?:command )?not found|: No such file)|command not found: ${n}\\b|(?:not found|ENOENT)[: ]+${n}\\b`,
    "m",
  ).test(absent)
    ? null
    : `/usr/bin/${name}`;
};
export const run = (): Ran => none;
export const runAsync = async (): Promise<Ran> => none;
export const ahead = async () => {};
export const ignoreBinsIn = () => {};
export const launch = (file: string, args: string[]) => ({ file, args, verbatim: false });
export const listening = async () => false;
export const openPort = async () => false;
export const holderOf = () => null;
export const tidyPath = (p: string) => p.replace(/^\/project\/?/, "");
export const read = (p: string, max = 4e6): string | null => {
  try {
    const t = fs.readFileSync(p);
    return t.length <= max ? t.replace(/^\uFEFF/, "") : null;
  } catch {
    return null;
  }
};
export const exists = (p: string) => fs.existsSync(p);
export const isDir = (p: string) => exists(p) && fs.statSync(p).isDirectory();
export const list = (p: string): string[] => (isDir(p) ? (fs.readdirSync(p) as string[]) : []);
export const json = <T = Record<string, unknown>>(p: string): T | null => {
  try {
    return JSON.parse(read(p, 64e6) ?? "") as T;
  } catch {
    return null;
  }
};
