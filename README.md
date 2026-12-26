# wontrun

**Find out why a project won't run on your computer, and what to do about it.**

**[Paste an error on the website](https://wontrun.vercel.app)**, or run it in a project's folder for the full check.

You clone a project, follow the README, and it fails. Or it works for everyone except the new colleague. The error message talks about something deep inside a library, while the real cause is an old Node.js, a missing setting, or a database that listens on another port.

`wontrun` reads the project, looks at your computer, and tells you what doesn't fit.

```bash
npx github:Fhiroj93/wontrun
```

```text
Stops the project from running

  ✗ Node.js 22.24.0 is installed, but the project needs >=24
    Yours is too old. Using /opt/node22/bin/node.
    Fix: https://nodejs.org/en/download (choose v24), or install fnm and run: fnm use 24
    package.json

  ✗ Docker is installed, but it isn't running
    Fix: sudo systemctl start docker
    compose.yml

  ✗ DATABASE_URL points to "db", which only exists inside Docker
    That works when the app itself runs in Docker. When you start it on your computer, use localhost
    and port 5433.
    Fix: In .env, change db:5432 to localhost:5433
    .env:1
```

There is nothing to set up. It works with projects in JavaScript, TypeScript, Python, Go, Rust, Ruby, PHP, Java, .NET, Dart, Elixir and Terraform, and in folders that mix them. You need Node.js 18.17 or newer to run it.

## Four ways to use it

### 1. Something fails: let it explain

Put `wontrun run` in front of the command.

```bash
npx github:Fhiroj93/wontrun run npm run dev
```

Your command runs as usual. If it fails, you get the cause below the output:

```text
Error: getaddrinfo ENOTFOUND db
    at GetAddrInfoReqWrap.onlookupall [as oncomplete] (node:dns:122:26)

Why it failed

  ✗ DATABASE_URL points to "db", which only exists inside Docker
    Fix: In .env, change db:5432 to localhost:5433
    .env:1
```

It knows about 80 kinds of errors and combines each with facts about your project. `EADDRINUSE` becomes the name of the program that uses the port. `Cannot find module` becomes "listed but not installed", "missing from package.json", "has to be built first", or "the file is called Button.js, but the code asks for button". When it doesn't know an error, it says so and shows the line that matters most.

You can also give it saved output: `wontrun explain error.log`, or `npm test 2>&1 | wontrun explain`.

### 2. It works on one computer and not on another: compare them

```bash
# On the computer where it works
npx github:Fhiroj93/wontrun snapshot

# On yours, with the file you were sent
npx github:Fhiroj93/wontrun compare wontrun-shop.json
```

You get the differences, with the most likely causes first: settings that only one of you has, other versions of languages and packages, other lockfiles, different line endings, services that aren't running. The file contains the names of settings and whether they are set, **never their values**.

### 3. Let it solve the simple things

```bash
npx github:Fhiroj93/wontrun fix
```

It takes one problem at a time, shows the command, and asks first. After each step it looks again, since one fix often changes the rest. `--yes` runs only the steps that can't lose anything, and `--dry-run` only shows them. It never overwrites a `.env` file.

### 4. Keep your own project easy to start

```bash
npx github:Fhiroj93/wontrun --repo          # problems that everyone who clones it will have
npx github:Fhiroj93/wontrun env             # every setting the code reads, and where
npx github:Fhiroj93/wontrun env --write     # adds missing ones to .env.example, without values
npx github:Fhiroj93/wontrun guide --write   # writes SETUP.md from what the project really needs
```

As a check on every pull request:

```yaml
- uses: actions/checkout@v5
- uses: Fhiroj93/wontrun@main
```

It then warns, for example, when somebody adds a setting to the code and forgets `.env.example`, when `package.json` and the lockfile don't match, or when a `.env` file with private values gets into Git.

## What it checks

| Area | Examples |
|---|---|
| **Versions** | `engines`, `.nvmrc`, `.python-version`, `mise.toml`, `.tool-versions`, `go.mod`, `rust-toolchain`, `composer.json`, `pom.xml` and more, and files that contradict each other |
| **Packages** | Missing, outdated, or copied from another system. Lockfiles that don't match. A virtual environment whose Python is gone. |
| **Settings** | What the code really reads, whether the program stops without it, example values that were never changed, mistakes in the `.env` file |
| **Services** | Databases that aren't running, addresses that only exist inside Docker, wrong ports, a local database that hides the one in Docker |
| **Git** | Submodules and Git LFS files that were never downloaded, Windows line endings in scripts, names that differ only in capital letters |
| **Computer** | Tools that scripts call, disk space, the Windows path limit, projects inside OneDrive, files that belong to root, `NODE_ENV=production` |

Findings are sorted into what stops the project and what may cause trouble. Notes are hidden until you use `--all`. The exit code is 1 only when something stops the project, or with `--strict` also for warnings. `--json` and `--markdown` give you the same result for scripts and issues.

More: [all commands and the settings file](docs/reference.md)

## Is it safe to run on a project I don't trust?

A check only reads files and asks the programs on your computer for their version. It doesn't start the project's scripts, install anything, or load its configuration as code, and there is a test for that. It talks only to your own computer, unless you add `--network`. It has no telemetry.

`run` starts the command you give it, and `fix` starts the command it shows you. Use those two only with projects you trust, because installing packages can run their code.

## What it can't do

- It reads code with patterns, not with a full understanding of each language. A setting whose name is put together while the program runs stays invisible.
- It can't know every error. Mistakes in the project's own logic are named as such, but not solved.
- The deepest checks are for JavaScript, TypeScript and Python. For the other languages it covers versions, missing packages, settings, services and common errors.
- It was tried on 14 well-known public projects to remove false alarms, but yours may still find one. Please [report it](https://github.com/Fhiroj93/wontrun/issues), or switch that check off in [`.wontrun.json`](docs/reference.md#settings-file).

## Contributing

Did an error cost you an afternoon? Adding it takes about ten lines. See [CONTRIBUTING.md](CONTRIBUTING.md).

```bash
npm install
npm test
npm run bundle:online   # writes the website to site/
npm run bundle   # writes dist/cli.mjs, which is committed so that npx works without a build
```

[MIT license](LICENSE)
