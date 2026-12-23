---
name: code-clean
description: Clean-code pass over ImmutableStack generator code and the code it generates. Runs lint, format, credo, tests and compile warnings, then looks for code that belongs in libs or utils, duplicated code to make reusable, and comments that clean code, names or module docs should replace. Reports findings; changes nothing unless asked. Use when asked to clean, review or tidy code here or in a sample project.
---

# Code clean

Two sides, always both unless the user names one:

- **Generators**: this repo (`generators/`, `injectors/`, `composite/`, `readers/`, `utils/`, `commands/`, `mcp/`).
- **Generated**: a sample project in `~/Documents/GitHub/<name>_umbrella` built from the generators under review. Use a sample that already exists for the change. If none exists, grow one per CLAUDE.md (`-cache`, Postgres when the change touches databases or releases, local commit after every command).

## Scope

Default: the changes on the current branch, `git diff origin/beta...HEAD` (plus uncommitted changes). In the sample, the files those generators write: run `graphify section "<generator path>"` or search `docs/GENERATOR_INDEX.md` to map each generator to its output files. Review pre-existing code only when the user asks; checks (step 1) still run on everything.

## Step 1: checks

Run each one and record its result. Don't fix anything in this step.

Generators, from the repo root:

| Check | Command |
|---|---|
| Types | `npx tsc --noEmit` |
| Lint | `npx oxlint` (repo rules in `.oxlintrc.json` and `lint/immutable_rules.mjs`) |
| Format | `npx oxfmt --check "**/*.{ts,js,mjs,cjs}"` |
| Build | `npm run build` (errors only) |
| Generator index | `npm run index:generators`, then `git status` shows no unexpected diff |

Generated, from the sample's umbrella root (never from inside an app folder):

| Check | Command |
|---|---|
| Compile warnings | `mix compile --force 2>&1`, list each `warning:` with file and line |
| Format | `mix format --check-formatted` |
| Credo | `mix credo --strict` (uses the project's `.credo.exs` and `credo/checks`) |
| Tests | `mix test`, then `mix test.db` when the project has a database (needs the test databases: `MIX_ENV=test mix ecto.create` once) |
| TypeScript, if the sample has a ui or mobile app | that app's own lint/typecheck script from its `package.json` |

Long commands run in the background. Check their output every one to two minutes, and watch for prompts that wait on input.

## Step 2: review the code in scope

Read the diff (generators) and the generated files it maps to (sample). Look for:

1. **Belongs in a lib or util**: logic that isn't specific to its module, such as string/path/name helpers, file injection patterns, env or config parsing, or Elixir helpers repeated across generated apps. Generators: say which existing `utils/` or `readers/` module it fits, or name a new one; prefer AppData (`readers/get_app_data.ts`) for project-wide values. Generated: say which imm_* library or shared app module it fits. Library changes need the user's approval, with what/why/ramifications.
2. **Duplicated code**: the same or near-same block in two or more places, in the diff or between the diff and existing code. Propose one reusable function and where it lives, and list every call site.
3. **Comments replaceable by clean code**: inline comments that explain what the code does. Propose a better variable or function name, an extracted function, or moving the explanation into the module doc (TypeDoc `/** */` with `@module`/`@example` in TS; `@moduledoc`/`@doc` in Elixir). Leave comments that explain *why* something non-obvious is done.

Also apply the repo's code style (`.cursorrules`): SRP functions, options object last, one `const` per block, no nested destructuring, nesting of two or less, switches over if-chains, array functions over loops.

## Step 3: report

Write a temporary table-driven Markdown report in the main checkout (`C:\Users\Tsell\Documents\GitHub\ImmutableStack\CODE_CLEAN_<branch>.md`), not committed. Link it with its absolute path.

| Section | Columns |
|---|---|
| Checks | Side, check, result (pass / count of problems), where the output is |
| Findings | #, side, kind (lib/util, duplicate, comment, style, warning), file:line, what, proposed change, risk |

End with a decision table: #, proposal, approve [ ], notes.

## Rules

- Report first. Change nothing until the user approves specific items.
- When approved: change the sample first, verify, then port the sample's diff into the generators. Rerun Step 1 on both sides.
- Don't touch `.github/workflows` or `imm_stack_install`. Don't push or open PRs without consent.
- Keep the reply short: totals, the worst few findings, and the report link.
