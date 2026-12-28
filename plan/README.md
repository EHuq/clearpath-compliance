# Plan

Design for the ClearPath marketing compliance workspace. Approved on December 28, 2026.

| Read | For |
| --- | --- |
| [system-design.md](system-design.md) | How the parts fit, key decisions, setup, risks |
| [workflows.md](workflows.md) | Statuses, permissions, what happens step by step, failures |
| [schema.sql](schema.sql) | Every table, constraint and guard |
| [stubs/](stubs) | Every module's types and functions, with what each must do |
| [tickets.md](tickets.md) | Epics, tickets, file ownership, acceptance criteria |

Start with system-design.md, then tickets.md. The rule list is in [catalogue.ts](stubs/lib/core/catalogue.ts).

## How the stubs are used

`plan/stubs/lib/**` becomes `src/lib/**` and `plan/stubs/components/**` becomes `src/components/**` in ticket F1. Each stub throws the id of the ticket that builds it. The comment above a function is its specification: signatures and behaviour stay as written.

F1 is built. For anything in `src/lib/core` and `src/components/ui`, the code in `src` is now the definition.

If a definition turns out to be wrong, change it here and in `src` in the same pull request, and tell the lanes that use it.

## What has been checked

- `schema.sql` runs on Postgres 16. Tests confirmed that events and submitted content cannot be edited or deleted, and that a dismissal needs a reason.
- The stubs pass a strict TypeScript check.
- The AI check works with a live key. Results are in [evals/](../evals/README.md).
