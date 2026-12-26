import path from "node:path";
import { installCommand, manager, pyInstalled, pyNeeds, requirement, venvOf } from "./deps";
import type { Result } from "./engine";
import { howTo, switchTo } from "./install";
import { dirOf } from "./project";
import { installed } from "./runtimes";
import { composeServices, docker, startDocker, startLocal, stop, targets } from "./services";
import { exists, holderOf, LINUX, MAC, read, tidyPath, which, WIN } from "./sys";
import type { Fix } from "./types";

/** what: the cause in one sentence. why: how it is known. sure: 0 to 1, orders several answers. */
export interface Answer {
  id: string;
  what: string;
  why?: string;
  fix?: Fix | null;
  sure: number;
  at?: string;
}
export interface Ctx {
  r: Result;
  dir: string;
  cmd: string[];
  text: string;
}
type Rule = [id: string, re: RegExp, make: (m: RegExpMatchArray, c: Ctx) => (Omit<Answer, "id" | "sure"> & { sure?: number }) | null];
const f = (text: string, command?: string[], cwd?: string, safe = false): Fix => ({ text, ...(command ? { command, cwd, safe } : {}) });
const pmFix = (c: Ctx): Fix => {
  const m = manager(c.r.project, c.dir),
    cmd = installCommand(m.pm, !!m.lock);
  return f(cmd.join(" "), cmd, c.r.project.abs(m.root || c.dir || "."), true);
};
const allDeps = (c: Ctx): Record<string, string> =>
  Object.assign(
    {},
    ...c.r.project.named("package.json").map((x) => {
      const j = c.r.project.json<any>(x);
      return { ...j?.dependencies, ...j?.devDependencies, ...j?.optionalDependencies };
    }),
  );
const pkgOf = (s: string) => (s.startsWith("@") ? s.split("/").slice(0, 2).join("/") : s.split("/")[0]);
const from = (c: Ctx, ...ids: string[]) => c.r.findings.find((x) => x.level !== "ok" && ids.some((i) => x.id.startsWith(i)));
const PY: Record<string, string> = {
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
  flask_cors: "Flask-Cors",
};
const ABI: Record<string, string> = {
  83: "14",
  93: "16",
  108: "18",
  111: "19",
  115: "20",
  120: "21",
  127: "22",
  131: "23",
  137: "24",
  141: "25",
};
const service = (c: Ctx, port: number, host = "localhost"): ReturnType<Rule[2]> => {
  const { project: p, env } = c.r,
    svc = composeServices(p, env),
    known = from(c, `service.port:`, "service.compose", `service.down:${port}`, "docker.stopped", "docker.missing"),
    s = svc.find((x) => x.ports.some((q) => q.host === port || q.inside === port)),
    t = targets(env).find((x) => x.port === port),
    kind =
      t?.kind ??
      (
        {
          5432: "PostgreSQL",
          3306: "MySQL",
          6379: "Redis",
          27017: "MongoDB",
          5672: "RabbitMQ",
          9092: "Kafka",
          9200: "Elasticsearch",
        } as Record<number, string>
      )[port];
  if (known && (t || s))
    return {
      what: known.title,
      why: [`Something in the program tried to connect to ${host}:${port} and nobody answered.`, known.detail].filter(Boolean).join(" "),
      fix: known.fix,
      at: known.where,
      sure: 0.97,
    };
  if (s) {
    const d = docker(),
      cmd = [...(d.compose ?? ["docker", "compose"]), "up", "-d", s.name];
    return {
      what: `${s.name} from ${s.file} isn't running`,
      why: `The program tried to connect to ${host}:${port}.`,
      fix: d.installed && !d.running ? f(startDocker()) : f(cmd.join(" "), cmd, p.abs(dirOf(s.file) || "."), true),
      at: s.file,
      sure: 0.95,
    };
  }
  return {
    what: kind ? `${kind} isn't running on port ${port}` : `Nothing is listening on port ${port}`,
    why: `The program tried to connect to ${host}:${port}.${t ? ` The address comes from ${t.env} in ${t.file}.` : ""}`,
    fix: f(kind ? startLocal(kind) : `Start the program that should answer on port ${port} first.`),
    sure: 0.85,
  };
};
const busy = (c: Ctx, port: number): ReturnType<Rule[2]> => {
  const h = holderOf(port),
    d = docker(),
    box = d.ports.get(port),
    own = h?.command && h.command.includes(c.r.project.root);
  return {
    what: `Port ${port} is already in use${box ? ` by the Docker container ${box.name}` : h ? ` by ${h.name}` : ""}`,
    why: box
      ? undefined
      : h
        ? `Process ${h.pid}${h.command ? `: ${h.command}` : ""}.${own ? " It belongs to this project, so an earlier start is probably still running." : ""}`
        : "Often it's an earlier start of the same project that is still running.",
    fix: f(box ? `docker stop ${box.name}` : h ? stop(h.pid) : WIN ? `netstat -ano | findstr :${port}` : `lsof -i :${port}`),
    sure: 0.96,
  };
};
const setting = (c: Ctx, name: string, sure = 0.93): ReturnType<Rule[2]> => {
  if (!/_|KEY|URL|SECRET|TOKEN|HOST|PORT/.test(name) || /^(ERR_|E[A-Z]+$|NODE_|SIG|HTTP|TS\d)/.test(name)) return null;
  const u = c.r.env.uses.find((x) => x.name === name && !x.test),
    v = c.r.env.value(name, u?.dir ?? c.dir),
    ex = c.r.env.example(u?.dir ?? c.dir),
    files = c.r.env.files(u?.dir ?? c.dir);
  if (v)
    return {
      what: `${name} is set, but the program doesn't see it`,
      why: `It is in ${files.find((x) => x.vars.has(name))?.file ?? "your terminal"}. Plain Node.js and Python don't read .env files by themselves, and the file must be in the folder the command starts from.`,
      fix: f("Load the file when starting (node --env-file=.env …), or start from the folder where .env is."),
      at: u ? `${u.file}:${u.line}` : undefined,
      sure: 0.75,
    };
  return {
    what: `${name} isn't set`,
    why: `${u ? `The code reads it in ${u.file}:${u.line}.` : ""}${ex?.vars.has(name) ? ` ${ex.file} lists it.` : ""}`.trim() || undefined,
    fix: files.length
      ? f(
          files.some((x) => x.vars.has(name))
            ? `Fill in ${name} in ${files.find((x) => x.vars.has(name))!.file}`
            : `Add ${name}=… to ${files.at(-1)!.file}`,
        )
      : ex
        ? (from(c, "env.file")?.fix ?? f(`Copy ${ex.file} to .env and fill in your values`))
        : f(`Create a .env file with ${name}=…`),
    at: u ? `${u.file}:${u.line}` : undefined,
    sure,
  };
};
const versionOf = (c: Ctx, tool: string) => c.r.findings.find((x) => x.id === `version.${tool}` && x.level !== "ok");
const needsVersion = (c: Ctx, tool: string, name: string, want: string, why: string): ReturnType<Rule[2]> => ({
  what: `This needs ${name} ${want}${installed(tool) ? `, and you have ${installed(tool)!.version}` : ""}`,
  why,
  fix: versionOf(c, tool)?.fix ?? (/\d/.test(want) ? f(switchTo(tool, want.replace(/[^\d.]/g, ""))) : howTo(tool) ? f(howTo(tool)!) : null),
});

