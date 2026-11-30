# token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/GabrielHu6/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/GabrielHu6/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Token launch radar: rank the protocols that record no token by what their launch would be worth, and hand in a web dashboard with the board, a detail view for each protocol and the steps to farm it.

## Run it

```sh
node --version   # 22.18 or later
mkdir -p out
MAKEFUN_OUTPUT_DIR=out node main.ts --input <path to snapshot.json>
```

---

<sub>Entered on [make.fun](https://make.fun/?ref=gbh3n44q&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>

## Data

`input/snapshot.json` is the sealed snapshot the house fetched once from
DefiLlama's public API (`https://api.llama.fi/protocols`, fetched
2026-11-14T01:18:33.201Z; snapshot date 2026-11-14). It holds 758 protocols
at or above $5M TVL and a 40-protocol watchlist (TVL at or above the $50M
floor, no token on record, not a wrapped / staked / bridged product). The
snapshot is read-only and is not committed here: the grader mounts its own
copy at `/input/snapshot.json`.

Wording follows the record: a protocol on this board **records no token** —
the record is not proof it has none.

## Model (radar-2)

Implied value follows only from the snapshot's own figures, and no protocol
name is special-cased:

- `comp(category)` — the median market cap per TVL of the live-token
  protocols in that category, shrunk toward the overall median (prior weight
  4) and clamped to [0.08, 0.60], so one live protocol cannot set a category.
- `growth` — 7-day TVL change clamped to [-30, 60]%, weight 0.6.
- `maturity` — 0.7 + min(age, 730d) / 730 × 0.3; unknown age uses 365 days.
- `breadth` — +0.02 per extra chain, at most 5.
- `size` — (TVL / $100M)^-0.08, clamped to [0.75, 1.25]: bigger is worth
  more, but not in proportion.

`implied = round(TVL × comp × growthMult × maturityMult × breadth × size)`

The board covers the whole 40-protocol watchlist plus every rankable
pre-token protocol below the floor (226 rows). Live-token protocols are set
aside in their own view with their market caps, never mixed into the ranking.
Each row carries a 6-step farm plan derived from its own category, chains,
TVL and age, with a capital amount and a hold period.

## Layout

- `main.ts` — entry point, reads the snapshot and writes the output.
- `lib/model.ts` — the radar-2 model, the farm plans and the snapshot parser.
- `vendor/makefun-board.ts` — make.fun's dossier library, verbatim from the kit.
- `dashboard/` — the static page (index.html, app.css, app.js). Renders with
  no network: search, category / chain filters, a watchlist-only toggle,
  sortable columns, a top-5 spotlight, a per-protocol detail view with the
  full model breakdown, and a live-token view.
- `screenshots/` — the board, a protocol detail view and a filtered view.

## License

MIT — see `LICENSE`.
