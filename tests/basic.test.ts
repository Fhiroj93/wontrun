import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { programs } from "../src/checks";
import { requirement } from "../src/deps";
import { inspect } from "../src/engine";
import { envState, parseEnv, placeholder, writeExample } from "../src/env";
import { project } from "./project";
import { Project } from "../src/project";
import { differences, take } from "../src/snapshot";
import { gem, pep440, pin, satisfies } from "../src/version";
const ids = async (files: Record<string, string>, only?: string[]) =>
  (await inspect(project(files), { only })).findings.filter((f) => f.level !== "ok").map((f) => `${f.level} ${f.id}`);

describe("versions", () => {
  it.each([
    ["3.11.4", pep440(">=3.10,<4"), true],
    ["3.9.1", pep440(">=3.10"), false],
    ["3.12.1", pep440("~=3.11"), true],
    ["3.12.1", pep440("==3.11.*"), false],
    ["2.31.0", pep440("==2.31.0"), true],
    ["1.4.9", pep440("~=1.4.2"), true],
    ["1.5.0", pep440("~=1.4.2"), false],
    ["20.11.1", pin("v20"), true],
    ["21.0.0", pin("20"), false],
    ["20.12.0", pin("20.11"), false],
    ["3.2.5", gem("~> 3.2.1"), true],
    ["3.3.0", gem("~> 3.2.1"), false],
    ["3.9.0", gem("~> 3.2"), true],
    ["8.3.1", "^8.2", true],
  ])("%s in %s is %s", (v, r, ok) => expect(satisfies(v, r)).toBe(ok));
  it("reads requirement lines", () => {
    expect(requirement("requests[socks] >= 2.31  # http")).toEqual({ name: "requests", range: ">=2.31.0" });
    expect(requirement("-e .")).toBeNull();
    expect(requirement('pywin32; sys_platform == "win32"') === null).toBe(process.platform !== "win32");
  });
});
describe("settings", () => {
  it("parses .env files the way programs do", () => {
    const e = parseEnv("A=1\nexport B=\"two # not a comment\"\nC=x # comment\nD='a\nb'\nE =bad\nA=2\nnonsense\n");
    expect(Object.fromEntries([...e.vars].map(([k, v]) => [k, v.value]))).toEqual({
      A: "2",
      B: "two # not a comment",
      C: "x",
      D: "a\nb",
      E: "bad",
    });
    expect(e.issues.map((i) => i.line)).toEqual([6, 7, 8]);
  });
  it("knows example values", () => {
    for (const v of ["changeme", "your-api-key", "<token>", "xxxx", "sk-..."]) expect(placeholder(v), v).toBe(true);
    for (const v of ["", "postgres://localhost/app", "sk-9f3kd82ls", "development", "3000"]) expect(placeholder(v), v).toBe(false);
  });
  it("finds what the code needs, in many languages", () => {
    const p = new Project(
        project({
          "package.json": "{}",
          "src/a.ts":
            'const url = process.env.MUST_A;\nif (!process.env.STOP_B) throw new Error("x");\nconst c = process.env.SOFT_C ?? "d";\n// process.env.COMMENT\nconst { DES_D, DES_E = "1" } = process.env;\nfunction f() { return import.meta.env.VITE_F; }',
          "src/env.ts":
            'import { z } from "zod";\nexport const s = z.object({\n  ZOD_G: z.string().url(),\n  ZOD_H: z.string().optional(),\n});',
          "app/s.py":
            'import os\nKEY_I = os.environ["KEY_I"]\nx = os.getenv("SOFT_J", "1")\nclass S(BaseSettings):\n    db_k: str\n    db_l: str = "x"\n',
          "schema.prisma": 'url = env("PRISMA_M")',
          "c.rb": 'ENV.fetch("RUBY_N")\nENV.fetch("RUBY_O", "x")',
          "main.go": 'k := os.Getenv("GO_P")\nif k == "" {\n log.Fatal("x")\n}',
          "a.test.ts": "process.env.ONLY_TEST",
          "compose.yml": "services: {a: {image: 'x:${TAG_Q:-1}', environment: ['P=${PASS_R:?needed}']}}",
        }),
      ),
      u = envState(p).uses,
      get = (n: string) => {
        const x = u.filter((y) => y.name === n && !y.test);
        return x.length ? (x.some((y) => y.hard) ? "stops" : x.some((y) => y.required) ? "needs" : "optional") : "none";
      };
    expect(
      Object.fromEntries(
        [
          "MUST_A",
          "STOP_B",
          "SOFT_C",
          "COMMENT",
          "DES_D",
          "DES_E",
          "VITE_F",
          "ZOD_G",
          "ZOD_H",
          "KEY_I",
          "SOFT_J",
          "DB_K",
          "DB_L",
          "PRISMA_M",
          "RUBY_N",
          "RUBY_O",
          "GO_P",
          "ONLY_TEST",
          "TAG_Q",
          "PASS_R",
        ].map((n) => [n, get(n)]),
      ),
    ).toEqual({
      MUST_A: "needs",
      STOP_B: "stops",
      SOFT_C: "optional",
      COMMENT: "none",
      DES_D: "needs",
      DES_E: "optional",
      VITE_F: "needs",
      ZOD_G: "stops",
      ZOD_H: "optional",
      KEY_I: "stops",
      SOFT_J: "optional",
      DB_K: "stops",
      DB_L: "optional",
      PRISMA_M: "stops",
      RUBY_N: "stops",
      RUBY_O: "optional",
      GO_P: "stops",
      ONLY_TEST: "none",
      TAG_Q: "optional",
      PASS_R: "stops",
    });
  });
  it("never copies values into the example file", () => {
    const d = project({ "package.json": "{}", ".env": "TOKEN_X=very-private", "a.js": "use(process.env.TOKEN_X, process.env.OTHER_Y)" }),
      p = new Project(d);
    writeExample(p, envState(p));
    const t = fs.readFileSync(path.join(d, ".env.example"), "utf8");
    expect(t).toContain("TOKEN_X=\n");
    expect(t).toContain("OTHER_Y=");
    expect(t).not.toContain("very-private");
  });
});
describe("projects", () => {
  it("says nothing about a healthy one", async () => {
    expect(await ids({ "package.json": '{"engines":{"node":">=18"}}', "index.js": "console.log(1)" })).toEqual([]);
  });
  it("finds missing and old packages", async () => {
    const pkg = '{"engines":{"node":">=18"},"dependencies":{"left":"^2.0.0"}}',
      lock = (v: string) =>
        `{"lockfileVersion":3,"packages":{"":{"dependencies":{"left":"^2.0.0"}},"node_modules/left":{"version":"${v}"}}}`;
    expect(await ids({ "package.json": pkg, "package-lock.json": lock("2.1.0") }, ["deps"])).toEqual(["problem node.missing"]);
    expect(
      await ids(
        {
          "package.json": pkg,
          "package-lock.json": lock("2.1.0"),
          "node_modules/.package-lock.json": lock("2.0.0"),
          "node_modules/left/package.json": '{"version":"2.0.0"}',
        },
        ["deps"],
      ),
    ).toEqual(["problem node.stale"]);
    expect(
      await ids(
        {
          "package.json": pkg,
          "package-lock.json": lock("2.1.0"),
          "node_modules/.package-lock.json": lock("2.1.0"),
          "node_modules/left/package.json": '{"version":"2.1.0"}',
        },
        ["deps"],
      ),
    ).toEqual([]);
    expect(await ids({ "package.json": pkg.replace("^2", "^3"), "package-lock.json": lock("2.1.0") }, ["deps"])).toContain(
      "problem node.lockdrift",
    );
    expect(await ids({ "package.json": pkg, "package-lock.json": "<<<<<<< a\n{}" }, ["deps"])).toContain("problem node.lockjson");
  });
  it("notices packages from another system", async () => {
    const other = process.platform === "win32" ? "linux" : "win32",
      l = `{"packages":{"":{"devDependencies":{"esbuild":"1.0.0"}},"node_modules/esbuild":{"version":"1.0.0","dev":true}}}`;
    expect(
      await ids(
        {
          "package.json": '{"devDependencies":{"esbuild":"1.0.0"}}',
          "package-lock.json": l,
          "node_modules/.package-lock.json": l,
          "node_modules/esbuild/package.json": '{"version":"1.0.0"}',
          [`node_modules/@esbuild/${other}-x64/package.json`]: `{"os":["${other}"],"cpu":["x64"]}`,
        },
        ["deps"],
      ),
    ).toEqual(["problem node.platform"]);
  });
  it("installs workspaces from the top", async () => {
    expect(
      await ids(
        {
          "package.json": '{"workspaces":["packages/*"],"devDependencies":{"a":"1"}}',
          "package-lock.json": '{"packages":{"":{"devDependencies":{"a":"1"}}}}',
          "packages/x/package.json": '{"dependencies":{"b":"1"}}',
        },
        ["deps"],
      ),
    ).toEqual(["problem node.missing"]);
  });
  it("reads Docker and database settings together", async () => {
    const c = 'services:\n  db:\n    image: postgres:17\n    ports: ["55432:5432"]\n',
      a = { "package.json": "{}", "compose.yml": c };
    const r = await inspect(project({ ...a, ".env": "DATABASE_URL=postgres://u:p@db:5432/x\n" }), { only: ["services"] }),
      f = r.findings.find((x) => x.id === "service.dockername:DATABASE_URL")!;
    expect(f.fix!.text).toBe("In .env, change db:5432 to localhost:55432");
    expect(JSON.stringify(r.findings)).not.toContain("u:p");
    expect(await ids({ ...a, ".env": "DATABASE_URL=postgres://u:p@localhost:59999/x\n" }, ["services"])).toContain(
      "problem service.port:DATABASE_URL",
    );
  });
  it("tells .env problems apart", async () => {
    const code = { "package.json": "{}", "a.js": 'if (!process.env.API_KEY) throw new Error("no key")' };
    expect(await ids({ ...code, ".env.example": "API_KEY=\n" }, ["env"])).toEqual(["problem env.file"]);
    expect(await ids({ ...code, ".env": "OTHER=1\n" }, ["env"])).toEqual(expect.arrayContaining(["problem env.missing"]));
    expect(await ids({ ...code, ".env.example": "API_KEY=\n", ".env": "API_KEY=changeme\n" }, ["env"])).toEqual(["problem env.blank"]);
    expect(await ids({ ...code, ".env.example": "API_KEY=\n", ".env": "API_KEY=k9d8s7\n" }, ["env"])).toEqual([]);
  });
  it("respects .wontrun.json", async () => {
    expect(
      await ids(
        { "package.json": "{}", ".wontrun.json": '{"ignore":["version.node"],"files":["cert.pem"],"tools":{"surely-not-here":"1"}}' },
        ["version", "tools"],
      ),
    ).toEqual(["problem file.cert.pem", "problem tool.surely-not-here"]);
  });
  it("survives broken files", async () => {
    const l = await ids({
      "package.json": "{oops",
      "pyproject.toml": "= broken",
      "docker-compose.yml": ":\n  - [",
      "go.mod": "",
      "composer.json": "[]",
      ".nvmrc": "",
      "Cargo.toml": "x",
    });
    expect(l.filter((x) => x.includes("internal"))).toEqual([]);
    expect(l).toContain("problem node.json");
  });
  it("splits shell lines", () => {
    expect(programs('NODE_ENV=x tsc && (rm -rf dist; cp a b) | jq "a && b" || sudo make')).toEqual(["tsc", "rm", "cp", "jq", "make"]);
  });
});
describe("comparing computers", () => {
  it("puts the likely cause first and leaks nothing", async () => {
    const d = project({
        "package.json": '{"name":"shop","dependencies":{"left":"1"}}',
        "a.js": "use(process.env.PAY_KEY)",
        ".env": "PAY_KEY=top-secret-value\n",
      }),
      a = await take(d);
    expect(JSON.stringify(a)).not.toContain("top-secret-value");
    expect(JSON.stringify(a)).not.toContain(d);
    expect(a.settings.PAY_KEY).toBe("set");
    const b = structuredClone(a);
    b.settings.PAY_KEY = "missing";
    b.versions["Node.js"] = "14.0.0";
    b.machine["time zone"] = "Mars";
    b.packages.left = "9.0.0";
    const x = differences(a, b);
    expect(x.map((y) => y.what)).toEqual(["PAY_KEY", "Node.js", "left", "time zone"]);
    expect(differences(a, a)).toEqual([]);
  });
});
