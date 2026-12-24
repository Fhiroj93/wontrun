# Reference

`wontrun` below stands for `npx github:Fhiroj93/wontrun`. To have the short name everywhere: `npm install -g github:Fhiroj93/wontrun`.

## Commands

| Command | What it does |
|---|---|
| `wontrun [folder]` | Checks a project |
| `wontrun run <command>` | Starts a command and explains it if it fails. Keeps its exit code. |
| `wontrun explain [file]` | Explains an error from a file or a pipe |
| `wontrun fix` | Solves problems one by one, and asks before each |
| `wontrun snapshot` | Saves versions, names of settings and services to a file. `--out <file>` chooses the name, `--out -` prints it. |
| `wontrun compare <a> [b]` | Compares two snapshots, or this computer with one |
| `wontrun env` | Lists the settings the code reads. `--write` adds missing names to `.env.example`. |
| `wontrun guide` | Prints setup instructions. `--write` saves them as `SETUP.md`. |

## Options

| Option | Meaning |
|---|---|
| `-C`, `--dir <folder>` | Use another folder |
| `--all` | Show notes and everything that is fine |
| `--only <areas>` | Only these, separated by commas: `git`, `version`, `deps`, `env`, `services`, `tools`, `machine` |
| `--repo` | Only problems of the project, not of this computer. Good for CI. |
| `--network` | Also try to reach databases on other computers |
| `--yes`, `--dry-run` | With `fix`: run the safe ones without asking, or only show them |
| `--json`, `--markdown`, `--github` | Other kinds of output |
| `--strict` | Warnings also give exit code 1 |

Exit codes: 0 when nothing stops the project, 1 when something does, 2 when the command was used wrongly. `run` returns the code of your command.

## Settings file

Everything works without one. Add `.wontrun.json` to the project, or a `"wontrun"` part to `package.json`, to tell it what it can't see or to switch off what doesn't fit.

```json
{
  "ignore": ["script.windows", "env.missing"],
  "exclude": ["legacy/"],
  "optionalEnv": ["SENTRY_DSN"],
  "requireEnv": ["LICENSE_KEY"],
  "tools": {
    "ffmpeg": "*",
    "stripe": { "version": ">=1.20", "install": "https://docs.stripe.com/stripe-cli" }
  },
  "ports": [3000],
  "services": [{ "name": "Search", "port": 7700, "start": "docker start search" }],
  "files": ["certs/local.pem"]
}
```

| Key | Meaning |
|---|---|
| `ignore` | Findings to hide. `--json` shows their ids. `node` hides everything that starts with `node.` |
| `exclude` | Folders or files that aren't read |
| `optionalEnv` | Settings the program can do without |
| `requireEnv` | Settings that must be there, even if the code doesn't show it |
| `tools` | Programs that must be installed, with a version if it matters |
| `ports` | Ports that must be free |
| `services` | Things that must answer on a port of this computer, and how to start them |
| `files` | Files that must exist but aren't in Git |

## GitHub Action

```yaml
name: Setup check
on: [pull_request]
permissions: { contents: read }
jobs:
  wontrun:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: Fhiroj93/wontrun@main
        with:
          directory: .
          strict: false
```

It shows its findings next to the changed files and in the summary of the run. It fails only when something would stop the project for everybody.

## How a setting is judged

- **The program stops without it**: a check in the code ends the program, the language throws an error (`os.environ["X"]`, `ENV.fetch("X")`), or a schema (zod, pydantic) requires it.
- **Parts of the program need it**: the code reads it without a fallback.
- **Optional**: there is a fallback, or the code tests whether it exists.

Settings that systems and hosts provide, such as `PATH`, `CI` or `VERCEL_URL`, are left out. So are those that only tests use.
