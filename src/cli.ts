import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { inspect, type Options } from "./engine";
import { writeExample } from "./env";
import { explain } from "./explain";
import { ask, execute, fixAll } from "./fix";
import { guide } from "./guide";
import { answers, asGithub, asJson, asMarkdown, bold, count, dim, green, red, report, setColor } from "./output";
import { isDir, WIN } from "./sys";
import { load, showDifferences, take } from "./snapshot";
import { VERSION } from "./about";

const HELP = `${bold("wontrun")} finds out why a project won't run on your computer.

  wontrun                     Check the project in this folder
  wontrun run npm run dev     Start a command. If it fails, explain why
  wontrun explain error.log   Explain an error from a file, or: … | wontrun explain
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
interface Args {
  cmd: string;
  rest: string[];
  o: Record<string, string | boolean>;
}
/** Options for "run" end at the command, so that "wontrun run npm run dev --port 3000" keeps its own. */
export function parse(argv: string[]): Args {
  const o: Args["o"] = {},
    rest: string[] = [],
    CMD = ["check", "run", "explain", "fix", "snapshot", "compare", "env", "guide", "help"],
    VALUE = new Set(["dir", "only", "out"]),
    KNOWN = new Set([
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
      "no-color",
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
      const k = ({ C: "dir", o: "out", h: "help", v: "version", y: "yes" } as Record<string, string>)[m[1]] ?? m[1];
      if (VALUE.has(k)) o[k] = m[2] ?? argv[++i] ?? "";
      else if (KNOWN.has(k)) o[k] = true;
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
async function start(cmd: string[], cwd: string): Promise<{ code: number; text: string; stopped: boolean }> {
  const q = (s: string) => (/^[\w./:=@%+,-]+$/.test(s) ? s : WIN ? `"${s.replace(/"/g, '\\"')}"` : `'${s.replace(/'/g, `'\\''`)}'`),
    line = cmd.length === 1 ? cmd[0] : cmd.map(q).join(" ");
  let text = "",
    stopped = false;
  return new Promise((done) => {
    const p = spawn(line, {
        cwd,
        shell: true,
        stdio: ["inherit", "pipe", "pipe"],
        env: { ...process.env, ...(process.stdout.isTTY && !process.env.NO_COLOR ? { FORCE_COLOR: process.env.FORCE_COLOR ?? "1" } : {}) },
      }),
      keep = (d: Buffer, to: NodeJS.WriteStream) => {
        to.write(d);
        text = (text + d.toString("utf8")).slice(-400_000);
      };
    p.stdout.on("data", (d) => keep(d, process.stdout));
    p.stderr.on("data", (d) => keep(d, process.stderr));
    const stop = () => {
      stopped = true;
    };
    process.on("SIGINT", stop);
    process.on("SIGTERM", () => {
      stopped = true;
      p.kill("SIGTERM");
    });
    p.on("error", (e) => done({ code: 127, text: text + e.message, stopped }));
    p.on("close", (code, sig) => {
      process.off("SIGINT", stop);
      done({ code: code ?? (sig ? 130 : 1), text, stopped });
    });
  });
}
const stdin = async () => {
  const l: Buffer[] = [];
  for await (const c of process.stdin) l.push(c as Buffer);
  return Buffer.concat(l).toString("utf8");
};

