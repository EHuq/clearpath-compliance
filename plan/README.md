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

## What changed from the plan

All seven features and every ticket were built. The database schema is exactly as planned. These parts differ:

| Change | Why |
| --- | --- |
| A lead can do everything, including approving an ad they sent. The plan kept submitting and approving apart | Requested after trying the app. Such an approval is marked on the ad, in the audit trail and in the export |
| A reviewer can edit an ad during review and approve the result. The plan left every change to the submitter | Requested after trying the app. A small fix no longer costs a round trip, and the approval is marked as including their edits |
| The queue and the open ad share one screen, like an inbox. The plan had two pages | A reviewer keeps their place in the list. Giving an ad to someone else now happens on the ad; the list offers only "Assign to me" |
| The dashboard has filters, custom metrics, a table of ads and a movable layout. The plan had fixed numbers. `getMetrics` became `getDashboard` | A team used to Excel will want its own numbers |
| A feature tour was added | Someone new can try every feature without instructions |
| Rules planned as "verify" were checked at the source, with exact citations | Ticket A1 asked for it |
| The intro rate rule reads more ways of writing dates and periods | Real use showed false alarms |
| A live ad with an outdated rate scores +80 in the queue, and its past launch date is ignored | It must come first, for the right reason |
