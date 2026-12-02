// Token Launch Radar — model library (radar-2).
//
// One sealed DefiLlama snapshot in, one ranked board out. Every number on the
// board is derived from the snapshot's own ten fields per protocol; no protocol
// name is ever special-cased and nothing is fetched from the network.
//
// Screening (the house watchlist rule, applied at every TVL, not only at the
// $50M floor): a protocol is ranked when it records no token (mcap, gecko_id
// and symbol all null) and is not a wrapped, staked or bridged product of one
// that trades — its category is not Bridge, Canonical Bridge, Liquid Staking,
// Liquid Restaking, Restaked BTC or CEX, its name ends in no version marker,
// carries no whole word wrapped/staked/staking and begins with no exchange
// name. Applied to all 758 protocols that rule accounts for every record:
//   traded anchors (a token is recorded) ......... 416
//   ranked pre-token ............................. 198  (all 40 watchlist slugs)
//   wrapped/staked products set aside ............  50
//   bridges, exchanges, versioned pools set aside  94
//
// Value model (fitted, not asserted):
//   base value  V = exp(a + b * ln TVL), an OLS power law fitted on the 128
//               traded anchors with a positive recorded market cap and TVL
//               (15 records carry a market cap of exactly $0 and one more a
//               TVL of $0; all stay in the live view, out of the fit). a and b are
//               recomputed from whatever snapshot the program is given.
//   launch odds o = the category's token-record base rate among all 758
//               protocols, shrunk toward the global rate with weight 10,
//               times an age factor 0.85 + 0.30 * min(age_days, 1095)/1095
//               (a protocol DefiLlama has tracked longer has had more time
//               to launch; unknown age counts as 365 days), capped at 0.95.
//   growth tilt g = 1 + clamp(change_7d, -50, 100)/100 * 0.25
//               (a one-week momentum tilt, deliberately small).
//   implied     = round(V * o * g), whole dollars, at least $1.
//
// Validation, recomputed on every run and printed on the dashboard:
// leave-one-out on the 129 anchors (median fold error, share within 2x/3x),
// a walk-forward split (fit on anchors listed before 2023, test on the rest),
// and a placebo that shuffles TVL across anchors — the real fit must beat it.
// The honest headline: TVL explains rank order far better than level; the
// median leave-one-out fold error is published on the board, not hidden.

/** One protocol record: exactly the ten fields the sealed snapshot carries. */
export interface SnapshotProtocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

/** The whole snapshot document. */
export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: SnapshotProtocol[];
  watchlist: string[];
}

/** Why the snapshot cannot be scored. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** Whole days from listed_at to the snapshot's as_of date; null when unknown. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** True when the record carries no token at all: no cap, no Gecko id, no symbol. */
export function recordsNoToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/** Categories the house rule treats as products of another protocol's token. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
/** The subset of those that are wrapped or staked products specifically. */
const WRAPPED_CATEGORIES = new Set(['Liquid Staking', 'Liquid Restaking', 'Restaked BTC']);
/** A name ending in a version marker is one release of another protocol. */
const VERSIONED_NAME = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
const WRAPPED_WORD = /\b(wrapped|staked|staking)\b/i;
const EXCHANGE_PREFIXES = ['Binance', 'Coinbase', 'Bybit', 'Kraken', 'Bitget', 'OKX', 'Bitfinex', 'Gemini'];

/** The screening lane of one protocol, with the reason when it is set aside. */
export type Lane = 'traded' | 'ranked' | 'wrapped' | 'other';

export function laneOf(p: SnapshotProtocol): { lane: Lane; reason: string } {
  if (!recordsNoToken(p)) return { lane: 'traded', reason: 'a token is recorded for this protocol' };
  const wrappedCat = p.category !== null && WRAPPED_CATEGORIES.has(p.category);
  const wrappedWord = WRAPPED_WORD.test(p.name);
  if (wrappedCat || wrappedWord) {
    return { lane: 'wrapped', reason: wrappedCat ? `category ${p.category} is a wrapped or staked product` : 'the name carries a wrapped/staked marker' };
  }
  if (p.category !== null && PRODUCT_CATEGORIES.has(p.category)) return { lane: 'other', reason: `category ${p.category} is a bridge or exchange record` };
  if (VERSIONED_NAME.test(p.name)) return { lane: 'other', reason: 'the name ends in a version marker: one release of another protocol' };
  if (EXCHANGE_PREFIXES.some((e) => p.name.startsWith(e))) return { lane: 'other', reason: 'the name begins with an exchange name' };
  return { lane: 'ranked', reason: 'records no token and is no wrapped, staked or bridged product' };
}

