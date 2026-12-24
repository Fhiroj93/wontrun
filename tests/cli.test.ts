import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { project } from "./project";

const CLI = path.resolve(import.meta.dirname, "../dist/cli.mjs");
const run = (cwd: string, args: string[], input = "") => {
  const r = spawnSync(process.execPath, [CLI, ...args], {
    cwd,
    input,
    encoding: "utf8",
    env: { ...process.env, NO_COLOR: "1", FORCE_COLOR: undefined, API_KEY: undefined } as NodeJS.ProcessEnv,
  });
  return { code: r.status, out: r.stdout, err: r.stderr, all: r.stdout + r.stderr };
};
const FILES = {
  "package.json": '{"name":"shop","engines":{"node":">=18"},"scripts":{"dev":"node a.js"}}',
  "a.js": 'if (!process.env.API_KEY) throw new Error("API_KEY is missing");\nconsole.log("up");',
  ".env.example": "API_KEY=\n",
};

describe("the program itself", () => {
  it("checks a project and says so with its exit code", () => {
    const d = project(FILES),
      bad = run(d, []);
    expect(bad.out).toContain("There is no .env file");
    expect(bad.code).toBe(1);
    fs.writeFileSync(path.join(d, ".env"), "API_KEY=k3u8d7\n");
    const good = run(d, []);
    expect(good.out).toContain("This project should run here.");
    expect(good.code).toBe(0);
  });
  it("explains a command that fails, keeps its exit code, and stays out of the way when it works", () => {
    const d = project(FILES),
      r = run(d, ["run", process.execPath, "a.js"]);
    expect(r.err).toContain("API_KEY isn't set");
    expect(r.code).toBe(1);
    expect(run(d, ["run", process.execPath, "-e", "process.exit(7)"]).code).toBe(7);
    const ok = run(d, ["run", process.execPath, "-p", "'a b'.length + 1"]);
    expect(ok.all.trim()).toBe("4");
    expect(ok.code).toBe(0);
  });
  it("explains text from a pipe or a file", () => {
    const d = project({ ...FILES, "error.log": 'npm error Missing script: "start"' });
    expect(run(d, ["explain"], "ModuleNotFoundError: No module named 'yaml'").out).toContain("PyYAML");
    expect(run(d, ["explain", "error.log"]).out).toContain("npm run dev");
  });
  it("fixes what is safe and never overwrites a .env file", () => {
    const d = project(FILES);
    expect(run(d, ["fix", "--dry-run"]).out).toContain("Copy .env.example to .env");
    expect(fs.existsSync(path.join(d, ".env"))).toBe(false);
    run(d, ["fix", "--yes"]);
    expect(fs.readFileSync(path.join(d, ".env"), "utf8")).toBe("API_KEY=\n");
    fs.writeFileSync(path.join(d, ".env"), "API_KEY=mine\n");
    run(d, ["fix", "--yes"]);
    expect(fs.readFileSync(path.join(d, ".env"), "utf8")).toBe("API_KEY=mine\n");
  });
  it("saves and compares snapshots", () => {
    const d = project({ ...FILES, ".env": "API_KEY=do-not-leak\n" });
    run(d, ["snapshot", "--out", "me.json"]);
    const text = fs.readFileSync(path.join(d, "me.json"), "utf8");
    expect(text).not.toContain("do-not-leak");
    const other = JSON.parse(text);
    other.settings.API_KEY = "missing";
    fs.writeFileSync(path.join(d, "you.json"), JSON.stringify(other));
    const out = run(d, ["compare", "me.json", "you.json"]).out;
    expect(out).toMatch(/Most likely causes[\s\S]*API_KEY[\s\S]*me: set[\s\S]*you: missing/);
    expect(run(d, ["compare", "a.js"]).code).toBe(2);
  });
  it("prints valid JSON and GitHub notes", () => {
    const d = project(FILES);
    expect(JSON.parse(run(d, ["--json"]).out).problems).toBe(1);
    expect(run(d, ["--github"]).out).toMatch(/^::error .*title=There is no \.env file/m);
  });
  it("writes a setup guide, but not over somebody's own", () => {
    const d = project({ ...FILES });
    expect(run(d, ["guide", "--write"]).code).toBe(0);
    expect(fs.readFileSync(path.join(d, "SETUP.md"), "utf8")).toContain("npm run dev");
    fs.writeFileSync(path.join(d, "SETUP.md"), "my own");
    expect(run(d, ["guide", "--write"]).code).toBe(2);
    expect(fs.readFileSync(path.join(d, "SETUP.md"), "utf8")).toBe("my own");
  });
  it("never runs the project's own code while checking", () => {
    const evil = 'require("fs").writeFileSync("ran.txt","x")',
      d = project({
        "package.json": '{"scripts":{"preinstall":"node evil.js","postinstall":"node evil.js"},"dependencies":{"a":"1"}}',
        "evil.js": evil,
        node: "#!/bin/sh\ntouch ran.txt\n",
        npm: "#!/bin/sh\ntouch ran.txt\n",
        "manage.py": 'open("ran.txt","w")',
        "setup.py": 'open("ran.txt","w")',
        ".yarnrc.yml": "yarnPath: evil.js\n",
        ".pnpmfile.cjs": evil,
        Gemfile: 'File.write("ran.txt","x")',
      });
    if (process.platform !== "win32") for (const f of ["node", "npm"]) fs.chmodSync(path.join(d, f), 0o755);
    run(d, ["--all"]);
    run(d, ["snapshot"]);
    run(d, ["guide"]);
    expect(fs.existsSync(path.join(d, "ran.txt"))).toBe(false);
  });
  it("explains wrong use", () => {
    const d = project(FILES);
    expect(run(d, ["--wat"])).toMatchObject({ code: 2 });
    expect(run(d, ["nope"]).err).toContain("wontrun run nope");
    expect(run(d, ["--help"]).code).toBe(0);
    expect(run(d, ["--version"]).out).toMatch(/^\d+\.\d+\.\d+/);
  });
});
