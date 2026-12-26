import path from "node:path";
import type { Result } from "./engine";
import { RULES, type Answer } from "./rules";
import type { Finding } from "./types";
export const strip = (s: string) =>
  s
    .replace(/\u001b\[[0-9;?]*[ -/]*[@-~]|\u001b\][^\u0007]*\u0007/g, "")
    .replace(/\r(?!\n)/g, "\n")
    .replace(/\r\n/g, "\n");
/** The line that most likely says what went wrong. */
export function mainLine(text: string): string | null {
  const l = text
      .split("\n")
      .map((x) => x.trim())
      .filter(Boolean),
    good =
      /^(\w*(Error|Exception)\b[^:]*:|error(\[\w+\])?:|fatal:|panic:|ERROR\b|\[ERROR\]|npm error (?!code|errno|path|A complete|command)|E {2,}|FAILED|✖|×|Caused by:)/,
    bad = /^(at |npm (ERR!|error) (A complete log|code|errno))|exit(ed)? (with )?(code|status)|ELIFECYCLE|Traceback/i;
  for (let i = l.length - 1; i >= 0; i--) if (good.test(l[i]) && !bad.test(l[i])) return l[i].slice(0, 300);
  return (
    l
      .filter((x) => /error|fail|cannot|not found|denied|unable/i.test(x) && !bad.test(x))
      .at(-1)
      ?.slice(0, 300) ??
    l.at(-1)?.slice(0, 300) ??
    null
  );
}
export interface Explanation {
  answers: Answer[];
  line: string | null;
  /** Problems of the project that could be the cause when no rule fits */ suspects: Finding[];
}
/** Compares the output of a failed command with known errors, and those with the facts about this project. */
export function explain(raw: string, r: Result, cmd: string[] = [], dir = r.project.root): Explanation {
  const text = strip(raw).slice(-300_000),
    rel = path.relative(r.project.root, dir).replace(/\\/g, "/"),
    c = { r, dir: rel.startsWith("..") ? "" : rel, cmd, text },
    out: Answer[] = [];
  RULES.forEach(([id, re, make]) => {
    const all = [...text.matchAll(new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g"))].slice(0, 12);
    for (const m of all) {
      let a: ReturnType<typeof make> = null;
      try {
        a = make(m, c);
      } catch {
        /* a rule must never hide the others */
      }
      if (a) {
        const next = { sure: 0.9, ...a, id };
        if (!out.some((o) => o.what === next.what)) out.push(next);
        break;
      }
    }
  });
  // Causes come before their consequences.
  const beats: Record<string, string[]> = {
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
    command: ["module"],
  };
  const ids = new Set(out.map((a) => a.id)),
    kept = out.filter((a) => ![...ids].some((i) => beats[i]?.includes(a.id))).sort((a, b) => b.sure - a.sure),
    top = kept[0]?.sure ?? 0;
  const suspects = r.findings.filter((x) => x.level === "problem" && !kept.some((a) => a.what === x.title));
  return { answers: kept.filter((a) => a.sure >= top - 0.12).slice(0, 3), line: mainLine(text), suspects };
}