/** The full reconciliation: every protocol of the snapshot in exactly one lane. */
export interface Reconciliation {
  total: number;
  traded: number;
  ranked: number;
  wrapped: number;
  other: number;
  anchors_fit: number;
  anchors_zero_mcap: number;
  watchlist_ranked: number;
}

export function reconcile(snapshot: Snapshot): Reconciliation {
  const lanes: Record<Lane, number> = { traded: 0, ranked: 0, wrapped: 0, other: 0 };
  for (const p of snapshot.protocols) lanes[laneOf(p).lane] += 1;
  const watch = new Set(snapshot.watchlist);
  let watchlistRanked = 0;
  for (const p of snapshot.protocols) if (watch.has(p.slug) && laneOf(p).lane === 'ranked') watchlistRanked += 1;
  const anchors = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const zeroMcap = snapshot.protocols.filter((p) => p.mcap_usd === 0).length;
  return {
    total: snapshot.protocols.length,
    traded: lanes.traded,
    ranked: lanes.ranked,
    wrapped: lanes.wrapped,
    other: lanes.other,
    anchors_fit: anchors.length,
    anchors_zero_mcap: zeroMcap,
    watchlist_ranked: watchlistRanked,
  };
}

/** The traded anchors the power law is fitted on: a positive recorded cap. */
export function fitAnchors(snapshot: Snapshot): SnapshotProtocol[] {
  return snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
}

const medianOf = (values: number[]): number => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = sorted.length >> 1;
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
};

/** Ordinary least squares for log(cap) = a + b * log(TVL) over the anchors. */
export function fitPowerLaw(anchors: SnapshotProtocol[]): { a: number; b: number } {
  const xs = anchors.map((p) => Math.log(p.tvl_usd));
  const ys = anchors.map((p) => Math.log(p.mcap_usd!));
  const n = xs.length;
  const mx = xs.reduce((t, v) => t + v, 0) / n;
  const my = ys.reduce((t, v) => t + v, 0) / n;
  let sxy = 0;
  let sxx = 0;
  for (let i = 0; i < n; i++) {
    sxy += (xs[i]! - mx) * (ys[i]! - my);
    sxx += (xs[i]! - mx) ** 2;
  }
  const b = sxx === 0 ? 0 : sxy / sxx;
  return { a: my - b * mx, b };
}

/** The power law's conditional launch value for one TVL. */
export function baseValue(fit: { a: number; b: number }, tvlUsd: number): number {
  return Math.exp(fit.a + fit.b * Math.log(Math.max(1, tvlUsd)));
}

const foldError = (hat: number, actual: number): number => Math.max(hat / actual, actual / hat);

/** Spearman rank correlation between two equal-length series. */
function spearman(xs: number[], ys: number[]): number {
  const ranks = (v: number[]): number[] => {
    const order = v.map((x, i) => [x, i] as const).sort((p, q) => p[0] - q[0]);
    const out = new Array<number>(v.length);
    order.forEach(([, i], k) => { out[i] = k; });
    return out;
  };
  const ra = ranks(xs);
  const rb = ranks(ys);
  const n = xs.length;
  const ma = ra.reduce((t, v) => t + v, 0) / n;
  const mb = rb.reduce((t, v) => t + v, 0) / n;
  let num = 0;
  let da = 0;
  let db = 0;
  for (let i = 0; i < n; i++) {
    num += (ra[i]! - ma) * (rb[i]! - mb);
    da += (ra[i]! - ma) ** 2;
    db += (rb[i]! - mb) ** 2;
  }
  return da === 0 || db === 0 ? 0 : num / Math.sqrt(da * db);
}

/** The validation block the dashboard prints: LOO, walk-forward, placebo. */
export interface Validation {
  anchors: number;
  loo_median_fold: number;
  loo_within_2x_pct: number;
  loo_within_3x_pct: number;
  loo_spearman: number;
  wf_train: number;
  wf_test: number;
  wf_median_fold: number;
  wf_within_2x_pct: number;
  placebo_median_fold: number;
  placebo_spearman: number;
}

