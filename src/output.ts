import type { Result } from "./engine";
import type { Explanation } from "./explain";
import type { Finding, Level } from "./types";
let color = !process.env.NO_COLOR && (!!process.env.FORCE_COLOR || !!process.stdout.isTTY);
export const setColor = (v: boolean) => {
  color = v;
};
const c = (n: number) => (s: string) => (color ? `\u001b[${n}m${s}\u001b[0m` : s);
export const red = c(31),
  yellow = c(33),
  green = c(32),
  blue = c(36),
  dim = c(2),
  bold = c(1);
const plain = process.platform === "win32" && !process.env.WT_SESSION && !process.env.TERM_PROGRAM && !process.env.TERM;
const MARK: Record<Level, string> = plain
    ? { problem: "x", warning: "!", info: "i", ok: "+" }
    : { problem: "✗", warning: "!", info: "i", ok: "✓" },
  PAINT: Record<Level, (s: string) => string> = { problem: red, warning: yellow, info: blue, ok: green };
/** Wraps to the width of the terminal and keeps the indentation. */
export function wrap(s: string, indent = 4): string {
  const w = Math.max(40, Math.min(100, process.stdout.columns || 100)) - indent,
    out: string[] = [];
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
export const count = (f: Finding[], l: Level) => f.filter((x) => x.level === l).length;
const n = (k: number, one: string, many = one + "s") => `${k} ${k === 1 ? one : many}`;
export function finding(f: Finding): string {
  return [
    `  ${PAINT[f.level](MARK[f.level])} ${f.level === "ok" ? f.title + (f.detail ? dim(`  ${f.detail}`) : "") : bold(f.title)}`,
    ...(f.level === "ok"
      ? []
      : [f.detail ? wrap(f.detail) : "", f.fix ? `    ${green("Fix:")} ${f.fix.text}` : "", f.where ? dim(`    ${f.where}`) : ""].filter(
          Boolean,
        )),
  ].join("\n");
}
export function report(r: Result, all = false): string {
  const f = r.findings,
    p = count(f, "problem"),
    w = count(f, "warning"),
    out: string[] = [""],
    show = (l: Level, title: string) => {
      const x = f.filter((y) => y.level === l);
      if (x.length) out.push(bold(title), "", ...x.map((y) => finding(y) + (l === "ok" ? "" : "\n")), ...(l === "ok" ? [""] : []));
    };
  show("problem", "Stops the project from running");
  show("warning", "May cause trouble");
  if (all) show("info", "Good to know");
  if (all || (!p && !w)) show("ok", "Fine");
  const hidden = all
    ? ""
    : [count(f, "info") ? n(count(f, "info"), "note") : "", p || w ? `${count(f, "ok")} fine` : ""].filter(Boolean).join(", ");
  out.push(
    p
      ? red(bold(`${n(p, "problem")}${w ? `, ${n(w, "warning")}` : ""}`))
      : w
        ? yellow(bold(`Nothing blocks it, ${n(w, "warning")}`))
        : f.length
          ? green(bold("This project should run here."))
          : "Nothing to check in this folder. Is it a project?",
    dim(`${r.project.files.length} files read in ${(r.ms / 1000).toFixed(1)} s${hidden ? `. Not shown: ${hidden} (--all)` : ""}`),
  );
  if (f.some((x) => x.level !== "ok" && (x.fix?.command || x.fix?.apply)))
    out.push(dim(`Run "wontrun fix" to solve what can be solved automatically.`));
  return out.join("\n") + "\n";
}
const clean = (f: Finding) => ({
  id: f.id,
  level: f.level,
  scope: f.scope,
  title: f.title,
  ...(f.detail ? { detail: f.detail } : {}),
  ...(f.where ? { where: f.where } : {}),
  ...(f.fix ? { fix: f.fix.text } : {}),
});
export const asJson = (r: Result) =>
  JSON.stringify(
    {
      tool: "wontrun",
      version: 1,
      problems: count(r.findings, "problem"),
      warnings: count(r.findings, "warning"),
      findings: r.findings.map(clean),
    },
    null,
    2,
  );
export function asMarkdown(r: Result): string {
  const f = r.findings,
    part = (l: Level, t: string) => {
      const x = f.filter((y) => y.level === l);
      return x.length
        ? `### ${t}\n\n${x.map((y) => `- **${y.title}**${y.where ? ` (\`${y.where}\`)` : ""}${y.detail ? `  \n  ${y.detail.replace(/\n/g, " ")}` : ""}${y.fix ? `  \n  Fix: \`${y.fix.text}\`` : ""}`).join("\n")}\n`
        : "";
    };
  return (
    [
      "## wontrun report\n",
      part("problem", "Stops the project from running"),
      part("warning", "May cause trouble"),
      part("info", "Good to know"),
      `<details><summary>${count(f, "ok")} checks are fine</summary>\n\n${f
        .filter((x) => x.level === "ok")
        .map((x) => `- ${x.title}${x.detail ? ` (${x.detail})` : ""}`)
        .join("\n")}\n\n</details>`,
    ]
      .filter(Boolean)
      .join("\n") + "\n"
  );
}
/** Notes that GitHub shows next to the changed lines. */
export function asGithub(r: Result): string {
  const e = (s: string) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A"),
    p = (s: string) => e(s).replace(/:/g, "%3A").replace(/,/g, "%2C");
  return r.findings
    .filter((f) => f.level !== "ok")
    .map((f) => {
      const m = /^(.+?)(?::(\d+))?$/.exec(f.where ?? "");
      return `::${f.level === "problem" ? "error" : f.level === "warning" ? "warning" : "notice"} ${f.where && r.project.has(m![1]) ? `file=${p(m![1])}${m![2] ? `,line=${m![2]}` : ""},` : ""}title=${p(f.title)}::${e([f.detail, f.fix && `Fix: ${f.fix.text}`].filter(Boolean).join("\n") || f.title)}`;
    })
    .join("\n");
}
export function answers(e: Explanation): string {
  const out: string[] = ["", bold(e.answers.length ? "Why it failed" : "No known error matches exactly"), ""];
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
