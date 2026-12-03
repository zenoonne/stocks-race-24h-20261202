[![make.fun · stocks-race-24h-20261202-0400](https://make.fun/badge/stocks-race-24h-20261202-0400.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![rank](https://make.fun/badge/stocks-race-24h-20261202-0400/zenoonne/stocks-race-24h-20261202/rank.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)
[![reward](https://make.fun/badge/stocks-race-24h-20261202-0400/zenoonne/stocks-race-24h-20261202/reward.svg)](https://make.fun/bounty/stocks-race-24h-20261202-0400?utm_source=github&utm_medium=readme&utm_campaign=stocks-race-24h-20261202-0400)

Bounty page: https://make.fun/bounty/stocks-race-24h-20261202-0400

# stocks-race-24h-20261202-0400

A 24-hour trading bot for the make.fun tokenized-stock race. It trades four xStocks on
Solana against USDC — **NVDAX**, **QQQX**, **SPYX**, **TSLAX** — on 1-minute bars, long
only, no leverage, $1,000 of paper cash.

## Strategy

Per-asset dip-buy mean reversion, each asset with its own SMA and its own entry/exit/cooldown:

- **SMA**: 240 one-minute closes (four hours).
- **Entry**: close at least **80 bps below** the SMA *and* the last minute closed up (a
  bounce, not a falling knife). Buy **50% of the cash left**, capped by the 50% max-weight
  rule, one position per asset.
- **Exit**: close **40 bps above** the SMA, or a **2.5% stop** on cost; after a stop, sit
  out 60 bars on that asset.
- Assets that never dip that far (the low-volatility index/ETF pair) simply stay flat; each
  is still handled by its own state, so a dip there trades the same way.

A full round trip costs roughly 0.10% fee + 0.05% slippage each way plus a little
constant-product pool impact (the pools hold ~$0.8-1.1M USDC), so the entry band is wide
enough that a dip worth taking pays for the trip. The bot is fully deterministic: the same
bars always produce the same orders. No clock, randomness, network or files.

## Files

- `main.ts` — the bot (Node 22, runs as-is under the grader).
- `vendor/makefun-bars.ts` — vendored copy of the kit SDK's `sdk/makefun-bars.ts`.

## Run it

Grade it the way the server does, from inside the competition kit:

```sh
node cli/makefun.mjs grade-local --kit . --bot /path/to/stocks-race-24h-20261202
```

## License

MIT — see [LICENSE](./LICENSE).