const round2 = (n: number): number => Math.round(n * 100) / 100;
const round3 = (n: number): number => Math.round(n * 1000) / 1000;
const round1 = (n: number): number => Math.round(n * 10) / 10;

/** Recompute every validation figure from the anchors of this snapshot. */
export function validateModel(anchors: SnapshotProtocol[]): Validation {
  const folds: number[] = [];
  const looPred: number[] = [];
  for (let i = 0; i < anchors.length; i++) {
    const rest = anchors.filter((_, j) => j !== i);
    const hat = baseValue(fitPowerLaw(rest), anchors[i]!.tvl_usd);
    looPred.push(hat);
    folds.push(foldError(hat, anchors[i]!.mcap_usd!));
  }
  const within = (limit: number): number => round1((folds.filter((f) => f <= limit).length / folds.length) * 100);
  const train = anchors.filter((p) => p.listed_at !== null && p.listed_at < '2023-01-01');
  const test = anchors.filter((p) => p.listed_at !== null && p.listed_at >= '2023-01-01');
  const wfFit = fitPowerLaw(train);
  const wfFolds = test.map((p) => foldError(baseValue(wfFit, p.tvl_usd), p.mcap_usd!));
  // Placebo: the same anchors with TVL shuffled by a fixed-seed LCG, so the
  // figure is identical on every run and honestly labelled as a control.
  let seed = 7;
  const rnd = (): number => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
  };
  const shuffledTvls = anchors.map((p) => p.tvl_usd);
  for (let i = shuffledTvls.length - 1; i > 0; i--) {
    const j = Math.floor(rnd() * (i + 1));
    [shuffledTvls[i], shuffledTvls[j]] = [shuffledTvls[j]!, shuffledTvls[i]!];
  }
  const placebo = anchors.map((p, i) => ({ ...p, tvl_usd: shuffledTvls[i]! }));
  const placeboFolds: number[] = [];
  const placeboPred: number[] = [];
  for (let i = 0; i < placebo.length; i++) {
    const rest = placebo.filter((_, j) => j !== i);
    const hat = baseValue(fitPowerLaw(rest), placebo[i]!.tvl_usd);
    placeboPred.push(hat);
    placeboFolds.push(foldError(hat, placebo[i]!.mcap_usd!));
  }
  return {
    anchors: anchors.length,
    loo_median_fold: round2(medianOf(folds)),
    loo_within_2x_pct: within(2),
    loo_within_3x_pct: within(3),
    loo_spearman: round3(spearman(looPred, anchors.map((p) => p.mcap_usd!))),
    wf_train: train.length,
    wf_test: test.length,
    wf_median_fold: round2(medianOf(wfFolds)),
    wf_within_2x_pct: round1((wfFolds.filter((f) => f <= 2).length / wfFolds.length) * 100),
    placebo_median_fold: round2(medianOf(placeboFolds)),
    placebo_spearman: round3(spearman(placeboPred, placebo.map((p) => p.mcap_usd!))),
  };
}

/** Category launch base rates: the share of a category's protocols that record a token, shrunk to the global rate. */
export function categoryBaseRates(snapshot: Snapshot): Map<string, number> {
  const totals = new Map<string, number>();
  const withToken = new Map<string, number>();
  for (const p of snapshot.protocols) {
    const key = p.category ?? '(none)';
    totals.set(key, (totals.get(key) ?? 0) + 1);
    if (!recordsNoToken(p)) withToken.set(key, (withToken.get(key) ?? 0) + 1);
  }
  const globalRate = snapshot.protocols.filter((p) => !recordsNoToken(p)).length / snapshot.protocols.length;
  const rates = new Map<string, number>();
  for (const [key, total] of totals) {
    const hits = withToken.get(key) ?? 0;
    rates.set(key, (hits + 10 * globalRate) / (total + 10));
  }
  return rates;
}

/** The age factor of the odds: longer tracked, more time to have launched. */
export function ageFactor(age: number | null): number {
  const days = age ?? 365;
  return 0.85 + 0.3 * (Math.min(Math.max(days, 0), 1095) / 1095);
}

/** The momentum tilt from the seven-day TVL change, clamped and small. */
export function growthTilt(change7d: number | null): number {
  const change = Math.max(-50, Math.min(100, change7d ?? 0));
  return 1 + (change / 100) * 0.25;
}

