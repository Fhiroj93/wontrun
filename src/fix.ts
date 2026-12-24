import { spawnSync } from "node:child_process";
import readline from "node:readline/promises";
import { inspect, type Options } from "./engine";
import { bold, count, dim, finding, green, red, yellow } from "./output";
import { launch, which } from "./sys";
import type { Finding, Fix } from "./types";
/** Runs a fix where the person can see its output. */
export function execute(x: Fix): boolean {
  if (x.apply) {
    try {
      console.log("  " + x.apply());
      return true;
    } catch (e) {
      console.log(red("  " + (e as Error).message));
      return false;
    }
  }
  const [name, ...args] = x.command!,
    bin = name.includes("/") || name.includes("\\") ? name : which(name);
  if (!bin) {
    console.log(red(`  ${name} isn't installed, so this can't be run.`));
    return false;
  }
  console.log(dim(`  $ ${x.command!.join(" ")}`));
  const l = launch(bin, args),
    r = spawnSync(l.file, l.args, { cwd: x.cwd, stdio: "inherit", windowsVerbatimArguments: l.verbatim, env: process.env });
  return r.status === 0;
}
export async function ask(q: string): Promise<string> {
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
const able = (f: Finding) => f.level !== "ok" && f.level !== "info" && !!(f.fix?.command || f.fix?.apply);
/** Solves one thing at a time and looks again after each, because one fix often changes what is left. */
export async function fixAll(root: string, o: Options & { yes?: boolean; dry?: boolean }): Promise<number> {
  const tried = new Set<string>();
  let done = 0,
    r = await inspect(root, o);
  if (o.dry) {
    const l = r.findings.filter(able);
    console.log(
      l.length
        ? `\n${bold("These can be solved automatically")}\n\n${l.map(finding).join("\n\n")}\n`
        : "Nothing can be solved automatically.",
    );
    return 0;
  }
  for (;;) {
    const f = r.findings.find((x) => able(x) && !tried.has(x.id));
    if (!f) break;
    tried.add(f.id);
    console.log("\n" + finding(f));
    let go = false;
    if (o.yes) {
      go = !!f.fix!.safe;
      if (!go) console.log(yellow("    Skipped, because this one needs your decision."));
    } else {
      const a = await ask(`    ${f.fix!.apply ? "Do it" : "Run it"}? [Y/n/q] `);
      if (a === "q") break;
      go = a === "" || a === "y" || a === "yes";
      if (!process.stdin.isTTY) {
        console.log(yellow("    There is no keyboard to ask. Use --yes to run the safe ones."));
        break;
      }
    }
    if (!go) continue;
    const ok = execute(f.fix!);
    console.log(ok ? green("  Done") : red("  That didn't work"));
    if (ok) done++;
    r = await inspect(root, o);
    if (ok && r.findings.some((x) => x.id === f.id && x.level === f.level))
      console.log(yellow("  The problem is still there. Look at the output above."));
  }
  const left = r.findings.filter((x) => x.level === "problem");
  console.log(
    `\n${done ? green(`${done} solved. `) : ""}${left.length ? bold(`${left.length} left for you:`) + "\n\n" + left.map((x) => finding(x)).join("\n\n") : green(bold("Nothing blocks the project any more."))}${count(r.findings, "warning") ? dim(`\n\n${count(r.findings, "warning")} warnings, see: wontrun`) : ""}\n`,
  );
  return left.length ? 1 : 0;
}
