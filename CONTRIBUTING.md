# Contributing to wontrun

Thank you for helping. The most useful contributions are rules for errors you ran into, checks for more languages, and reports of false alarms.

1. For anything larger than a small fix, open an issue first so we can agree on the approach.
2. Fork the repository, create a branch and run `npm install`.
3. Make the change. Add a test that fails without it.
4. Run `npm test` and `npm run bundle`. Both must pass.
5. Open a pull request that says what changed and why.

## Ground rules

- Keep people's data on their own device or server. Nothing may be sent elsewhere without a clear choice by the user.
- Write interface text in plain words. An error message says what happened and what to do next.
- `wontrun` must never run project code while checking, and never print or save the value of a setting.
- Add a dependency only when writing it ourselves would clearly be worse.

Be kind and assume good intentions. Harassment isn't accepted, and maintainers may remove comments or block accounts to stop it.

## Adding an error

This is the easiest way to help, and takes about ten lines:

1. Add a rule to `src/rules.ts`: an id, a pattern for the message, and a function that returns `what` went wrong, `why`, and a `fix`. The function gets everything known about the project, so say which file, port or setting is involved whenever you can.
2. Add the real message to `SAMPLES` in `tests/explain.test.ts`. A test fails when a rule has no sample.
3. If another rule also matches the message, say in `beats` in `src/explain.ts` which one is the cause.
4. Run `npm run format`, `npm run bundle` and `npm test`, and commit `dist/cli.mjs` too. People run that file directly.

## Reporting a false alarm

False alarms are bugs. Open an issue with the output of `wontrun --json` and, if the project is public, a link to it.