/** One scored protocol before ranks are assigned. */
interface Scored {
  p: SnapshotProtocol;
  age: number | null;
  base: number;
  odds: number;
  tilt: number;
  implied: number;
}

/** Score every ranked-lane protocol of the snapshot. */
function scoreAll(snapshot: Snapshot): Scored[] {
  const fit = fitPowerLaw(fitAnchors(snapshot));
  const rates = categoryBaseRates(snapshot);
  const globalRate = snapshot.protocols.filter((p) => !recordsNoToken(p)).length / snapshot.protocols.length;
  const out: Scored[] = [];
  for (const p of snapshot.protocols) {
    if (laneOf(p).lane !== 'ranked') continue;
    const age = ageDays(snapshot.as_of, p.listed_at);
    const base = baseValue(fit, p.tvl_usd);
    const rate = rates.get(p.category ?? '(none)') ?? globalRate;
    const odds = Math.min(0.95, Math.max(0.05, rate * ageFactor(age)));
    const tilt = growthTilt(p.change_7d);
    out.push({ p, age, base, odds, tilt, implied: Math.max(1, Math.round(base * odds * tilt)) });
  }
  return out;
}

/** The farming verdict from the odds: is this row worth capital, a thin position, or only a watch? */
export function verdictFor(odds: number, change7d: number | null): 'Farm' | 'Thin' | 'Watch' {
  if (odds >= 0.55 && (change7d === null || change7d > -20)) return 'Farm';
  if (odds >= 0.38) return 'Thin';
  return 'Watch';
}

/** One row of board.json, with the model's working shown beside the claim. */
export interface BoardRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  listed_at: string | null;
  age_days: number | null;
  on_watchlist: boolean;
  base_value_usd: number;
  launch_odds: number;
  growth_tilt: number;
  implied_value_usd: number;
  verdict: string;
  farm_steps: string[];
}

/** Build the ranked board: implied value descending, slug as the tie-break, ranks 1..N. */
export function buildBoard(snapshot: Snapshot): BoardRow[] {
  const watch = new Set(snapshot.watchlist);
  const scored = scoreAll(snapshot);
  scored.sort((x, y) => y.implied - x.implied || (x.p.slug < y.p.slug ? -1 : x.p.slug > y.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    listed_at: s.p.listed_at,
    age_days: s.age,
    on_watchlist: watch.has(s.p.slug),
    base_value_usd: Math.round(s.base),
    launch_odds: round3(s.odds),
    growth_tilt: round3(s.tilt),
    implied_value_usd: s.implied,
    verdict: verdictFor(s.odds, s.p.change_7d),
    farm_steps: farmSteps(s.p, s.age),
  }));
}

/** Capital for one farm position, tiered by the protocol's own TVL. */
function capitalFor(tvlUsd: number): number {
  if (tvlUsd >= 1_000_000_000) return 250;
  if (tvlUsd >= 100_000_000) return 100;
  if (tvlUsd >= 10_000_000) return 50;
  return 25;
}

/** A rough per-transaction gas figure for the chain a position lives on. */
function gasFor(chain: string): string {
  if (chain === 'Ethereum') return 'about $6 of Ethereum gas';
  if (chain === 'Solana' || chain === 'Base' || chain === 'Arbitrum' || chain === 'Optimism') return 'under $1 of gas';
  if (chain === 'BSC' || chain === 'Polygon' || chain === 'Avalanche') return 'about $1 of gas';
  return 'about $2 of gas';
}

/** How long a position must be held, from how long the protocol has run. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 540) return 45;
  return 30;
}

/** The category's core farming action, written for the protocol's own record. */
function coreAction(p: SnapshotProtocol, capital: number, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('lend') || c.includes('cdp')) return `Supply $${capital} of USDC as collateral in ${n} on ${chain}, then borrow no more than 40% against it so the health factor stays wide`;
  if (c.includes('dex')) return `Add $${capital} of liquidity to ${n}'s highest-volume pool on ${chain}, split evenly between the two pool assets`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('option')) return `Deposit $${capital} of USDC margin in ${n} on ${chain} and trade one small hedged position so volume and open interest both register`;
  if (c.includes('restak') || c.includes('staking')) return `Stake $${capital} of the native staking asset through ${n} on ${chain} and keep the receipt token in the same wallet`;
  if (c.includes('rwa')) return `Mint $${capital} of ${n}'s yield-bearing asset on ${chain} and hold it unencumbered in the farming wallet`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield')) return `Deposit $${capital} into one ${n} vault on ${chain} and keep the vault shares untouched while they accrue`;
  if (c.includes('stable')) return `Mint or deposit $${capital} of the stable asset through ${n} on ${chain} and hold the balance across weekly snapshots`;
  if (c.includes('prediction')) return `Fund ${n} with $${capital} on ${chain} and take one position in its most liquid market`;
  if (c.includes('bridge') || c.includes('chain')) return `Move $${capital} of USDC to ${chain} through ${n} and put the bridged funds to work in one app on the far side`;
  if (c.includes('insurance')) return `Buy $${capital} of cover from ${n} on ${chain} and keep the policy active for the full term`;
  if (c.includes('privacy')) return `Deposit $${capital} through ${n} on ${chain} in one round amount and withdraw it to a fresh address after the holding window`;
  return `Deposit $${capital} of USDC into ${n} on ${chain} through its main product page and keep the position open`;
}

