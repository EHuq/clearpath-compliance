# ClearPath Review

A workspace that replaces the Excel log and email threads used to review marketing for ClearPath Financial, a fictional lender. Fixed rules and a free AI model catch problems early, and a person makes every decision.

**Status:** in progress. The foundation is in place; features land by ticket. The design is in [plan/](plan/README.md).

## Run it

Needs Node 22 and Postgres 16.

```bash
npm install
npm run db:local   # Debian or Ubuntu, as root. Otherwise set DATABASE_URL in .env.local
npm run db:setup
npm run dev
```

The AI check needs a free `GEMINI_API_KEY` in `.env.local`. Without it, checks use the fixed rules only.

`npm run typecheck`, `npm test` and `npm run build` must pass before a merge.

All ads, partners and rates are invented. The role switcher is for the demo and is not security.
