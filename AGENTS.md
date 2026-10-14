<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

# AlltÍkerfi

Quotation-bound civic atlas of Iceland. English UI; Icelandic proper names keep their spelling.

## No invention

- Do not invent players, slugs, edges, amounts, dates, or relationship types.
- A typed edge needs the six fields: from, to, type, asOf, source, quotation. The type must be on the allowlist in `lib/edge-contract.ts`. Both ends must already exist. The pair of kinds must be legal for that verb (`lib/pair-type.ts`).
- An amount must be a substring of the quotation and print the stored number. Do not sum invoices. Do not back-fill as-of dates.
- `related` in Markdown is untyped and is not drawn. `data/contradictions.json` keeps both sourced sentences and does not pick a winner.
- Intake never fetches a URL, scrapes HTML, or calls a model. It never writes `data/edges.json`. Promote a queued row by hand after `npm run check` would still pass.

## Intake

Local review at `/intake` and `/intake/opnir`. Queue files under `data/` need a writable disk; they do not persist on serverless hosts. Writes and queue HTTP reads stay off unless `INTAKE_PERSIST=1` and the request is from localhost or presents `INTAKE_TOKEN`. Check-only POSTs still run the contract without writing.

## Verify

```bash
npm run check    # typegen, tsc, unit tests
npm run e2e      # Playwright
npm run verify   # both
```