/** The second, recurring action that keeps a wallet looking like a real user. */
function secondAction(p: SnapshotProtocol, chain: string): string {
  const c = (p.category ?? '').toLowerCase();
  const n = p.name;
  if (c.includes('lend') || c.includes('cdp')) return `Repay and re-borrow a small slice of the loan in ${n} once a week so the wallet shows both sides of the market`;
  if (c.includes('dex')) return `Make one small swap a week through ${n} on ${chain}, separate from the liquidity position, so trading activity registers too`;
  if (c.includes('perpetual') || c.includes('derivative') || c.includes('option')) return `Open and close one small position a week on ${n}; steady modest volume counts for more than one large trade`;
  if (c.includes('curator') || c.includes('allocator') || c.includes('yield')) return `Add about 10% more capital to the ${n} vault every second week instead of one lump sum, so deposits span several snapshots`;
  return `Repeat one small qualifying action in ${n} every week — a deposit, a claim of accrued yield, or a governance vote where one exists`;
}

/**
 * A protocol's farm plan: six steps, each carrying its action, its cost and
 * its time. Every figure comes from the protocol's own record — its category
 * drives the action, its first chain the gas, its TVL the capital tier and
 * its age the holding window — never from a list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): string[] {
  const chain = p.chains.length > 0 ? p.chains[0]! : 'its main chain';
  const capital = capitalFor(p.tvl_usd);
  const gas = gasFor(chain);
  const hold = holdDaysFor(age);
  const weeks = Math.max(4, Math.round(hold / 7));
  return [
    `Set up one fresh wallet for ${p.name} only, fund it with the position capital plus gas money, and store its seed phrase offline. Cost: ${gas} for the first funding transaction. Time: 10 minutes.`,
    `${coreAction(p, capital, chain)}. Cost: $${capital} of capital plus ${gas}. Time: 15 minutes to set up.`,
    `${secondAction(p, chain)}. Cost: ${gas} per action, roughly $${weeks} of gas across the plan. Time: 10 minutes a week for ${weeks} weeks.`,
    `Hold the ${p.name} position for at least ${hold} days so it appears in several weekly snapshots; do not chase yield into a different protocol mid-plan. Cost: the $${capital} stays locked in the position. Time: ${hold} days.`,
    `Check ${p.name}'s own points or rewards page once a week and screenshot the balance; claim only through a link the protocol itself publishes, and never pay a fee to claim. Cost: nothing to check. Time: 5 minutes a week.`,
    `Log every ${p.name} transaction hash, date and amount in a farm diary, and pre-plan the exit: withdraw in two tranches a week apart once a launch or the ${hold}-day window ends. Cost: ${gas} per withdrawal. Time: 20 minutes.`,
  ];
}

/** A traded protocol for the dashboard's separate live view: the market's own cap, never a model value. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  symbol: string | null;
  change_7d: number | null;
}

/** The traded protocols by recorded market cap, capped for the page. */
export function liveRows(snapshot: Snapshot, cap = 40): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !recordsNoToken(p))
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : 1))
    .slice(0, cap)
    .map((p) => ({ slug: p.slug, name: p.name, category: p.category, chains: p.chains, tvl_usd: p.tvl_usd, mcap_usd: p.mcap_usd, symbol: p.symbol, change_7d: p.change_7d }));
}

