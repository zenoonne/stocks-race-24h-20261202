// Tokenized-stock mean-reversion racer for make.fun "Race a tokenized stock trading bot live for
// 24 hours" (stocks-race-24h-20261202-0400).
//
// Four assets (NVDAX, QQQX, SPYX, TSLAX), long only, and the job is the same on each: buy when its
// own price is stretched below its own recent average and sell as it comes back. The average is a
// plain SMA of the last four hours of 1-minute closes (240 bars); an entry needs the close 80 bps
// under it AND the last minute up (a bounce, not a falling knife), and the exit is the close coming
// back to 40 bps over the same average. A full round trip costs roughly 0.10% fee + 0.05% slippage
// each way plus a little constant-product pool impact, so the entry band is wide enough that a dip
// worth taking pays for the trip: the pool depths are ~$0.8-1.1M, so a few hundred USDC barely
// moves the price. A 2.5% stop on cost and a one-hour cooldown after it cap what a straight decline
// can take; each position is half of the cash left at entry, capped by the 50% max_weight rule, so
// cash is never fully committed and the four assets can each carry a position.
//
// The four assets behave very differently: NVDAX and TSLAX move a percent or more over hours and
// give the signal something to bite on, while QQQX and SPYX (an index and an ETF) move a few tenths
// of a percent in a day and rarely dip 80 bps at all -- the strategy simply stays flat on them and
// lets their own SMA decide when they do. Every asset is handled by the same per-symbol state.
//
// Everything is a function of the closes the harness sends, in integer quote units: the same bars
// always produce the same orders. No clock, no randomness, no files, no network.

import { runBars, type BarsState, type OrderInput } from './vendor/makefun-bars.ts';

const SYMBOLS = ['NVDAX', 'QQQX', 'SPYX', 'TSLAX'] as const;

/** Bars in each asset's SMA: four hours of 1-minute closes. */
const SMA_SPAN = 240;
/** Buy when the close is this far (bps) below the asset's SMA. */
const DIP_BPS = 80;
/** Sell when the close is this far (bps) above the asset's SMA. */
const TAKE_BPS = 40;
/** Flatten if a position sits this far (bps) under its cost. */
const STOP_BPS = 250;
/** After a stop-out, sit out this many bars before buying another dip on that asset. */
const COOLDOWN_BARS = 60;
/** Share of the cash left at entry per position, in bps of cash. */
const POSITION_BPS = 5000n;
/** One USDC: the smallest notional the market accepts. */
const MIN_NOTIONAL = 1_000_000n;
/** Generous headroom over the ~15 bps a fill pays, so only a real gap is refused. */
const MAX_SLIPPAGE_BPS = 100;

/** Rolling mean of the last `span` closes of one asset; 0 until it has seen `span` of them. */
class Sma {
  private readonly span: number;
  private readonly ring: number[];
  private filled = 0;
  private sum = 0;

  constructor(span: number) {
    this.span = span;
    this.ring = new Array<number>(span).fill(0);
  }

  push(x: number): void {
    const i = this.filled % this.span;
    if (this.filled >= this.span) this.sum -= this.ring[i]!;
    this.ring[i] = x;
    this.sum += x;
    this.filled++;
  }

  get ready(): boolean {
    return this.filled >= this.span;
  }

  get value(): number {
    return this.sum / this.span;
  }
}

/** Per-asset state: its own SMA, the previous close (for the bounce check) and its cooldown. */
interface Asset {
  sma: Sma;
  lastClose: number;
  haveLastClose: boolean;
  cooldown: number;
}

const assets = new Map<string, Asset>();
for (const symbol of SYMBOLS) {
  assets.set(symbol, { sma: new Sma(SMA_SPAN), lastClose: 0, haveLastClose: false, cooldown: 0 });
}

await runBars({
  onBatch(state: BarsState, batch): OrderInput[] {
    const orders: OrderInput[] = [];
    // Cash the buys of this reply may still spend: the last one's fill settles at the next open,
    // and cash the harness holds now is what the decision checks see.
    let cashLeft = state.cash;

    for (const bar of batch.bars) {
      const asset = assets.get(bar.symbol);
      if (asset === undefined) continue;
      const close = Number(bar.c);
      const prevClose = asset.lastClose;
      const hadPrev = asset.haveLastClose;
      asset.lastClose = close;
      asset.haveLastClose = true;
      asset.sma.push(close);
      if (!asset.sma.ready) continue;
      if (asset.cooldown > 0) asset.cooldown -= 1;

      const mean = asset.sma.value;
      const takeLine = mean * (1 + TAKE_BPS / 10_000);
      const dipLine = mean * (1 - DIP_BPS / 10_000);
      const held = state.positions.get(bar.symbol);

      if (held !== undefined) {
        const worth = state.value(bar.symbol, held.qty);
        const stopped = worth * 10_000n < held.cost * (10_000n - BigInt(STOP_BPS));
        if (stopped) {
          asset.cooldown = COOLDOWN_BARS;
          orders.push({ side: 'sell', symbol: bar.symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        } else if (close > takeLine) {
          orders.push({ side: 'sell', symbol: bar.symbol, qty: held.qty, max_slippage_bps: MAX_SLIPPAGE_BPS });
        }
        continue;
      }

      const bouncing = hadPrev && close > prevClose;
      if (asset.cooldown === 0 && close < dipLine && bouncing) {
        let spend = (cashLeft * POSITION_BPS) / 10_000n;
        const room = state.weightRoom(bar.symbol);
        if (spend > room) spend = room;
        if (spend > cashLeft) spend = cashLeft;
        if (spend >= MIN_NOTIONAL) {
          orders.push({ side: 'buy', symbol: bar.symbol, notional_quote_units: spend, max_slippage_bps: MAX_SLIPPAGE_BPS });
          cashLeft -= spend;
        }
      }
    }
    return orders;
  },
});