export async function main(argv: string[]): Promise<number> {
  const { cmd, rest, o } = parse(argv);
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
  const dir = path.resolve(typeof o.dir === "string" ? o.dir : cmd === "check" && rest[0] ? rest[0] : ".");
  if (!isDir(dir)) {
    console.error(
      `${dir} isn't a folder.${cmd === "check" && rest.length ? ` To start a command, use: wontrun run ${rest.join(" ")}` : ""}`,
    );
    return 2;
  }
  const areas = typeof o.only === "string" ? o.only.split(",").map((x) => x.trim()) : undefined,
    bad = areas?.find((a) => !["git", "version", "deps", "env", "services", "tools", "machine"].includes(a));
  if (bad) throw new Error(`Unknown area "${bad}". Use: git, version, deps, env, services, tools, machine`);
  const opt: Options = { only: areas, network: !!o.network, repoOnly: !!o.repo };
  switch (cmd) {
    case "check": {
      const r = await inspect(dir, opt);
      console.log(o.json ? asJson(r) : o.markdown ? asMarkdown(r) : o.github ? asGithub(r) : report(r, !!o.all));
      if (o.github && process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, asMarkdown(r));
      return count(r.findings, "problem") || (o.strict && count(r.findings, "warning")) ? 1 : 0;
    }
    case "run": {
      if (!rest.length) throw new Error("Which command? For example: wontrun run npm run dev");
      const r = await start(rest, dir);
      if (r.code === 0) return 0;
      const root = await inspect(dir),
        e = explain(r.text, root, rest.length === 1 ? rest[0].split(/\s+/) : rest, dir);
      if (r.stopped && !e.answers.length) return r.code;
      console.error(dim(`\n${"─".repeat(Math.min(60, process.stdout.columns || 60))}`));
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
      const text = rest[0] && rest[0] !== "-" ? fs.readFileSync(rest[0], "utf8") : process.stdin.isTTY ? "" : await stdin();
      if (!text.trim()) throw new Error("Give me a file, or send the text: npm run dev 2>&1 | wontrun explain");
      const e = explain(text, await inspect(dir), [], dir);
      console.log(
        o.json
          ? JSON.stringify(
              { answers: e.answers.map((a) => ({ ...a, fix: a.fix?.text })), line: e.line, suspects: e.suspects.map((s) => s.title) },
              null,
              2,
            )
          : answers(e),
      );
      return e.answers.length ? 0 : 1;
    }
    case "fix":
      return fixAll(dir, { ...opt, yes: !!o.yes, dry: !!o["dry-run"] });
    case "snapshot": {
      const s = await take(dir),
        t = JSON.stringify(s, null, 2) + "\n";
      if (o.json || o.out === "-") {
        process.stdout.write(t);
        return 0;
      }
      const f = typeof o.out === "string" && o.out ? o.out : `wontrun-${s.project.replace(/[^\w.-]+/g, "-").replace(/^-/, "")}.json`;
      fs.writeFileSync(f, t);
      console.log(
        `\nSaved ${bold(f)}\n\nIt has versions, package versions, names of settings (never their values) and\nwhich services answer. Look through it, then send it to the person whose computer\nbehaves differently. They run:\n\n  wontrun compare ${f}\n`,
      );
      return 0;
    }
    case "compare": {
      if (!rest.length) throw new Error("Give me one or two snapshots, for example: wontrun compare theirs.json");
      const one = rest.length === 1,
        a = one ? await take(dir) : load(rest[0]),
        b = load(rest.at(-1)!),
        n = (f: string) => path.basename(f, ".json");
      if (o.json) {
        const { differences } = await import("./snapshot");
        console.log(JSON.stringify(differences(a, b), null, 2));
      } else console.log(showDifferences(a, b, one ? "this computer" : n(rest[0]), n(rest.at(-1)!), !!o.all, !!o.markdown));
      return 0;
    }
    case "env": {
      const r = await inspect(dir, { only: ["env"] });
      if (o.write) {
        const w = writeExample(r.project, r.env);
        console.log(
          w.length
            ? w.map((x) => `${green("Added")} ${x.added.length} to ${x.file}: ${x.added.join(", ")}`).join("\n")
            : "Every setting is already listed.",
        );
        return 0;
      }
      const list = r.env.dirs
        .map((d) => {
          const u = r.env.uses.filter((x) => x.dir === d && !x.test),
            names = [...new Set(u.map((x) => x.name))].sort();
          return {
            folder: d || ".",
            settings: names.map((n) => {
              const x = u.filter((y) => y.name === n),
                v = r.env.value(n, d);
              return {
                name: n,
                required: x.some((y) => y.required),
                status: v === undefined ? "missing" : v === "" ? "empty" : "set",
                documented: !!r.env.example(d)?.vars.has(n),
                used: x.map((y) => `${y.file}:${y.line}`),
              };
            }),
          };
        })
        .filter((x) => x.settings.length);
      if (o.json) console.log(JSON.stringify(list, null, 2));
      else if (!list.length) console.log("The code doesn't read any settings of its own.");
      else
        for (const l of list) {
          console.log(`\n${bold(l.folder === "." ? "This project" : l.folder)}\n`);
          const w = Math.max(...l.settings.map((s) => s.name.length));
          for (const s of l.settings)
            console.log(
              `  ${s.name.padEnd(w)}  ${(s.status === "set" ? green : s.required ? red : dim)(s.status.padEnd(7))}  ${s.required ? "required" : dim("optional")}  ${dim(s.used[0] + (s.used.length > 1 ? ` and ${s.used.length - 1} more` : ""))}`,
            );
        }
      if (!o.json && list.length) console.log();
      return 0;
    }
    case "guide": {
      const g = guide(await inspect(dir, { only: ["env"] }));
      if (o.write) {
        const f = typeof o.out === "string" && o.out ? o.out : path.join(dir, "SETUP.md");
        if (fs.existsSync(f) && !/npx github:Fhiroj93\/wontrun/.test(fs.readFileSync(f, "utf8")))
          throw new Error(`${f} already exists and wasn't made by wontrun. Choose another name with --out.`);
        fs.writeFileSync(f, g);
        console.log(`${green("Saved")} ${path.relative(process.cwd(), f) || f}`);
      } else process.stdout.write(g);
      return 0;
    }
  }
  return 2;
}
main(process.argv.slice(2)).then(
  (c) => {
    process.exitCode = c;
  },
  (e: Error) => {
    console.error(red(e.message));
    if (process.env.WONTRUN_DEBUG) console.error(e.stack);
    process.exitCode = 2;
  },
);
