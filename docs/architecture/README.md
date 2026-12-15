# Architecture Decision Records — Chopdesk

One file per decision that is expensive to reverse. Status is `proposed` until a decision is
acted on and verified, then `accepted`. Author and card are on the first line of each.

| # | Decision | Status | Author |
|---|----------|--------|--------|
| [0001](0001-tenancy-and-isolation.md) | Tenancy and isolation: the slug is the tenant key; one Postgres DB; table key is the diner credential | proposed (settled addendum 2026-12-15; leak test open) | Segun, 2026-12-12 |
| [0002](0002-delivery-and-persistence.md) | One Node process via Docker Compose; Postgres when `DATABASE_URL` set, JSON file otherwise; archive after 14 days; backup/restore scripts | accepted (evidence-checked 2026-12-15) | Talaria, 2026-12-15 |
| [0003](0003-discovery-and-trust-surface.md) | Six public pages; everything else noindex; per-request sitemap from `PUBLIC_BASE_URL`; og:image + manifest pinned by tests; trust pages via `public/legal.js` | accepted (evidence-checked 2026-12-15) | Talaria, 2026-12-15 |
| [0004](0004-money-path.md) | No payment integration; server-side pricing in Naira rounded to kobo; manual collection state; token-locked invoice/receipt | accepted (evidence-checked 2026-12-15) | Talaria, 2026-12-15 |

Open decisions that are the owner's, not the architect's:

- **Menu read:** public menu by slug (record in 0001) or require the table key (apply
  `scripts/patch-menu-key.mjs`, then un-park `wip/menu-key-test-assertions` as a PR).
- **Legal contact address:** the one value for `email` in `public/legal.js` (terms.html:164,
  privacy.html:191 still show the fallback sentence).

0002-0004 were written by the assistant from the source and the live site on the owner's standing
instruction ("no unfinished work") to close the ADR set on card k807bd6880ba2; Segun may replace any
of them.
