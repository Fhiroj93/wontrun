import path from "node:path";
import { checkGit, checkMachine, checkTools } from "./checks";
import { checkNode, checkOthers, checkPython } from "./deps";
import { checkEnv, envState, type EnvState } from "./env";
import { Project } from "./project";
import { checkRuntimes, forgetVersions, needs, questions } from "./runtimes";
import { checkServices, composeServices, dockerQuestions, forgetDocker } from "./services";
import { ahead, ignoreBinsIn } from "./sys";
import type { Finding, Need } from "./types";

export interface Result {
  project: Project;
  env: EnvState;
  needs: Need[];
  findings: Finding[];
  ms: number;
}
export interface Options {
  only?: string[];
  network?: boolean;
  /** Leave out checks that need other programs */ repoOnly?: boolean;
}
const RANK = { problem: 0, warning: 1, info: 2, ok: 3 };
/** The order in which problems should be solved: you can't install packages without the language. */
const ORDER = [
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
  "script",
];
export const area = (f: Finding) => f.id.split(/[.:]/)[0];
export async function inspect(root: string, o: Options = {}): Promise<Result> {
  const t = Date.now();
  ignoreBinsIn([path.resolve(root)]);
  const project = new Project(root),
    n = needs(project),
    env = envState(project),
    findings: Finding[] = [];
  // Between two checks, "fix" may have installed or started something.
  forgetVersions();
  forgetDocker();
  const wants = (a: string) => !o.only?.length || o.only.includes(a);
  await ahead([
    ...(wants("version") ? questions([...new Set(n.map((x) => x.tool))]) : []),
    ...(wants("services") && !o.repoOnly && composeServices(project, env).length ? dockerQuestions : []),
  ]);
  const parts: [string, () => Finding[] | Promise<Finding[]>][] = [
    ["git", () => checkGit(project)],
    [
      "version",
      () =>
        checkRuntimes(n, {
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
            "build.gradle",
          ].some((f) => project.has(f)),
        }),
    ],
    ["deps", () => [...checkNode(project), ...checkPython(project), ...checkOthers(project)]],
    ["env", () => checkEnv(project, env)],
    ["services", () => (o.repoOnly ? [] : checkServices(project, env, { network: o.network }))],
    ["tools", () => checkTools(project, new Set(n.map((x) => (x.tool === "rust" ? "cargo" : x.tool === "python" ? "python3" : x.tool))))],
    ["machine", () => (o.repoOnly ? [] : checkMachine(project))],
  ];
  for (const [name, f] of parts) {
    if (o.only?.length && !o.only.includes(name)) continue;
    try {
      findings.push(...(await f()));
    } catch (e) {
      findings.push({
        id: `internal.${name}`,
        level: "info",
        scope: "machine",
        title: `The "${name}" checks stopped with an error`,
        detail: (e as Error).stack?.split("\n").slice(0, 3).join(" "),
      });
    }
  }
  // Programs that the project itself names in its settings file.
  for (const [t, v] of Object.entries(project.config.tools ?? {}))
    for (const x of findings)
      if (x.id === `version.${t}` && x.level !== "ok" && x.where === ".wontrun.json") {
        x.id = `tool.${t}`;
        if (typeof v === "object" && v.install) x.fix = { text: v.install };
      }
  const off = project.config.ignore ?? [],
    hidden = (id: string) =>
      off.some((i) => id === i || id.startsWith(i + ".") || id.startsWith(i + ":") || (i.endsWith("*") && id.startsWith(i.slice(0, -1)))),
    seen = new Set<string>();
  const list = findings
    .filter((f) => !hidden(f.id) && (!o.repoOnly || f.scope === "repo") && !seen.has(f.id) && seen.add(f.id))
    .sort((a, b) => RANK[a.level] - RANK[b.level] || ORDER.indexOf(area(a)) - ORDER.indexOf(area(b)));
  return { project, env, needs: n, findings: list, ms: Date.now() - t };
}
