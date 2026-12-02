
## Performance profile
- Tier: S  (decided 2026-12-02 — assumed: under 10k users, biggest tables orders/installments/wallet_tx < 100k rows/year)
- Expected users (6 months): < 10,000 (Iraq, installment sales)
- Biggest growing tables: orders, installments, wallet_tx, wa_log, audit_log, products (user listings), images
- Freshness needs: product lists within ~1 minute; wallet balances and installments exact (never cached)
- Images: many (product photos) — Wikimedia via /wimg proxy cache; uploads resized client-side to WebP + 400px thumbnail (/img/:id?w=sm)
- Infra budget: Render web service + Postgres (no Redis / image CDN)
- Always use the `speed-engineer` skill when touching DB queries/schema, lists, data fetching, images or loading states.
