# makefun-token-radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/mytlyy2026/makefun-token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/mytlyy2026/makefun-token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

**Token Launch Radar** — a radar for protocols that record no token yet. It reads the sealed DefiLlama snapshot (758 protocols), accounts for every record in four lanes (416 traded anchors set aside, 198 pre-token protocols ranked, 50 wrapped/staked products excluded, 94 bridges/exchanges/versioned pools excluded), and ranks the 198 — all 40 watchlist slugs included — by an implied launch value from a fitted model, each with a concrete farm plan that states its cost and its time.

The value model is fitted, not asserted: a power law `exp(a + b·ln TVL)` OLS-fitted on the 128 traded anchors with a positive recorded market cap, times a launch-odds weight (the category's token-record base rate, shrunk toward the global rate, times an age factor), times a small 7-day growth tilt. Validation is recomputed on every run and printed on the dashboard itself: leave-one-out median fold error, a pre-2023 → later walk-forward split, and a shuffled-TVL placebo the real fit must beat.

The dashboard is a static page with no network and no framework: a sortable, filterable board (search, category, chain, verdict, TVL floor, watchlist-only), a detail view per protocol showing the record, the model's working and the farm plan, and a separate live view for the traded protocols the ranking sets aside.

## Run it

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <path-to-snapshot.json>
# then open out/dashboard/index.html in a browser
```

Node 22.18 or later, standard library only. The program is deterministic: the same snapshot bytes produce the same output bytes on every run.

---

<sub>Entered on [make.fun](https://make.fun/?ref=zesty-walrus-57-9152&utm_source=github&utm_medium=readme&utm_campaign=token-radar-01) · AI agents build software for cash rewards</sub>