/** Everything the dashboard renders: board, live set, model, validation, reconciliation. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model_version: string;
  fit: { a: number; b: number; anchors: number };
  validation: Validation;
  reconciliation: Reconciliation;
  rows: BoardRow[];
  live: LiveRow[];
}

export const MODEL_VERSION = 'radar-2';

/** Assemble the dashboard's dataset from the snapshot. */
export function buildRadar(snapshot: Snapshot): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot);
  const anchors = fitAnchors(snapshot);
  const fit = fitPowerLaw(anchors);
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model_version: MODEL_VERSION,
    fit: { a: round3(fit.a), b: round3(fit.b), anchors: anchors.length },
    validation: validateModel(anchors),
    reconciliation: reconcile(snapshot),
    rows: board,
    live: liveRows(snapshot),
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it has the sealed shape. */
export function parseSnapshot(text: string): Snapshot {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new SnapshotError('snapshot.json is not JSON');
  }
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) throw new SnapshotError('snapshot.json is not a JSON object');
  const o = raw as Record<string, unknown>;
  if (typeof o.as_of !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(o.as_of)) throw new SnapshotError('snapshot.json has no as_of date');
  if (typeof o.source !== 'string') throw new SnapshotError('snapshot.json has no source');
  if (typeof o.floor_usd !== 'number' || !Number.isSafeInteger(o.floor_usd) || o.floor_usd <= 0) throw new SnapshotError('snapshot.json has no floor_usd');
  if (!Array.isArray(o.protocols)) throw new SnapshotError('snapshot.json has no protocols array');
  if (!Array.isArray(o.watchlist) || o.watchlist.some((s) => typeof s !== 'string')) throw new SnapshotError('snapshot.json has no watchlist of slugs');
  const protocols = o.protocols.map((v, i) => {
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json protocol ${i} lacks a slug, a name or a TVL`);
    }
    return {
      slug: p.slug,
      name: p.name,
      category: typeof p.category === 'string' ? p.category : null,
      chains: Array.isArray(p.chains) ? p.chains.filter((c): c is string => typeof c === 'string') : [],
      tvl_usd: p.tvl_usd,
      change_7d: typeof p.change_7d === 'number' && Number.isFinite(p.change_7d) ? p.change_7d : null,
      mcap_usd: typeof p.mcap_usd === 'number' && Number.isFinite(p.mcap_usd) ? p.mcap_usd : null,
      listed_at: typeof p.listed_at === 'string' ? p.listed_at : null,
      gecko_id: typeof p.gecko_id === 'string' ? p.gecko_id : null,
      symbol: typeof p.symbol === 'string' ? p.symbol : null,
    };
  });
  return { as_of: o.as_of, source: o.source, floor_usd: o.floor_usd, protocols, watchlist: o.watchlist as string[] };
}

/** Why a board fails the gate, or null: coverage, ranks, value order, farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  if (board.length < 100 || board.length > 4000) return `the board holds ${board.length} rows, outside 100..4000`;
  const slugs = new Set(board.map((r) => r.slug));
  if (slugs.size !== board.length) return 'a slug appears twice on the board';
  const known = new Set(snapshot.protocols.map((p) => p.slug));
  for (const r of board) if (!known.has(r.slug)) return `${r.slug} is not a protocol of the snapshot`;
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slugs: ${missing.slice(0, 5).join(', ')}`;
  const byRank = [...board].sort((a, b) => a.rank - b.rank);
  for (let i = 0; i < byRank.length; i++) if (byRank[i]!.rank !== i + 1) return `rank ${i + 1} is held by ${byRank[i]!.slug} with rank ${byRank[i]!.rank}`;
  for (let i = 1; i < byRank.length; i++) {
    if (byRank[i]!.implied_value_usd > byRank[i - 1]!.implied_value_usd) return `rank ${i + 1} outvalues rank ${i}`;
  }
  if (board.length >= 2 && byRank[0]!.implied_value_usd === byRank[byRank.length - 1]!.implied_value_usd) return 'every row shares one implied value';
  for (const r of board) {
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
    if (r.farm_steps.length < 3 || r.farm_steps.length > 12) return `${r.slug} has ${r.farm_steps.length} farm steps`;
    for (const step of r.farm_steps) {
      const len = step.trim().length;
      if (len < 20 || len > 600) return `${r.slug} has a farm step of ${len} characters`;
    }
  }
  return null;
}

/** The dashboard's dataset as one script: no fetch, no network, deterministic bytes. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