/** The last place in the project's own code that the output names. */
function place(c: Ctx): string | null {
  let hit: string | null = null;
  for (const m of c.text.matchAll(/(?:File "|--> |\(|^|\s|file:\/\/)((?:[A-Za-z]:)?[^\s"'():]+\.\w{1,5})(?:", line |:|\()(\d+)/gm)) {
    const abs = path.resolve(c.r.project.root, c.dir, m[1]),
      rel = path.relative(c.r.project.root, abs).replace(/\\/g, "/");
    if (
      !rel.startsWith("..") &&
      !path.isAbsolute(rel) &&
      !/node_modules|site-packages|\.venv|(^|\/)vendor\//.test(rel) &&
      c.r.project.files.includes(rel)
    ) {
      const at = `${rel}:${m[2]}`;
      if (/File "/.test(m[0])) hit = at;
      else return hit ?? at;
    }
  }
  return hit;
}

export const RULES: Rule[] = [
  // Mistakes in the code itself. Every other rule is more certain than this one.
  [
    "code",
    /(?:^|\n)\s*(?:Uncaught )?(TypeError|ReferenceError|SyntaxError|RangeError|IndentationError|TabError|NameError|AttributeError|ValueError|IndexError|NoMethodError|NameError|AssertionError|KeyError|ZeroDivisionError)\b[^\n]*|error(?:\[E\d+\])?: (?!could not|failed)[^\n]+\n\s*-->[^\n]+|error TS\d+: [^\n]+|(?:^|\n)\S+\.go:\d+:\d+: [^\n]+|PHP (?:Parse|Fatal) error: [^\n]+/,
    (m, c) => {
      const at = place(c);
      return at
        ? {
            what: `This looks like a mistake in the code, not in your setup: ${at}`,
            why: m[0].trim().split("\n")[0].slice(0, 220),
            sure: 0.5,
          }
        : null;
    },
  ],
  // Ports and connections
  [
    "port",
    /(?:EADDRINUSE|[Aa]ddress already in use|[Pp]ort \d+ is (?:already )?(?:in use|allocated|being used)|bind: Only one usage|WinError 10048|port is already allocated)/,
    (_m, c) => {
      const all = [
        ...c.text.matchAll(/(?:EADDRINUSE[^\n]*?:|0\.0\.0\.0:|127\.0\.0\.1:|\[::\]:|localhost:|[Pp]ort:?\s+|:::)(\d{2,5})\b/g),
      ].map((x) => +x[1]);
      const port =
        all[0] ?? (/(manage\.py|django|uvicorn|gunicorn)/.test(c.text + c.cmd.join(" ")) ? 8000 : /flask/i.test(c.text) ? 5000 : 0);
      return port
        ? busy(c, port)
        : { what: "Another program already uses the port", fix: f("Stop the other program, or start this one on another port.") };
    },
  ],
  [
    "dockerhost",
    /(?:getaddrinfo (?:ENOTFOUND|EAI_AGAIN)|could not translate host name|Unknown (?:MySQL server )?host|Name or service not known|no such host|nodename nor servname provided|php_network_getaddresses)[^\n]*?["' :]([a-z][\w.-]*)/i,
    (m, c) => {
      const all = new Set(composeServices(c.r.project, c.r.env).map((x) => x.name)),
        name = [...c.text.matchAll(/["' :/@]([a-z][\w-]{1,40})(?=["' :,\n)]|$)/gi)].map((x) => x[1]).find((x) => all.has(x)) ?? m[1];
      const g = c.r.findings.find((x) => x.id.startsWith("service.dockername") && x.data?.host === name);
      if (g) return { what: g.title, why: g.detail, fix: g.fix, at: g.where, sure: 0.98 };
      if (all.has(name))
        return {
          what: `"${name}" is a Docker service name, which only exists inside Docker`,
          why: "The program runs on your computer, where that name means nothing.",
          fix: f(`Use localhost instead of ${name} in your settings, or start the app with docker compose.`),
          sure: 0.95,
        };
      if (/^[a-z][a-z0-9_-]*$/i.test(name) && name !== "localhost")
        return {
          what: `"${name}" isn't a real address. It looks like the name of a Docker service`,
          why: "Such names only work between Docker containers. A program that runs directly on your computer can't use them.",
          fix: f(`In your settings, use localhost instead of ${name}, with the port that Docker publishes.`),
          sure: 0.75,
        };
      return {
        what: `The address "${name}" can't be found`,
        why: "Either the name is wrong, or this computer has no internet or VPN connection.",
        fix: f("Check the address in your settings and your connection."),
        sure: 0.7,
      };
    },
  ],
  [
    "refused",
    /ECONNREFUSED|[Cc]onnection refused|actively refused|Can't reach database server|MongooseServerSelectionError|MongoServerSelectionError|could not connect to server|Can't connect to (?:local )?MySQL server/,
    (_m, c) => {
      const x =
        /(?:ECONNREFUSED\s+|server at [`"']?|connect(?:ion)? to (?:server at )?[`"']?|dial tcp |host[= ]"?|Error \d+ connecting to )([\w.:[\]-]+?)[`"']?(?:[,:]?\s*(?:\([^)]*\),?\s*)?(?:port\s*[= ]?\s*|:))[`"']?(\d{2,5})/.exec(
          c.text,
        ) ?? /(127\.0\.0\.1|localhost|\[?::1\]?)[`"']?:[`"']?(\d{2,5})/.exec(c.text);
      if (x) return service(c, +x[2], x[1]);
      const t = targets(c.r.env)[0];
      if (/[Mm]ongo/.test(c.text)) return service(c, 27017);
      if (/MySQL|SQLSTATE\[HY000\] \[2002\]/.test(c.text)) return service(c, 3306);
      return t
        ? service(c, t.port, t.host)
        : { what: "A service that the program needs isn't running", fix: f("Start the database or server it connects to."), sure: 0.6 };
    },
  ],
  // Database logins and contents
  [
    "dbauth",
    /password authentication failed for user "?([\w-]+)|Access denied for user '([\w-]+)'|P1000[\s\S]{0,200}?`?(\w+)?|WRONGPASS|NOAUTH|Authentication failed\.[\s\S]{0,60}Mongo/,
    (m, c) => {
      const t = targets(c.r.env)[0],
        shadow = from(c, "service.shadow");
      return shadow
        ? {
            what: shadow.title,
            why: "That is why the password is refused: you are talking to a different database than the project's.",
            fix: shadow.fix,
            at: shadow.where,
            sure: 0.95,
          }
        : {
            what: `The database refuses the password${m[1] || m[2] ? ` of user "${m[1] || m[2]}"` : ""}`,
            why: `${t ? `The address comes from ${t.env} in ${t.file}:${t.line}.` : ""} If you changed the password in a Docker file later, note that the old one stays in the existing volume.`.trim(),
            fix: f(
              "Correct the user and password in your settings. To recreate a Docker database from scratch (deletes its data): docker compose down -v",
            ),
            at: t && `${t.file}:${t.line}`,
          };
    },
  ],
  [
    "dbmissing",
    /database "([\w-]+)" does not exist|Unknown database '([\w-]+)'|P1003[\s\S]{0,120}?`([\w-]+)`/,
    (m) => {
      const n = m[1] || m[2] || m[3],
        my = !!m[2];
      return {
        what: `The database "${n}" doesn't exist yet`,
        why: "The server is running and the login works, but nobody has created this database.",
        fix: f(
          my
            ? `mysql -u root -p -e "CREATE DATABASE ${n}"`
            : which("createdb")
              ? `createdb ${n}`
              : `docker compose exec <database service> createdb -U postgres ${n}`,
        ),
      };
    },
  ],
  [
    "dbrole",
    /role "([\w-]+)" does not exist/,
    (m) => ({
      what: `PostgreSQL has no user called "${m[1]}"`,
      why: "Without a user in the address, your computer's user name is used.",
      fix: f(`createuser -s ${m[1]}, or put the right user in your database address`),
    }),
  ],
  [
    "migrate",
    /relation "([\w."]+)" does not exist|no such table: ([\w.]+)|Table '([\w.]+)' doesn't exist|P2021|PendingMigrationError|unapplied migration|Base table or view not found/,
    (m, c) => {
      const d = allDeps(c),
        p = c.r.project,
        t = m[1] || m[2] || m[3],
        cmd = p.named("schema.prisma").length
          ? "npx prisma migrate dev"
          : p.named("manage.py").length
            ? "python manage.py migrate"
            : d["drizzle-kit"]
              ? "npx drizzle-kit migrate"
              : d.typeorm
                ? "npx typeorm migration:run"
                : d.knex
                  ? "npx knex migrate:latest"
                  : d.sequelize
                    ? "npx sequelize-cli db:migrate"
                    : p.has("bin/rails")
                      ? "bin/rails db:migrate"
                      : p.has("artisan")
                        ? "php artisan migrate"
                        : p.named("alembic.ini").length
                          ? "alembic upgrade head"
                          : "";
      return {
        what: `The database is there, but its tables haven't been created${t ? ` (${t.replace(/"/g, "")} is missing)` : ""}`,
        fix: f(cmd || "Run the project's database migrations."),
      };
    },
  ],
  [
    "dbssl",
    /server does not support SSL|SSL connection has been closed|no pg_hba\.conf entry for host[^\n]*(?:no encryption|SSL off)/,
    (m) =>
      /not support/.test(m[0])
        ? {
            what: "The program wants an encrypted connection, but the local database has none",
            fix: f("Add ?sslmode=disable to the database address, or turn SSL off in development."),
          }
        : { what: "The database only accepts encrypted connections", fix: f("Add ?sslmode=require to the database address.") },
  ],
  // Prisma
  [
    "prismagen",
    /@prisma\/client did not initialize yet|Cannot find module '\.prisma\/client|PrismaClientInitializationError[\s\S]{0,300}generate/,
    (_m, c) => ({
      what: "The Prisma client hasn't been generated",
      fix: f("npx prisma generate", ["npx", "prisma", "generate"], c.r.project.abs(c.dir || "."), true),
    }),
  ],
  [
    "prismaengine",
    /Query [Ee]ngine library for current platform "([\w.-]+)"|Prisma Client could not locate the Query Engine for runtime "([\w.-]+)"/,
    (m) => ({
      what: `Prisma was generated for another system, not for ${m[1] || m[2]}`,
      why: "This happens when node_modules is copied between computers or into Docker.",
      fix: f(`Add binaryTargets = ["native", "${m[1] || m[2]}"] to the generator in schema.prisma, then: npx prisma generate`),
    }),
  ],
  ["prismaenv", /Environment variable not found: ([A-Z_]\w*)/, (m, c) => setting(c, m[1], 0.97)],
  // Native packages for another system
  [
    "native",
    /Cannot find (?:module|native binding)[^\n]*?['"]?(@rollup\/rollup-[\w-]+|@esbuild\/[\w-]+|@next\/swc-[\w-]+|@swc\/core-[\w-]+|@tailwindcss\/oxide-[\w-]+|@rolldown\/binding-[\w-]+|@biomejs\/cli-[\w-]+|lightningcss[\w./-]*node)|You installed esbuild for another platform|"([@\w/-]+)" could not be found, and is needed by esbuild|invalid ELF header|not a valid Win32 application|mach-o[^\n]*(?:incompatible architecture|wrong architecture)|ERR_DLOPEN_FAILED(?![\s\S]*NODE_MODULE_VERSION)/,
    (m, c) => {
      const g = from(c, "node.platform", "node.lockplatform", "node.optional"),
        pm = manager(c.r.project, c.dir),
        cmd = installCommand(pm.pm, !!pm.lock);
      return g
        ? { what: g.title, why: g.detail, fix: g.fix, sure: 0.98 }
        : {
            what: `The installed packages don't fit this system${m[1] ? `: ${m[1]} is missing` : ""}`,
            why: "Either node_modules was copied from another computer, or npm skipped an optional package (a known bug).",
            fix: f(
              `Delete node_modules${pm.pm === "npm" ? " and package-lock.json, then run: npm install" : `, then run: ${cmd.join(" ")}`}`,
            ),
            sure: 0.93,
          };
    },
  ],
  [
    "abi",
    /NODE_MODULE_VERSION (\d+)[\s\S]{0,200}?NODE_MODULE_VERSION (\d+)/,
    (m, c) => ({
      what: `A native package was built for Node.js ${ABI[m[1]] ?? "?"}, but you now use Node.js ${ABI[m[2]] ?? "?"}`,
      why: "You changed the Node.js version after installing.",
      fix: f("npm rebuild", ["npm", "rebuild"], c.r.project.abs(c.dir || "."), true),
    }),
  ],
  // Node.js modules
  [
    "module",
    /Cannot find (?:module|package) ['"]([^'"\n]+)['"]|Module not found:(?: Error:)? Can't resolve ['"]([^'"\n]+)['"]|Failed to resolve import ["']([^"'\n]+)["']|Could not resolve ["']([^"'\n]+)["']/,
    (m, c) => {
      const n = m[1] || m[2] || m[3] || m[4],
        p = c.r.project;
      if (/^(node:|\.prisma)/.test(n))
        return n.startsWith("node:") ? needsVersion(c, "node", "a newer", "version of Node.js", `${n} doesn't exist in yours.`) : null;
      if (/^[./~@]\/|^\.|^[/\\]|^[A-Za-z]:\\/.test(n)) {
        const want = n
            .replace(/^(\.\.?\/|[~@]\/)+/, "")
            .toLowerCase()
            .replace(/\.\w+$/, ""),
          hit =
            !path.isAbsolute(n) &&
            p.files.find((x) => {
              const y = x
                .toLowerCase()
                .replace(/\.\w+$/, "")
                .replace(/\/index$/, "");
              return (
                y.endsWith(want) &&
                !x
                  .replace(/\.\w+$/, "")
                  .replace(/\/index$/, "")
                  .endsWith(n.replace(/^(\.\.?\/|[~@]\/)+/, "").replace(/\.\w+$/, ""))
              );
            });
        if (hit)
          return {
            what: `The file is called ${path.basename(hit)}, but the code asks for ${path.basename(n)}`,
            why: "Capital letters matter on Linux and in Docker. On Windows and most Macs they don't, so it works there.",
            fix: f(`Write the import exactly like the file name: ${hit}`),
            sure: 0.95,
          };
        if (/[/\\](dist|build|out|generated|\.next)[/\\]/.test(n)) {
          const sc = p.json<any>("package.json")?.scripts ?? {};
          return {
            what: "The project has to be built before it can start",
            why: `${path.isAbsolute(n) ? path.relative(p.root, n) : n} is a file that the build creates.`,
            fix: sc.build ? f("npm run build", ["npm", "run", "build"], p.root, true) : f("Run the project's build step first."),
            sure: 0.9,
          };
        }
        return {
          what: `The file ${path.isAbsolute(n) ? tidyPath(n) : n} doesn't exist`,
          why:
            c.cmd[0] === "node" ? "Check the path and the folder you are in." : "It may be generated by a build step, or missing from Git.",
          sure: 0.6,
        };
      }
      const name = pkgOf(n),
        d = allDeps(c);
      if (d[name]) return { what: `${name} is listed in package.json, but isn't installed`, fix: pmFix(c), sure: 0.95 };
      if (!p.named("package.json").length)
        return {
          what: `The package ${name} isn't installed`,
          why: `If the project's package.json lists it, run npm install in the project's folder. If not, add it with the command below.`,
          fix: f(`npm install ${name}`),
          sure: 0.88,
        };
      const pm = manager(p, c.dir).pm,
        add = [pm, pm === "npm" ? "install" : "add", name];
      return {
        what: `${name} is used in the code, but it's missing from package.json`,
        why: "It may be installed on the author's computer by accident, for example as a part of another package.",
        fix: f(add.join(" "), add, p.abs(c.dir || ".")),
        sure: 0.88,
      };
    },
  ],
  [
    "esm",
    /require\(\) of ES Module ([^\s]+)[\s\S]*?not supported|ERR_REQUIRE_ESM/,
    (m, c) => {
      const n = /node_modules[/\\]((?:@[^/\\]+[/\\])?[^/\\]+)/.exec(m[1] ?? c.text)?.[1];
      return {
        what: `${n ?? "A package"} only supports import, but it is loaded with require()`,
        why: "Its newer versions dropped the old format. Node.js 22.12 and later can load both.",
        fix: f(`Use Node.js 22.12 or newer${n ? `, or install the last version of ${n} that supports require()` : ""}.`),
      };
    },
  ],
  [
    "import",
    /Cannot use import statement outside a module|Unexpected token 'export'/,
    () => ({
      what: "The file uses import, but Node.js treats it as the older module type",
      fix: f('Add "type": "module" to package.json, or rename the file to .mjs. For TypeScript, start it with: npx tsx file.ts'),
    }),
  ],
  [
    "esmrequire",
    /ReferenceError: (require|module|exports|__dirname|__filename) is not defined(?: in ES module scope)?/,
    (m, c) => ({
      what: `The file uses ${m[1]}, which newer JavaScript modules don't have`,
      why: 'It counts as a new module because of its .mjs name, or because package.json has "type": "module".',
      fix: f(
        /dirname|filename/.test(m[1])
          ? `Use import.meta.${m[1] === "__dirname" ? "dirname" : "filename"} instead (Node.js 20.11 or newer).`
          : "Rename the file to .cjs, or replace require with import.",
      ),
      at: place(c) ?? undefined,
    }),
  ],
  [
    "asgi",
    /Could not import module "([\w.]+)"|Error loading ASGI app\. Attribute "(\w+)" not found in module "([\w.]+)"|Failed to find (?:Flask )?application or factory|Could not locate a Flask application|Error: Could not import '([\w.]+)'/,
    (m, c) => {
      const p = c.r.project,
        app = p.files
          .map((x) => ({
            x,
            v:
              x.endsWith(".py") && !/test/.test(x)
                ? /^(\w+)\s*(?::\s*\w+)?\s*=\s*(FastAPI|Flask|Starlette)\(/m.exec(p.text(x) ?? "")
                : null,
          }))
          .find((x) => x.v);
      if (!app)
        return {
          what: `Python can't find the module ${m[1] || m[3] || m[4] || "with your app"}`,
          why: "Start the command from the folder that contains it.",
        };
      const mod = app.x.replace(/\.py$/, "").replace(/\//g, ".");
      return {
        what: `The app isn't where the command looks. It is in ${app.x}`,
        fix: f(app.v![2] === "Flask" ? `flask --app ${mod} run` : `uvicorn ${mod}:${app.v![1]} --reload`),
      };
    },
  ],
  [
    "openssl",
    /ERR_OSSL_EVP_UNSUPPORTED|digital envelope routines::unsupported/,
    (_m, c) => ({
      what: `The project's build tool is too old for Node.js ${installed("node")?.version ?? "17 and later"}`,
      why: "Old webpack versions use a kind of encryption that newer Node.js versions have turned off.",
      fix: f(
        `${WIN ? "set" : "export"} NODE_OPTIONS=--openssl-legacy-provider  (quick), or update webpack or react-scripts to version 5 (better)`,
      ),
      sure: c ? 0.96 : 0,
    }),
  ],
  [
    "oldnode",
    /(fetch|crypto|File|FormData|structuredClone|ReadableStream|CustomEvent|WebSocket) is not defined|(crypto\.hash|\w+\.(?:toSorted|toReversed|findLast|at|hasOwn|replaceAll|groupBy|withResolvers)|styleText|getRandomValues) is not a function|SyntaxError: Unexpected token '(?:\?\?=|\|\|=|\?|\.|\?\?)'|does not provide an export named '(styleText|parseArgs|parseEnv|registerHooks)'|(?:bad option|not allowed in NODE_OPTIONS)/,
    (m, c) => {
      const v = versionOf(c, "node"),
        have = installed("node")?.version ?? "",
        need = m[1] === "WebSocket" ? "22" : m[2] === "crypto.hash" || m[3] ? "20.12" : m[1] === "crypto" || m[1] === "File" ? "20" : "18";
      if (!v && have && +have.split(".")[0] >= 22) return null;
      return {
        what: `Your Node.js ${have} is too old for this code`,
        why: `${m[1] || m[2] || m[3] || "It uses syntax that"} ${m[1] || m[2] || m[3] ? "exists only" : "is only understood"} from Node.js ${need}.`,
        fix: v?.fix ?? f(switchTo("node", "22")),
      };
    },
  ],
  [
    "heap",
    /JavaScript heap out of memory/,
    () => ({ what: "Node.js ran out of memory", fix: f(`${WIN ? "set" : "export"} NODE_OPTIONS=--max-old-space-size=4096`) }),
  ],
  [
    "watchers",
    /ENOSPC: System limit for number of file watchers/,
    () => ({
      what: "Linux has reached its limit for watching files",
      why: "The disk isn't full, although the message looks like it.",
      fix: f("echo fs.inotify.max_user_watches=524288 | sudo tee -a /etc/sysctl.conf && sudo sysctl -p"),
      sure: 0.99,
    }),
  ],
  [
    "disk",
    /ENOSPC|[Nn]o space left on device|There is not enough space on the disk/,
    () => ({ what: "The disk is full", fix: f("Free some space. Good places to start: docker system prune, npm cache clean --force") }),
  ],
  // npm and friends
  [
    "npmscript",
    /[Mm]issing script:? "?([\w:.-]+)"?|ERR_PNPM_NO_SCRIPT[^\n]*?([\w:.-]+)$|Command "([\w:.-]+)" not found/m,
    (m, c) => {
      const n = m[1] || m[2] || m[3],
        sc = Object.keys(c.r.project.json<any>(c.dir ? `${c.dir}/package.json` : "package.json")?.scripts ?? {}),
        same =
          (
            {
              start: ["dev", "serve", "develop", "preview"],
              dev: ["start", "develop", "serve", "watch"],
              test: ["test:unit", "tests"],
              serve: ["dev", "start"],
            } as Record<string, string[]>
          )[n]?.find((x) => sc.includes(x)) ?? sc.find((x) => x.includes(n) || n.includes(x)),
        other = c.r.project.named("package.json").find((x) => x !== "package.json" && c.r.project.json<any>(x)?.scripts?.[n]);
      if (!sc.length && !c.r.project.has("package.json"))
        return {
          what: `There is no script called "${n}", because this folder has no package.json`,
          fix: f(
            c.r.project.named("package.json")[0]
              ? `cd ${dirOf(c.r.project.named("package.json")[0])}`
              : "Go to the project's folder first.",
          ),
        };
      return {
        what: `There is no script called "${n}"`,
        why: other && !same ? `${other} has one.` : sc.length ? `Available: ${sc.slice(0, 10).join(", ")}.` : undefined,
        fix: same ? f(`npm run ${same}`) : other ? f(`cd ${dirOf(other)}, then: npm run ${n}`) : null,
      };
    },
  ],
  [
    "npmci",
    /npm (?:ERR!|error)[^\n]*(?:can only install packages when your package\.json and package-lock\.json|EUSAGE)/,
    (_m, c) => ({
      what: "package.json and package-lock.json don't match",
      why: from(c, "node.lockdrift")?.detail,
      fix: f("npm install", ["npm", "install"], c.r.project.abs(c.dir || "."), true),
    }),
  ],
  [
    "eresolve",
    /ERESOLVE[\s\S]{0,1500}?(?:peer |Could not resolve dependency:[\s\S]*?peer )(\S+?)@"([^"]+)" from ((?:@[\w.-]+\/)?[\w.-]+)@/,
    (m) => ({
      what: `${m[3]} wants ${m[1]} ${m[2]}, but the project uses another version`,
      why: "npm stops when two packages ask for versions that don't fit together.",
      fix: f(`Install a version of ${m[3]} that supports your ${m[1]}. To continue anyway: npm install --legacy-peer-deps`),
    }),
  ],
  [
    "registryauth",
    /(?:E401|E403|code E404[\s\S]{0,300}?'(@[\w-]+\/[\w.-]+))|401 Unauthorized[^\n]*npm|Unable to authenticate, need/,
    (m, c) => {
      const rc = c.r.project.text(".npmrc") ?? "",
        v = /\$\{(\w+)\}/.exec(rc)?.[1];
      return {
        what: m[1] ? `${m[1]} isn't public, or doesn't exist` : "The package registry didn't accept your login",
        why: v
          ? `.npmrc reads the login from ${v}${process.env[v] ? "" : ", which isn't set in this terminal"}.`
          : "The project uses private packages.",
        fix: f(v && !process.env[v] ? `Set ${v} to your access token` : "npm login, or ask the team for an access token"),
      };
    },
  ],
  [
    "etarget",
    /(?:ETARGET|No matching version found for) ([^\s.]+@[^\s]+?)\.?(?:\s|$)/,
    (m) => ({
      what: `${m[1]} doesn't exist`,
      why: "The version was never published, was removed, or your registry mirror doesn't have it yet.",
      fix: f("Correct the version in package.json."),
    }),
  ],
  [
    "integrity",
    /EINTEGRITY|integrity checksum failed/,
    () => ({
      what: "A downloaded package is damaged, or differs from the lockfile",
      fix: f("npm cache clean --force, then install again. If it stays, delete package-lock.json's entry for that package."),
    }),
  ],
  [
    "eperm",
    /(?:EPERM|EBUSY): [\s\S]{0,40}?(?:operation not permitted|resource busy)/,
    (_m, c) => ({
      what: "Another program is holding a file that has to change",
      why: from(c, "machine.sync")?.detail ?? "Usually an editor, a dev server that is still running, or a virus scanner.",
      fix: f("Stop running dev servers, close the editor and try again."),
    }),
  ],
  [
    "eacces",
    /EACCES: permission denied[^\n]*?'([^']+)'|EACCES[^\n]*(\d+\.\d+\.\d+\.\d+|::):(\d+)/,
    (m, c) =>
      m[3]
        ? {
            what: `Port ${m[3]} needs administrator rights`,
            why: "Ports below 1024 are protected.",
            fix: f("Use a port above 1024, for example 3000."),
          }
        : {
            what: `You aren't allowed to change ${tidyPath(m[1])}`,
            why: "It was probably created with sudo or by Docker.",
            fix:
              from(c, "machine.root", "machine.npmcache")?.fix ??
              f(
                /lib\/node_modules/.test(m[1])
                  ? "Don't use sudo with npm install -g. Install Node.js with a version manager such as fnm or nvm."
                  : `sudo chown -R $(id -u):$(id -g) "${tidyPath(path.dirname(m[1]))}"`,
              ),
          },
  ],
  [
    "gyppython",
    /gyp ERR! find Python(?:[\s\S]*?(?:not found|could not be))|gyp ERR! stack Error: Could not find any Python/,
    () => ({ what: "A package has to be compiled, and that needs Python", fix: f(switchTo("python", "3.12")) }),
  ],
  [
    "gypvs",
    /gyp ERR! find VS|Could not find any Visual Studio installation|Microsoft Visual C\+\+ 14\.0 or greater is required|link\.exe` not found/,
    () => ({
      what: "A package has to be compiled, and that needs Microsoft's C++ tools",
      fix: f(
        'winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"',
      ),
    }),
  ],
  [
    "compiler",
    /(?:make|cc|gcc|g\+\+|cl): (?:not found|command not found|No such file)|not found: make|linker `cc` not found|C compiler cannot create executables|exec: "gcc": executable file not found|command '(?:x86_64-linux-gnu-)?gcc' failed: No such file/,
    () => ({ what: "Something has to be compiled, and there is no C compiler", fix: f(MAC ? "xcode-select --install" : howTo("gcc")) }),
  ],
  [
    "nextlock",
    /Unable to acquire lock at ([^\s,]+)|Another next (?:dev|build) (?:server )?(?:instance )?is (?:already )?running/,
    () => ({
      what: "Next.js is already running for this project",
      fix: f("Stop the other one. If none is running, delete .next/dev/lock (or .next/lock)."),
    }),
  ],
  // Settings
  [
    "setting",
    /KeyError: '([A-Z][A-Z0-9_]{2,})'|ImproperlyConfigured: Set the ([A-Z][A-Z0-9_]+)|key not found: "([A-Z][A-Z0-9_]+)"|([A-Z][A-Z0-9_]{3,}) (?:not found\. Declare it as envvar|environment variable is (?:missing|required|not set)|must be set|is not set|is required|is missing|is undefined|is not defined in|env(?:ironment)? var)|[Mm]issing (?:required )?(?:environment|env)(?: variables?| vars?)?:?\s*[`"']?([A-Z][A-Z0-9_]{2,})|environment variable [`"']?([A-Z][A-Z0-9_]{2,})[`"']? (?:is |was |not )/,
    (m, c) => setting(c, m.slice(1).find(Boolean)!),
  ],
  [
    "settings",
    /[Ii]nvalid environment variables|ValidationError: \d+ validation errors? for \w*[Ss]ettings|Environment validation failed/,
    (_m, c) => {
      const bad = [
          ...new Set(
            [...c.text.matchAll(/^\s*[-•*✖]?\s*["'`]?([A-Za-z]\w*_\w+|[A-Z]{3,})["'`]?(?::|\n\s+Field required|\s*\[)/gm)].map((x) =>
              x[1].toUpperCase(),
            ),
          ),
        ]
          .filter((n) => c.r.env.uses.some((u) => u.name === n))
          .slice(0, 8),
        g = from(c, "env.file", "env.missing", "env.blank");
      return {
        what: bad.length ? `These settings are missing or wrong: ${bad.join(", ")}` : "Some settings are missing or wrong",
        why: g?.title,
        fix: g?.fix ?? f("Correct them in your .env file."),
        at: g?.where,
        sure: 0.94,
      };
    },
  ],
  [
    "apikey",
    /(supabaseUrl|supabaseKey) is required|The (\w+_API_KEY) environment variable is missing|(?:Incorrect|Invalid) API key provided|Neither apiKey nor config\.authenticator provided|secretOrPrivateKey must have a value|\[next-auth\]\[error\]\[NO_SECRET\]|MissingSecret/,
    (m, c) => {
      if (m[2]) return setting(c, m[2], 0.96);
      if (/Incorrect|Invalid/.test(m[0]))
        return {
          what: "The API key is there, but the service rejects it",
          why: from(c, "env.blank")?.title,
          fix: f("Create a new key on the service's website and put it in your .env file."),
        };
      const g = from(c, "env.missing", "env.file", "env.blank");
      return {
        what: `A private key or address is empty${g ? `: ${g.title}` : ""}`,
        why: g?.detail,
        fix: g?.fix ?? f("Fill in the missing value in your .env file."),
        sure: 0.9,
      };
    },
  ],
  [
    "laravelkey",
    /No application encryption key has been specified/,
    (_m, c) => ({
      what: "Laravel has no encryption key yet",
      fix: f("php artisan key:generate", ["php", "artisan", "key:generate"], c.r.project.abs(c.dir || "."), true),
    }),
  ],
  // Python
  [
    "distutils",
    /No module named '(distutils|imp|asyncore|cgi|pkg_resources)'/,
    (m) => ({
      what: `${m[1]} was removed from ${m[1] === "pkg_resources" ? "new Python environments" : `Python ${m[1] === "cgi" ? "3.13" : "3.12"}`}`,
      why: "The project, or a package it uses, was written for an older version.",
      fix: f(
        /distutils|pkg_resources/.test(m[1])
          ? "pip install setuptools  (quick), or use Python 3.11"
          : "Use Python 3.11, or update the package that needs it.",
      ),
    }),
  ],
  [
    "pymodule",
    /(?:ModuleNotFoundError|ImportError): No module named '?([\w.]+)'?/,
    (m, c) => {
      const p = c.r.project,
        top = m[1].split(".")[0],
        v = venvOf(p, c.dir),
        pkg = PY[top] ?? top,
        reqs = p.named("requirements.txt", "pyproject.toml").flatMap((x) => pyNeeds(p, x)),
        id = requirement(pkg)?.name ?? pkg.toLowerCase(),
        listed = reqs.some(
          (r) => r.name === id || r.name === top.toLowerCase().replace(/_/g, "-") || (top === "psycopg2" && r.name.startsWith("psycopg2")),
        ),
        local = p.files.some((x) => x === `${top}.py` || x.startsWith(`${top}/`) || x.endsWith(`/${top}/__init__.py`)),
        there = v && pyInstalled(v).has(id),
        broken = from(c, "python.venv", "python.packages", "python.deadvenv"),
        py = v ? path.join(path.relative(p.root, v), WIN ? "Scripts\\python" : "bin/python") : "python3";
      if (there)
        return {
          what: `${pkg} is installed in ${path.basename(v!)}, but you started another Python`,
          fix: f(
            `${WIN ? `${path.relative(p.root, v!)}\\Scripts\\activate` : `source ${path.relative(p.root, v!)}/bin/activate`}, then start it again`,
          ),
          sure: 0.97,
        };
      if (local)
        return {
          what: `${top} is a folder of this project, and Python doesn't look there`,
          why: "Python searches from the folder of the file you start.",
          fix: f("Start it from the project's main folder as a module, for example: python -m package.file"),
          sure: 0.85,
        };
      if (listed)
        return {
          what: `${pkg} is listed as needed, but isn't installed`,
          why: broken?.title,
          fix: broken?.fix ?? f(`${py} -m pip install -r requirements.txt`),
          sure: 0.95,
        };
      return {
        what: reqs.length ? `The package ${pkg} is missing, and the project doesn't list it` : `The Python package ${pkg} isn't installed`,
        why: PY[top] ? `The code imports it as "${top}", but it is installed under the name ${pkg}.` : undefined,
        fix: f(`${py} -m pip install ${pkg}`),
        sure: 0.88,
      };
    },
  ],
  [
    "pymanaged",
    /externally-managed-environment/,
    () => ({
      what: "Your system's Python doesn't allow installing packages into it",
      why: "It protects tools of the operating system. Every project should have its own environment.",
      fix: f(`${WIN ? "py" : "python3"} -m venv .venv, then: ${WIN ? ".venv\\Scripts\\activate" : "source .venv/bin/activate"}`),
      sure: 0.99,
    }),
  ],
  [
    "pyvenv",
    /ensurepip is not available|No module named (?:venv|ensurepip|pip)\b/,
    () => ({
      what: "Python's venv or pip part isn't installed",
      fix: f(
        LINUX
          ? `sudo apt install python${(installed("python")?.version ?? "3").split(".").slice(0, 2).join(".")}-venv python3-pip`
          : "python -m ensurepip --upgrade",
      ),
    }),
  ],
  [
    "pgconfig",
    /pg_config executable not found/,
    () => ({
      what: "psycopg2 has to be compiled, and the PostgreSQL files for that are missing",
      fix: f(`pip install psycopg2-binary, or: ${howTo("pg_config")}`),
      sure: 0.98,
    }),
  ],
  [
    "pydist",
    /No matching distribution found for ([\w.[\]-]+)([^\s]*)/,
    (m, c) => {
      const v = installed("python")?.version ?? "",
        none = /from versions: none/.test(c.text);
      if (none && !versionOf(c, "python"))
        return {
          what: `pip can't find any ${m[1]} for your Python ${v}`,
          why: "Either the name is misspelled, or the package has nothing for this Python version or this system.",
          fix: f(`Check the name on https://pypi.org/project/${m[1].replace(/\[.*/, "")}/ and which Python versions it lists there.`),
        };
      return {
        what: `There is no ${m[1]}${m[2]} for your Python ${v}`,
        why: /Requires-Python|requires a different python/i.test(c.text)
          ? "The package says it needs another Python version."
          : "Often the package isn't ready for the newest Python yet, or it doesn't support your system.",
        fix: versionOf(c, "python")?.fix ?? f("Try a slightly older Python, such as 3.12, or correct the version."),
      };
    },
  ],
  [
    "numpy",
    /compiled using NumPy 1\.x cannot be run in|module 'numpy' has no attribute '(\w+)'|numpy\.dtype size changed/,
    () => ({
      what: "The project was made for an older NumPy",
      fix: f('pip install "numpy<2"  (for np.float and similar: pip install "numpy<1.24")'),
    }),
  ],
  [
    "pycollections",
    /cannot import name '(Mapping|MutableMapping|Iterable|Callable|Sequence)' from 'collections'/,
    () => ({
      what: "A package is too old for Python 3.10 and later",
      fix: f("pip install --upgrade the package named in the lines above, or use Python 3.9"),
    }),
  ],
  [
    "pysyntax",
    /File "([^"]+)", line \d+\s+(?:match \w|.*:=|.*\bexcept\*|type \w+ =)[\s\S]{0,200}?SyntaxError/,
    (_m, c) => needsVersion(c, "python", "a newer", "Python", "The code uses syntax that yours doesn't know."),
  ],
  // Docker
  [
    "dockerperm",
    /permission denied while trying to connect to the [Dd]ocker (?:daemon|API)|docker\.sock: connect: permission denied/,
    () => ({ what: "You aren't allowed to use Docker", fix: f("sudo usermod -aG docker $USER, then sign out and in again"), sure: 0.99 }),
  ],
  [
    "dockerdown",
    /Cannot connect to the Docker daemon|error during connect[\s\S]{0,200}docker|Is the docker daemon running|failed to connect to the docker API|docker_engine: The system cannot find the file/,
    () => ({
      what: which("docker") ? "Docker isn't running" : "Docker isn't installed",
      fix: f(which("docker") ? startDocker() : howTo("docker")),
      sure: 0.99,
    }),
  ],
  [
    "dockerarch",
    /exec format error|no matching manifest for linux\/(\w+)/,
    (m) => ({
      what: `The image or program was made for another processor${m[1] ? `, not for ${m[1]}` : ""}`,
      why: "Typical on Apple Silicon Macs and ARM servers.",
      fix: f("Add platform: linux/amd64 to the service in the compose file, or: docker run --platform linux/amd64 …"),
    }),
  ],
  [
    "dockerenv",
    /env file ([^\s]+) not found/,
    (m, c) => ({
      what: `Docker Compose needs ${path.basename(m[1])}, which doesn't exist`,
      fix: from(c, "env.file")?.fix ?? f(`Create ${m[1]}`),
      sure: 0.98,
    }),
  ],
  // Shell
  [
    "crlf",
    /bad interpreter[^\n]*\^M|\$'\\r': command not found|(?:bash|sh|node|python3?)\\r[’']?: No such file|exec [^\s]*\.sh: no such file or directory|syntax error near unexpected token `\$'(?:\{|do)?\\r''/,
    (_m, c) => {
      const g = from(c, "git.crlf");
      return {
        what: "A script has Windows line endings, which Linux can't read",
        why: g?.detail,
        fix: g?.fix ?? f("sed -i 's/\\r$//' the-script.sh, and add \"*.sh text eol=lf\" to .gitattributes"),
        at: g?.where,
        sure: 0.97,
      };
    },
  ],
  [
    "policy",
    /running scripts is disabled on this system|UnauthorizedAccess[\s\S]{0,100}\.ps1/,
    () => ({
      what: "PowerShell isn't allowed to run scripts, and npm is one",
      fix: f("Set-ExecutionPolicy -Scope CurrentUser RemoteSigned   (or use cmd instead of PowerShell)"),
      sure: 0.99,
    }),
  ],
  [
    "winenv",
    /'([A-Z_][A-Z0-9_]*)' is not recognized as an internal or external command/,
    (m) => ({
      what: `The npm script sets ${m[1]}=… in a way that Windows doesn't understand`,
      fix: f('Use cross-env in the script, or run once: npm config set script-shell "C:\\\\Program Files\\\\Git\\\\bin\\\\bash.exe"'),
      sure: 0.97,
    }),
  ],
  [
    "interpreter",
    /(\.{0,2}\/[\w./-]+): (?:not found|cannot execute: required file not found|No such file or directory|bad interpreter)/,
    (m, c) => {
      const file = path.resolve(c.r.project.root, c.dir, m[1]),
        first = exists(file) ? (read(file) ?? "").split("\n")[0] : null;
      if (first === null) return { what: `${m[1]} doesn't exist`, why: "Check the name and the folder you are in.", sure: 0.8 };
      if (first.endsWith("\r"))
        return {
          what: `${m[1]} has Windows line endings, which Linux and Mac can't read`,
          why: "The message says that a file is missing, because the hidden character becomes a part of the program's name.",
          fix: f(`sed -i${MAC ? " ''" : ""} 's/\\r$//' ${m[1]}`),
          sure: 0.98,
        };
      const s = /^#!\s*(\S+)(?:\s+(\S+))?/.exec(first),
        bin = s && (s[1].endsWith("/env") ? s[2] : s[1]);
      return bin && !which(path.basename(bin))
        ? {
            what: `${m[1]} needs ${path.basename(bin)}, which isn't installed`,
            fix: howTo(path.basename(bin)) ? f(howTo(path.basename(bin))!) : null,
            sure: 0.95,
          }
        : bin
          ? {
              what: `${m[1]} looks for ${bin}, which isn't there`,
              why: `On this computer it is ${which(path.basename(bin))}.`,
              fix: f(`Change its first line to: #!/usr/bin/env ${path.basename(bin)}`),
              sure: 0.95,
            }
          : null;
    },
  ],
  [
    "composefile",
    /no configuration file provided/,
    (_m, c) => {
      const x = c.r.project.files.find((y) => /(^|\/)(docker-)?compose[\w.-]*\.ya?ml$/.test(y));
      return { what: "There is no Docker Compose file in this folder", fix: x ? f(`docker compose -f ${x} up`) : null, sure: 0.96 };
    },
  ],
  [
    "makefile",
    /no makefile found|No rule to make target [`']([^`']+)'/,
    (m, c) => {
      const x = c.r.project.named("Makefile")[0];
      return m[1]
        ? { what: `The Makefile has no target called "${m[1]}"`, sure: 0.8 }
        : { what: "There is no Makefile in this folder", fix: x ? f(`cd ${dirOf(x)}`) : null };
    },
  ],
  [
    "execbit",
    /(?:^|\n)[^\n]*?((?:\.\/)[\w./-]+): (?:line \d+: )?[Pp]ermission denied/,
    (m) => ({ what: `${m[1]} isn't marked as executable`, fix: f(`chmod +x ${m[1]}`) }),
  ],
  [
    "command",
    /(?:sh|bash|zsh|\/bin\/sh)?:?\s*(?:\d+:|line \d+:|command not found:)?\s*'?([\w@.+-]+)'?(?:: (?:command )?not found| is not recognized as an internal or external command|: The term)|command not found: ([\w@.+-]+)|spawn ([\w.+-]+) ENOENT|The term '([\w.+-]+)' is not recognized|(?:executable file not found in \$PATH: |No such file or directory: ['"])([\w.+-]+)/,
    (m, c) => {
      const n = (m[1] || m[2] || m[3] || m[4] || m[5] || "").replace(/\.(cmd|exe)$/, ""),
        p = c.r.project;
      if (!n || /^(sh|bash|zsh|\d+|line|provided|not|file|module|was|is|page|be)$/.test(n)) return null;
      const d = allDeps(c),
        owner = d[n]
          ? n
          : (
              {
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
                biome: "@biomejs/biome",
              } as Record<string, string>
            )[n];
      if (owner && d[owner]) {
        const prod = from(c, "machine.nodeenv");
        return {
          what: `${n} is part of the project's packages, and they aren't installed`,
          why: prod?.title ?? from(c, "node.missing", "node.stale")?.title,
          fix: prod?.fix ?? pmFix(c),
          sure: 0.96,
        };
      }
      if (exists(p.abs("node_modules/.bin/" + n)))
        return {
          what: `${n} is installed inside the project, not on your computer`,
          fix: f(`npx ${c.cmd[0] === n ? c.cmd.join(" ") : n}`),
          sure: 0.95,
        };
      if (n === "python" && which("python3"))
        return {
          what: "Python is called python3 on this computer",
          fix: f(`Use python3 instead of python${LINUX && which("apt-get") ? ", or: sudo apt install python-is-python3" : ""}`),
          sure: 0.95,
        };
      if (["pnpm", "yarn"].includes(n))
        return { what: `${n} isn't installed`, fix: f(which("corepack") ? "corepack enable" : `npm install -g ${n}`), sure: 0.95 };
      const v = venvOf(p, c.dir),
        b = v && path.join(v, WIN ? "Scripts" : "bin", n + (WIN ? ".exe" : ""));
      if (b && exists(b))
        return {
          what: `${n} is installed in the project's Python environment, which isn't active`,
          fix: f(WIN ? `${path.relative(p.root, v)}\\Scripts\\activate` : `source ${path.relative(p.root, v)}/bin/activate`),
          sure: 0.96,
        };
      const missing = from(c, `version.${n}`, `tool.${n}`),
        how = howTo(n);
      return {
        what: `${n} isn't installed${which(n) ? " for this program" : ""}`,
        why: missing?.detail,
        fix:
          missing?.fix ??
          (how
            ? f(how)
            : p.files.length
              ? null
              : f("If the project brings it along, install the project's packages first, for example with npm install.")),
        sure: how || missing ? 0.92 : 0.65,
      };
    },
  ],
  // Go, Rust, Java, Ruby, PHP, .NET
  [
    "goversion",
    /go\.mod requires go >= ([\d.]+) \(running go ([\d.]+)/,
    (m) => ({
      what: `The project needs Go ${m[1]}, and you have ${m[2]}`,
      fix: f(`go env -w GOTOOLCHAIN=auto  (downloads it when needed), or ${switchTo("go", m[1])}`),
      sure: 0.98,
    }),
  ],
  [
    "gosum",
    /missing go\.sum entry|no required module provides package ([^\s;]+)|updates to go\.(?:mod|sum) needed/,
    (m, c) => ({
      what: m[1] ? `${m[1]} is used, but go.mod doesn't list it` : "go.sum isn't complete",
      fix: f("go mod tidy", ["go", "mod", "tidy"], c.r.project.abs(c.dir || "."), true),
    }),
  ],
  [
    "rustversion",
    /(?:requires rustc|is not supported by the following package|rustc) ([\d.]+) or newer|feature `edition2024` is required|cannot be built because it requires rustc ([\d.]+)/,
    (m) => ({
      what: `The project needs a newer Rust${m[1] || m[2] ? ` (${m[1] || m[2]})` : " (1.85)"}`,
      fix: f(which("rustup") ? "rustup update stable" : switchTo("rust", "stable")),
      sure: 0.97,
    }),
  ],
  [
    "rustssl",
    /Could not find directory of OpenSSL installation|failed to run custom build command for `openssl-sys/,
    () => ({
      what: "The OpenSSL files needed for compiling are missing",
      fix: f(
        MAC
          ? "brew install openssl@3 pkg-config"
          : which("dnf")
            ? "sudo dnf install openssl-devel pkgconf"
            : "sudo apt install libssl-dev pkg-config",
      ),
      sure: 0.97,
    }),
  ],
  [
    "pkgconfig",
    /pkg-config[^\n]*(?:could not be found|not found|did not exit successfully)[\s\S]{0,900}?(?:The system library `([\w.+-]+)`|Package ([\w.+-]+) was not found)|The pkg-config command could not be found/,
    (m) => ({
      what: m[1] || m[2] ? `The system library ${m[1] || m[2]} is missing` : "pkg-config isn't installed",
      fix: f(
        m[1] || m[2]
          ? LINUX && which("apt-get")
            ? `sudo apt install lib${(m[1] || m[2]).replace(/^lib/, "")}-dev  (the name can differ slightly)`
            : `Install the development files of ${m[1] || m[2]}`
          : howTo("pkg-config"),
      ),
    }),
  ],
  [
    "javaclass",
    /UnsupportedClassVersionError[\s\S]{0,300}?class file version (\d+)|class file has wrong version (\d+)/,
    (m, c) => {
      const v = +(m[1] || m[2]) - 44;
      return {
        what: `The program was built for Java ${v}, and yours is ${installed("java")?.version ?? "older"}`,
        fix: versionOf(c, "java")?.fix ?? f(switchTo("java", String(v))),
        sure: 0.98,
      };
    },
  ],
  [
    "javarelease",
    /invalid (?:target|source) release: (\d+)|error: release version (\d+) not supported/,
    (m) => ({
      what: `The project needs Java ${m[1] || m[2]}, and yours is ${installed("java")?.version ?? "older"}`,
      fix: f(`${switchTo("java", m[1] || m[2])}. If it's installed, point JAVA_HOME to it.`),
      sure: 0.97,
    }),
  ],
  [
    "gradlejava",
    /Unsupported class file major version (\d+)/,
    (m) => ({
      what: `Your Java ${+m[1] - 44} is too new for the project's Gradle`,
      fix: f(`Use an older Java, such as 21, or update Gradle: ./gradlew wrapper --gradle-version latest`),
      sure: 0.96,
    }),
  ],
  [
    "javahome",
    /JAVA_HOME is (?:not set|set to an invalid directory)/,
    () => {
      const j = installed("java");
      return {
        what: j ? "Java is installed, but JAVA_HOME doesn't point to it" : "Java isn't installed",
        fix: f(
          j
            ? MAC
              ? "export JAVA_HOME=$(/usr/libexec/java_home)"
              : LINUX
                ? "export JAVA_HOME=$(dirname $(dirname $(readlink -f $(which java))))"
                : "Set JAVA_HOME to your Java folder in Windows' environment variables."
            : switchTo("java", "21"),
        ),
      };
    },
  ],
  [
    "gradlejar",
    /Could not find or load main class org\.gradle\.wrapper\.GradleWrapperMain/,
    () => ({
      what: "gradle-wrapper.jar is missing from the project",
      why: 'Often a "*.jar" line in .gitignore keeps it out of Git.',
      fix: f("gradle wrapper"),
      sure: 0.98,
    }),
  ],
  [
    "rubyversion",
    /Your Ruby version is ([\d.]+), but your Gemfile specified ([^\n]+)/,
    (m) => ({
      what: `The project needs Ruby ${m[2].trim()}, and you have ${m[1]}`,
      fix: f(switchTo("ruby", m[2].replace(/[^\d.]/g, ""))),
      sure: 0.98,
    }),
  ],
  [
    "gems",
    /Could not find [^\n]+ in (?:any of the sources|locally installed gems)|Run `bundle install` to install missing gems|cannot load such file -- bundler/,
    (_m, c) => ({
      what: "The project's Ruby packages aren't installed",
      fix: f("bundle install", ["bundle", "install"], c.r.project.abs(c.dir || "."), true),
    }),
  ],
  [
    "rubygem",
    /cannot load such file -- ([\w/-]+)/,
    (m, c) => {
      const g = m[1].split("/")[0],
        t = c.r.project.text("Gemfile") ?? "";
      return new RegExp(`gem ["']${g}["']`).test(t)
        ? {
            what: `${g} is in the Gemfile, but Ruby can't load it`,
            why: "Either it isn't installed, or the command was started without Bundler.",
            fix: f("bundle install, then start with: bundle exec …"),
            sure: 0.92,
          }
        : { what: `The Ruby package ${g} is missing`, fix: f(t ? `bundle add ${g}` : `gem install ${g}`), sure: 0.8 };
    },
  ],
  [
    "railspid",
    /A server is already running[^\n]*?(?:Check |\(pid: )?([^\s]*server\.pid)?/,
    () => ({ what: "Rails thinks it is already running", fix: f("Stop the other server. If none is running: rm tmp/pids/server.pid") }),
  ],
  [
    "phpvendor",
    /vendor\/autoload\.php[^\n]*(?:[Nn]o such file|[Ff]ailed to open stream)|Failed opening required '[^']*vendor\/autoload\.php/,
    (_m, c) => ({
      what: "The project's PHP packages aren't installed",
      fix: f("composer install", ["composer", "install"], c.r.project.abs(c.dir || "."), true),
      sure: 0.98,
    }),
  ],
  [
    "phpext",
    /requires? (?:PHP extension )?ext-(\w+)|(could not find driver)|Call to undefined function (mb_|curl_|imagecreate|gd_|simplexml_|bcadd|intl)/,
    (m) => {
      const e =
        m[1] ??
        (m[2]
          ? "mysql (or pgsql, sqlite3)"
          : (
              { mb_: "mbstring", curl_: "curl", imagecreate: "gd", gd_: "gd", simplexml_: "xml", bcadd: "bcmath", intl: "intl" } as Record<
                string,
                string
              >
            )[m[3]]);
      return {
        what: `The PHP extension ${e} is missing`,
        fix: f(
          LINUX ? `sudo apt install php-${e.split(" ")[0]}` : `Turn on extension=${e.split(" ")[0]} in php.ini (find it with: php --ini)`,
        ),
      };
    },
  ],
  [
    "dotnetruntime",
    /[Ff]ramework:? 'Microsoft\.(?:NETCore|AspNetCore)\.App', version '([\d.]+)'|compatible \.NET SDK was not found[\s\S]{0,200}?([\d.]{5,})/,
    (m) => ({ what: `The project needs .NET ${m[1] || m[2]}`, fix: f(switchTo("dotnet", m[1] || m[2])), sure: 0.96 }),
  ],
  // Git, network and certificates
  [
    "publickey",
    /Permission denied \(publickey\)/,
    () => ({
      what: "GitHub, or another server, doesn't know your SSH key",
      fix: f("Use the https:// address instead, or add your key: gh ssh-key add ~/.ssh/id_ed25519.pub"),
    }),
  ],
  [
    "cert",
    /SELF_SIGNED_CERT_IN_CHAIN|UNABLE_TO_GET_ISSUER_CERT|unable to get local issuer certificate|CERTIFICATE_VERIFY_FAILED|self-signed certificate in certificate chain/,
    () => ({
      what: "The secure connection can't be verified",
      why: "Usually a company network or virus scanner opens encrypted traffic and puts its own certificate in.",
      fix: f(
        MAC && /3\.\d+/.test(installed("python")?.path ?? "")
          ? "Run Install Certificates.command in your Python folder."
          : "Ask your IT team for the root certificate file, then set NODE_EXTRA_CA_CERTS (Node.js) or REQUESTS_CA_BUNDLE (Python) to it. Don't turn verification off.",
      ),
    }),
  ],
  [
    "timeout",
    /ETIMEDOUT|ENETUNREACH|network timeout at|Could not resolve host/,
    () => ({
      what: "The network connection failed",
      why: "The internet, a VPN, or a proxy setting may be the cause.",
      fix: f("Check your connection, then try again. Behind a proxy, set HTTPS_PROXY."),
      sure: 0.65,
    }),
  ],
  [
    "maketabs",
    /\*\*\* missing separator/,
    () => ({
      what: "The Makefile is indented with spaces, but needs tabs",
      fix: f("Replace the spaces at the start of the command lines with a tab."),
    }),
  ],
];
