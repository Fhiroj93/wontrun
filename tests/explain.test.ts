import { beforeAll, describe, expect, it } from "vitest";
import { inspect, type Result } from "../src/engine";
import { explain } from "../src/explain";
import { RULES } from "../src/rules";
import { project } from "./project";

/** Real messages of real programs. Every rule needs at least one: [rule, message, a part of the answer]. */
const SAMPLES: [string, string, RegExp][] = [
  ["code", `/x/other.js\nTypeError: a.b is not a function\n    at run (SRC/index.js:3:5)`, /src\/index\.js:3/],
  ["port", "Error: listen EADDRINUSE: address already in use :::3000", /Port 3000 is already in use/],
  ["port", "Error response from daemon: driver failed: Bind for 0.0.0.0:59321 failed: port is already allocated", /Port 59321/],
  ["port", "OSError: [WinError 10048] Only one usage of each socket address\nuvicorn error", /Port 8000/],
  ["dockerhost", "Error: getaddrinfo ENOTFOUND db", /"db" is a Docker service name/],
  ["dockerhost", 'could not translate host name "db" to address: Name or service not known', /"db" is a Docker service name/],
  ["dockerhost", "Error: getaddrinfo ENOTFOUND api.exmaple.test", /api\.exmaple\.test/],
  ["refused", "Error: connect ECONNREFUSED 127.0.0.1:59998", /59998/],
  [
    "refused",
    'connection to server at "localhost" (127.0.0.1), port 5432 failed: Connection refused',
    /PostgreSQL|Docker|db from compose\.yml/,
  ],
  ["refused", "Error 111 connecting to localhost:6379. Connection refused.", /Redis/],
  ["dbauth", 'FATAL:  password authentication failed for user "app"', /refuses the password of user "app"/],
  ["dbmissing", 'FATAL:  database "shop" does not exist', /"shop" doesn't exist yet/],
  ["dbrole", 'FATAL:  role "mia" does not exist', /no user called "mia"/],
  ["migrate", 'error: relation "users" does not exist', /tables haven't been created \(users/],
  ["migrate", "django.db.utils.OperationalError: no such table: auth_user", /auth_user/],
  ["dbssl", "Error: The server does not support SSL connections", /encrypted/],
  ["prismagen", 'Error: @prisma/client did not initialize yet. Please run "prisma generate"', /hasn't been generated/],
  ["prismaengine", 'Query engine library for current platform "debian-openssl-3.0.x" could not be found.', /debian-openssl-3\.0\.x/],
  ["prismaenv", "error: Environment variable not found: DATABASE_URL.", /DATABASE_URL/],
  [
    "native",
    "Error: Cannot find module @rollup/rollup-linux-x64-gnu. npm has a bug related to optional dependencies",
    /don't fit this system/,
  ],
  ["native", "Error: /app/node_modules/bcrypt/lib/binding/bcrypt_lib.node: invalid ELF header", /don't fit this system/],
  [
    "abi",
    "was compiled against a different Node.js version using\nNODE_MODULE_VERSION 115. This version of Node.js requires\nNODE_MODULE_VERSION 127.",
    /Node\.js 20, but you now use Node\.js 22/,
  ],
  ["module", "Error: Cannot find module 'express'", /express is listed in package\.json, but isn't installed/],
  ["module", "Module not found: Error: Can't resolve 'lodash/merge'", /lodash is used in the code, but it's missing/],
  ["module", "Error: Cannot find module './components/button'", /called Button\.js/],
  ["module", "Error: Cannot find module '/srv/app/dist/main.js'", /has to be built/],
  [
    "esm",
    "Error [ERR_REQUIRE_ESM]: require() of ES Module /x/node_modules/chalk/source/index.js from /x/a.js not supported.",
    /chalk only supports import/,
  ],
  ["import", "SyntaxError: Cannot use import statement outside a module", /uses import/],
  ["esmrequire", "ReferenceError: require is not defined in ES module scope, you can use import instead", /uses require/],
  ["asgi", 'ERROR:    Error loading ASGI app. Could not import module "main".', /module main/],
  ["openssl", "Error: error:0308010C:digital envelope routines::unsupported", /too old for Node/],
  ["heap", "FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory", /ran out of memory/],
  ["watchers", "Error: ENOSPC: System limit for number of file watchers reached, watch '/x'", /limit for watching files/],
  ["disk", "write /var/lib/docker/x: no space left on device", /disk is full/],
  ["npmscript", 'npm error Missing script: "start"', /no script called "start"/],
  [
    "npmci",
    "npm error code EUSAGE\nnpm error `npm ci` can only install packages when your package.json and package-lock.json are in sync.",
    /don't match/,
  ],
  [
    "eresolve",
    'npm error code ERESOLVE\nnpm error ERESOLVE unable to resolve dependency tree\nnpm error Could not resolve dependency:\nnpm error peer react@"^17.0.0" from react-widget@2.0.1',
    /react-widget wants react \^17\.0\.0/,
  ],
  [
    "registryauth",
    "npm error code E404\nnpm error 404 Not Found - GET https://registry.npmjs.org/@acme%2fui\nnpm error 404  '@acme/ui@^1.0.0' is not in this registry.",
    /@acme\/ui isn't public/,
  ],
  [
    "etarget",
    "npm error code ETARGET\nnpm error notarget No matching version found for left-pad@99.0.0.",
    /left-pad@99\.0\.0 doesn't exist/,
  ],
  ["integrity", "npm error code EINTEGRITY", /damaged/],
  ["eperm", "npm error EPERM: operation not permitted, unlink 'C:\\x\\esbuild.exe'", /holding a file/],
  ["eacces", "Error: EACCES: permission denied, mkdir '/usr/local/lib/node_modules/x'", /aren't allowed to change/],
  ["eacces", "Error: listen EACCES: permission denied 0.0.0.0:80", /Port 80 needs administrator/],
  [
    "gyppython",
    "gyp ERR! find Python \ngyp ERR! find Python Python is not set from command line\ngyp ERR! stack Error: Could not find any Python installation to use",
    /needs Python/,
  ],
  [
    "gypvs",
    "gyp ERR! find VS could not find a version of Visual Studio\nerror: Microsoft Visual C++ 14.0 or greater is required.",
    /C\+\+ tools/,
  ],
  ["compiler", "gyp ERR! stack Error: not found: make", /no C compiler/],
  ["nextlock", "Unable to acquire lock at /x/.next/dev/lock, is another instance of next dev running?", /already running/],
  ["setting", "Error: STRIPE_SECRET_KEY is not set", /STRIPE_SECRET_KEY isn't set/],
  ["setting", "    raise KeyError(key) from None\nKeyError: 'SECRET_KEY'", /SECRET_KEY isn't set/],
  ["settings", "❌ Invalid environment variables: [\n  DATABASE_URL: ['Required']\n]", /missing or wrong/],
  ["setting", "OpenAIError: The OPENAI_API_KEY environment variable is missing or empty", /OPENAI_API_KEY/],
  ["apikey", "Error: supabaseUrl is required.", /private key or address is empty/],
  ["laravelkey", "RuntimeException: No application encryption key has been specified.", /encryption key/],
  ["distutils", "ModuleNotFoundError: No module named 'distutils'", /was removed from Python 3\.12/],
  ["pymodule", "ModuleNotFoundError: No module named 'cv2'", /package opencv-python is missing/],
  ["pymodule", "ModuleNotFoundError: No module named 'flask'", /flask is listed as needed, but isn't installed/],
  ["pymanaged", "error: externally-managed-environment", /own environment|doesn't allow installing/],
  ["pyvenv", "The virtual environment was not created successfully because ensurepip is not available.", /venv or pip/],
  ["pgconfig", "Error: pg_config executable not found.", /psycopg2/],
  [
    "pydist",
    "ERROR: Could not find a version that satisfies the requirement tensorflow==1.0 (from versions: 2.20)\nERROR: No matching distribution found for tensorflow==1.0",
    /no tensorflow==1\.0/,
  ],
  ["numpy", "AttributeError: module 'numpy' has no attribute 'float'", /older NumPy/],
  ["pycollections", "ImportError: cannot import name 'Mapping' from 'collections'", /too old for Python 3\.10/],
  ["pysyntax", '  File "a.py", line 3\n    match x:\n          ^\nSyntaxError: invalid syntax', /newer/],
  [
    "dockerperm",
    "permission denied while trying to connect to the Docker daemon socket at unix:///var/run/docker.sock",
    /aren't allowed to use Docker/,
  ],
  ["dockerdown", "Cannot connect to the Docker daemon at unix:///var/run/docker.sock. Is the docker daemon running?", /Docker isn't/],
  ["dockerarch", "exec /app/run: exec format error", /another processor/],
  ["dockerenv", "env file /x/.env not found: stat /x/.env: no such file or directory", /needs \.env/],
  ["crlf", "/usr/bin/env: 'bash\\r': No such file or directory", /Windows line endings/],
  [
    "policy",
    "npm : File C:\\Program Files\\nodejs\\npm.ps1 cannot be loaded because running scripts is disabled on this system.",
    /PowerShell/,
  ],
  [
    "winenv",
    "'NODE_ENV' is not recognized as an internal or external command,\noperable program or batch file.",
    /Windows doesn't understand/,
  ],
  ["interpreter", "sh: 1: ./nothing-here.sh: not found", /doesn't exist/],
  ["composefile", "no configuration file provided: not found", /Compose/],
  ["makefile", "make: *** No targets specified and no makefile found.  Stop.", /no Makefile/],
  ["execbit", "sh: 1: ./start.sh: Permission denied", /executable/],
  ["command", "sh: 1: vite: not found", /vite is part of the project's packages/],
  ["command", "'surely-missing' is not recognized as an internal or external command,", /surely-missing isn't installed/],
  ["command", "bash: line 1: surely-missing: command not found", /surely-missing isn't installed/],
  ["goversion", "go: errors parsing go.mod: go.mod requires go >= 1.30 (running go 1.22.1; GOTOOLCHAIN=local)", /needs Go 1\.30/],
  ["gosum", "main.go:4:2: no required module provides package github.com/gin-gonic/gin; to add it:", /gin-gonic\/gin is used/],
  [
    "rustversion",
    "error: package `clap v4.5.0` cannot be built because it requires rustc 1.99 or newer, while the currently active rustc version is 1.70.0",
    /newer Rust \(1\.99\)/,
  ],
  ["rustssl", "Could not find directory of OpenSSL installation, and this `-sys` crate cannot proceed", /OpenSSL/],
  ["pkgconfig", "The pkg-config command could not be found.", /pkg-config isn't installed/],
  [
    "javaclass",
    "java.lang.UnsupportedClassVersionError: Main has been compiled by a more recent version of the Java Runtime (class file version 69.0)",
    /built for Java 25/,
  ],
  ["javarelease", "Fatal error compiling: error: invalid target release: 25", /needs Java 25/],
  ["gradlejava", "BUG! exception in phase: Unsupported class file major version 69", /Java 25 is too new/],
  ["javahome", "ERROR: JAVA_HOME is not set and no 'java' command could be found in your PATH.", /Java/],
  ["gradlejar", "Error: Could not find or load main class org.gradle.wrapper.GradleWrapperMain", /gradle-wrapper\.jar/],
  ["rubyversion", "Your Ruby version is 3.1.0, but your Gemfile specified 3.4.1", /needs Ruby 3\.4\.1/],
  ["gems", "Could not find rails-8.0.0 in any of the sources", /Ruby packages aren't installed/],
  ["rubygem", "in `require': cannot load such file -- sinatra (LoadError)", /sinatra/],
  ["railspid", "A server is already running. Check /x/tmp/pids/server.pid.", /Rails/],
  ["phpvendor", "PHP Fatal error:  Uncaught Error: Failed opening required '/x/vendor/autoload.php'", /PHP packages/],
  ["phpext", "- Root composer.json requires PHP extension ext-intl * but it is missing from your system.", /extension intl/],
  [
    "dotnetruntime",
    "You must install or update .NET to run this application.\nFramework: 'Microsoft.NETCore.App', version '9.0.0' (x64)",
    /needs \.NET 9\.0\.0/,
  ],
  ["publickey", "git@github.com: Permission denied (publickey).", /SSH key/],
  ["cert", "npm error code SELF_SIGNED_CERT_IN_CHAIN", /can't be verified/],
  [
    "timeout",
    "npm error network request to https://registry.npmjs.org failed, reason: connect ETIMEDOUT 104.16.0.1:443",
    /network connection failed/,
  ],
  ["maketabs", "Makefile:3: *** missing separator.  Stop.", /needs tabs/],
];
let r: Result;
beforeAll(async () => {
  r = await inspect(
    project({
      "package.json":
        '{"name":"t","scripts":{"dev":"vite","build":"vite build"},"dependencies":{"express":"4"},"devDependencies":{"vite":"6"}}',
      "src/index.js": "\n\nrun()",
      "src/components/Button.js": "",
      "compose.yml": "services:\n  db:\n    image: postgres:17\n    ports: ['5432:5432']\n",
      "requirements.txt": "flask\n",
      ".env.example": "DATABASE_URL=\nSTRIPE_SECRET_KEY=\n",
      "app.py": 'import os\nx = os.environ["SECRET_KEY"]\n',
    }),
  );
});
describe("explaining errors", () => {
  it.each(SAMPLES)("%s: %s", (id, text, answer) => {
    const e = explain(text.replace("SRC", r.project.root + "/src"), r);
    expect(e.answers[0]?.what ?? "nothing").toMatch(answer);
    expect(e.answers[0].id).toBe(id);
  });
  it("has a sample for every rule", () => {
    const known = new Set(SAMPLES.map((s) => s[0]));
    expect(RULES.map((x) => x[0]).filter((x) => !known.has(x) && x !== "oldnode")).toEqual([]);
  });
  it("ignores colors and progress bars", () => {
    expect(explain("\u001b[31mError: listen EADDRINUSE: address already in use :::3000\u001b[39m", r).answers[0].id).toBe("port");
  });
  it("admits when it doesn't know, and points at the important line", () => {
    const e = explain("starting\nError: the flux capacitor is empty\n    at /lib/x.js\nnpm error code 1", r);
    expect(e.answers).toEqual([]);
    expect(e.line).toBe("Error: the flux capacitor is empty");
  });
  it("stays quiet about normal output", () => {
    for (const t of [
      "Server started on http://localhost:3000",
      "Compiled successfully in 300ms",
      "12 passing (30ms)",
      "added 300 packages, and audited 301 packages in 4s\nfound 0 vulnerabilities",
    ])
      expect(explain(t, r).answers, t).toEqual([]);
  });
  it("stays fast with a huge log", () => {
    const t = Date.now();
    explain("x".repeat(200) + "\n" + "a line of normal output 127.0.0.1:80 ok\n".repeat(8000), r);
    expect(Date.now() - t).toBeLessThan(4000);
  });
});
