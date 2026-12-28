# Working in this repo

Read `plan/README.md`, then your ticket in `plan/tickets.md`. The comment above each function is its specification.

- Edit only the files your ticket owns. `src/lib/core`, `src/components/ui`, `src/app/layout.tsx` and `src/app/globals.css` belong to F1.
- Start: `npm install && npm run db:local && npm run db:setup && npm run dev`. `npm run db:reset` rebuilds the sample data.
- Before a pull request: `npm run typecheck && npm test && npm run build`.
- Pages call domain functions in `src/lib`. No SQL in pages. Server actions sit in `actions.ts` beside the page and wrap their work in `toResult`.
- Every write calls `assertCan`, runs in `transaction` and calls `logEvent` with the same `tx`. Never call an AI model inside a transaction.
- Database tests call `resetDatabase()` from `src/lib/core/testing.ts` in `beforeEach`.
- Use the components and CSS classes in `src/components/ui`. Colour is never the only signal.
- Plain, short interface text. No real companies, people or rates in sample ads.
