// The token radar's model: one snapshot of the protocol universe in, one ranked board out.
//
// The board covers every slug in the snapshot's watchlist (the floor, never a ceiling) and adds the
// pre-token protocols below that floor which pass the same product filter the watchlist itself uses:
// the early rows the radar exists to find. A protocol is pre-token when its record carries no token
// (no market cap, no CoinGecko id, no symbol). Protocols whose token already trades are kept apart
// and shown at the market's own values, never mixed into the ranked board.
//
// Implied value follows only from the snapshot's own figures. The anchor is what the market already
// pays for a dollar of TVL in the same line of business:
//
//   peers(cat)   = tokenised protocols in the category with a market cap and a TVL
//   multiple     = median(mcap / tvl over peers(cat)), when the category has at least PEER_MIN
//                  peers, else the median over every tokenised protocol in the snapshot;
//                  the multiple is clamped to [MULT_MIN, MULT_MAX] either way
//   growthMult   = 1 + clamp(change_7d, GROWTH_FLOOR, GROWTH_CAP) / 100 x GROWTH_WEIGHT
//   ageMult      = AGE_FLOOR + min(age_days, AGE_DAYS) / AGE_DAYS x AGE_RANGE
//   reachMult    = 1 + REACH_PER_CHAIN x min(chains - 1, REACH_MAX_CHAINS)
//   implied      = max(1, round(tvl_usd x multiple x growthMult x ageMult x reachMult))
//
// No protocol name is ever special-cased: the same function scores every row, and the dashboard
// states these constants and recomputes every row from them.

/** The snapshot's protocol entry: exactly the ten fields the sealed input carries. */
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

/** The model's constants, as the dashboard states them. */
export interface ModelConstants {
  peer_min: number;
  mult_min: number;
  mult_max: number;
  growth_weight: number;
  growth_floor: number;
  growth_cap: number;
  age_floor: number;
  age_range: number;
  age_days: number;
  unknown_age_days: number;
  reach_per_chain: number;
  reach_max_chains: number;
}

export const MODEL: ModelConstants = {
  peer_min: 3,
  mult_min: 0.02,
  mult_max: 3,
  growth_weight: 0.3,
  growth_floor: -50,
  growth_cap: 100,
  age_floor: 0.8,
  age_range: 0.4,
  age_days: 1460,
  unknown_age_days: 365,
  reach_per_chain: 0.03,
  reach_max_chains: 4,
};

/** The model's version label: the dashboard names it. */
export const MODEL_VERSION = 'peer-multiple-2';

/** How many pre-token protocols below the watchlist floor the early radar carries at most, by TVL. */
export const EARLY_ROWS = 400;

/** How many live-token protocols the Live token view carries, by market cap. */
export const LIVE_ROWS = 24;

/** One category's peer multiple: the multiple used and how many tokenised peers stand behind it. */
export interface PeerMultiple {
  multiple: number;
  peers: number;
}

/** A farm step: the action, what it costs, and how long it takes. */
export interface FarmStep {
  text: string;
  cost: string;
  time: string;
}

/** The model's per-row breakdown, carried on board.json so the arithmetic is auditable. */
export interface RowModel {
  peer_multiple: number;
  peer_count: number;
  growth_pct: number;
  growth_multiplier: number;
  age_multiplier: number;
  reach_multiplier: number;
  age_days: number | null;
}

/** One row of board.json: the ranked board's row. */
export interface BoardRow {
  rank: number;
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
  token_status: 'pre-token';
  watchlist: boolean;
  age_days: number | null;
  implied_value_usd: number;
  model: RowModel;
  farm_steps: string[];
}

/** The dashboard's compact view of one row. */
export interface RadarRow {
  rank: number;
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  age_days: number | null;
  watchlist: boolean;
  implied_value_usd: number;
  peer_multiple: number;
  peer_count: number;
  growth_multiplier: number;
  age_multiplier: number;
  reach_multiplier: number;
}

/** A live-token protocol: it already trades, so the board shows the market's own value, not a model's. */
export interface LiveRow {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  mcap_usd: number | null;
  change_7d: number | null;
}

/** Everything the dashboard needs: the board, the live set, the peer multiples and the model it runs. */
export interface RadarData {
  as_of: string;
  source: string;
  floor_usd: number;
  model: ModelConstants;
  model_version: string;
  watchlist_size: number;
  board_size: number;
  early_size: number;
  live_size: number;
  global_multiple: number;
  global_peers: number;
  multiples: Record<string, PeerMultiple>;
  rows: RadarRow[];
  live: LiveRow[];
}

/** Why the snapshot is not one this model can score. */
export class SnapshotError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SnapshotError';
  }
}

const DAY_MS = 86_400_000;

/** A finite number, else `fallback`. */
function finite(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** A whole day count from `from` to `to`, clamped at zero; null when either date is absent or bad. */
export function ageDays(asOf: string, listedAt: string | null): number | null {
  if (listedAt === null) return null;
  const a = Date.parse(`${asOf}T00:00:00Z`);
  const b = Date.parse(`${listedAt}T00:00:00Z`);
  if (!Number.isFinite(a) || !Number.isFinite(b)) return null;
  return Math.max(0, Math.floor((a - b) / DAY_MS));
}

/** The median of a non-empty list. */
function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

const clampMult = (n: number, model: ModelConstants): number => Math.min(model.mult_max, Math.max(model.mult_min, n));

/**
 * The peer multiples: for every category, the median market-cap-to-TVL ratio of the tokenised
 * protocols in it, plus the snapshot-wide median every thin category falls back to. Computed from
 * the snapshot at run time: a category's multiple is only used when at least PEER_MIN tokenised
 * peers carry both a market cap and a TVL.
 */
export function peerMultiples(snapshot: Snapshot, model: ModelConstants = MODEL): { byCategory: Map<string, PeerMultiple>; global: PeerMultiple } {
  const ratios = new Map<string, number[]>();
  const all: number[] = [];
  for (const p of snapshot.protocols) {
    if (isPreToken(p) || p.mcap_usd === null || p.mcap_usd <= 0 || p.tvl_usd <= 0) continue;
    const ratio = p.mcap_usd / p.tvl_usd;
    all.push(ratio);
    const key = p.category ?? '';
    const list = ratios.get(key);
    if (list === undefined) ratios.set(key, [ratio]);
    else list.push(ratio);
  }
  // Multiples are rounded to 4 places before any row is scored: the dashboard publishes these exact
  // figures and recomputes each row from them, so the page and board.json agree to the dollar.
  const global: PeerMultiple = { multiple: round4(clampMult(all.length > 0 ? median(all) : 1, model)), peers: all.length };
  const byCategory = new Map<string, PeerMultiple>();
  for (const [key, list] of ratios) {
    byCategory.set(key, list.length >= model.peer_min ? { multiple: round4(clampMult(median(list), model)), peers: list.length } : { multiple: global.multiple, peers: list.length });
  }
  return { byCategory, global };
}

/** The multiple one protocol is scored with: its category's, or the snapshot-wide fallback. */
function multipleFor(p: SnapshotProtocol, peers: { byCategory: Map<string, PeerMultiple>; global: PeerMultiple }): PeerMultiple {
  return peers.byCategory.get(p.category ?? '') ?? peers.global;
}

/** The multipliers and the implied value one protocol gets under `model`. */
export function impliedValue(
  protocol: SnapshotProtocol,
  asOf: string,
  model: ModelConstants,
  peers: { byCategory: Map<string, PeerMultiple>; global: PeerMultiple },
): { implied: number; growthPct: number; growthMult: number; ageMult: number; reachMult: number; age: number | null; peer: PeerMultiple } {
  const age = ageDays(asOf, protocol.listed_at);
  const peer = multipleFor(protocol, peers);
  const growthPct = Math.min(model.growth_cap, Math.max(model.growth_floor, finite(protocol.change_7d, 0)));
  const growthMult = 1 + (growthPct / 100) * model.growth_weight;
  const ageForModel = age ?? model.unknown_age_days;
  const ageMult = model.age_floor + (Math.min(Math.max(ageForModel, 0), model.age_days) / model.age_days) * model.age_range;
  const reachMult = 1 + model.reach_per_chain * Math.min(Math.max(protocol.chains.length - 1, 0), model.reach_max_chains);
  const implied = Math.max(1, Math.round(protocol.tvl_usd * peer.multiple * growthMult * ageMult * reachMult));
  return { implied, growthPct, growthMult, ageMult, reachMult, age, peer };
}

/** DefiLlama's version-marker rule: a name ending in a release is a pool of another protocol. */
const VERSIONED = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;

/** Categories that are a wrapped, staked or bridged product of another protocol, or an exchange. */
const PRODUCT_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);

/** A whole word that marks a wrapped or staked product of a token that already trades. */
const PRODUCT_WORD = /\b(wrapped|staked|staking)\b/i;

/** Names that begin with an exchange's name. */
const EXCHANGE_NAME = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)\b/;

/** Whether a protocol records no token at all. */
export function isPreToken(p: SnapshotProtocol): boolean {
  return p.mcap_usd === null && p.gecko_id === null && p.symbol === null;
}

/**
 * Whether a pre-token protocol is a launch candidate in its own right, by the watchlist's own
 * product filter: not a versioned pool, not a wrapped, staked or bridged product, not an exchange.
 */
export function isLaunchCandidate(p: SnapshotProtocol): boolean {
  return (
    isPreToken(p) &&
    !PRODUCT_CATEGORIES.has(p.category ?? '') &&
    !VERSIONED.test(p.name) &&
    !PRODUCT_WORD.test(p.name) &&
    !EXCHANGE_NAME.test(p.name)
  );
}

/** The snapshot's protocol by slug. */
function bySlug(protocols: SnapshotProtocol[]): Map<string, SnapshotProtocol> {
  return new Map(protocols.map((p) => [p.slug, p]));
}

/** The protocols the board ranks, strongest first, with ranks 1..n. */
export function buildBoard(snapshot: Snapshot, model: ModelConstants = MODEL): BoardRow[] {
  const index = bySlug(snapshot.protocols);
  const watchlist = new Set(snapshot.watchlist);
  const chosen = new Map<string, SnapshotProtocol>();
  // The watchlist is the floor: every slug, even one the snapshot no longer carries (it cannot, but
  // the board's coverage is the gate's row and is never gambled on a missing record).
  for (const slug of snapshot.watchlist) {
    const p = index.get(slug);
    if (p !== undefined) chosen.set(slug, p);
  }
  // The early radar: pre-token launch candidates below the watchlist floor, by TVL, capped. Never a
  // replacement for a watchlist row: a chosen protocol stays chosen.
  const early = snapshot.protocols
    .filter((p) => !chosen.has(p.slug) && isLaunchCandidate(p) && p.tvl_usd < snapshot.floor_usd)
    .sort((a, b) => b.tvl_usd - a.tvl_usd || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0))
    .slice(0, EARLY_ROWS);
  for (const p of early) chosen.set(p.slug, p);

  const peers = peerMultiples(snapshot, model);
  const scored = [...chosen.values()].map((p) => ({ p, ...impliedValue(p, snapshot.as_of, model, peers) }));
  scored.sort((a, b) => b.implied - a.implied || (a.p.slug < b.p.slug ? -1 : a.p.slug > b.p.slug ? 1 : 0));
  return scored.map((s, i) => ({
    rank: i + 1,
    slug: s.p.slug,
    name: s.p.name,
    category: s.p.category,
    chains: s.p.chains,
    tvl_usd: s.p.tvl_usd,
    change_7d: s.p.change_7d,
    mcap_usd: s.p.mcap_usd,
    listed_at: s.p.listed_at,
    gecko_id: s.p.gecko_id,
    symbol: s.p.symbol,
    token_status: 'pre-token' as const,
    watchlist: watchlist.has(s.p.slug),
    age_days: s.age,
    implied_value_usd: s.implied,
    model: {
      peer_multiple: round4(s.peer.multiple),
      peer_count: s.peer.peers,
      growth_pct: s.growthPct,
      growth_multiplier: round4(s.growthMult),
      age_multiplier: round4(s.ageMult),
      reach_multiplier: round4(s.reachMult),
      age_days: s.age,
    },
    farm_steps: farmSteps(s.p, s.age).map(stepText),
  }));
}

const round4 = (n: number): number => Math.round(n * 1e4) / 1e4;

/** A step as one string: its action, then its cost and time, within the gate's 20..600 characters. */
export function stepText(step: FarmStep): string {
  let s = `${step.text} Cost: ${step.cost}. Time: ${step.time}.`;
  if (s.length > 600) s = `${s.slice(0, 596)}...`;
  if (s.length < 20) s = `${s} Hold the position and check the protocol's own page.`;
  return s;
}

/** The first chain a protocol names, or a neutral phrase. */
function chainOf(p: SnapshotProtocol): string {
  return p.chains.length > 0 ? p.chains[0]! : 'its main chain';
}

/** A typical network fee for one transaction on a chain, in dollars: the plan's stated cost basis. */
const GAS_USD: Record<string, number> = {
  Ethereum: 4, Solana: 0.02, Base: 0.06, 'Arbitrum One': 0.15, Arbitrum: 0.15, Optimism: 0.08,
  'OP Mainnet': 0.08, 'BNB Chain': 0.1, Polygon: 0.01, Avalanche: 0.25, Gnosis: 0.01,
  'zkSync Era': 0.1, Linea: 0.08, Scroll: 0.08, Mantle: 0.05, Blast: 0.05, Sui: 0.01,
  Aptos: 0.01, Near: 0.01, Tron: 0.3, Bitcoin: 1.5, Fantom: 0.05, Sonic: 0.01, Berachain: 0.02,
  Monad: 0.01, Hyperliquid: 0.02, Starknet: 0.05, Taiko: 0.05, Mode: 0.03, Zora: 0.02,
};

/** The gas cost of one transaction on one named chain, as a phrase. */
function gasForChain(chain: string): string {
  const g = GAS_USD[chain] ?? 0.5;
  return g < 0.1 ? `under $0.10 of network fees` : `about $${g.toFixed(2)} of network fees`;
}

/** The gas cost of one transaction on the protocol's first chain, as a phrase. */
function gasPhrase(p: SnapshotProtocol): string {
  return gasForChain(chainOf(p));
}

/** How much capital one farm position needs, from the protocol's own TVL. */
function capitalFor(p: SnapshotProtocol): number {
  if (p.tvl_usd >= 1_000_000_000) return 500;
  if (p.tvl_usd >= 250_000_000) return 250;
  if (p.tvl_usd >= 50_000_000) return 150;
  if (p.tvl_usd >= 10_000_000) return 75;
  return 40;
}

/** How long to hold, from the protocol's age: younger protocols get a longer qualifying window. */
function holdDaysFor(age: number | null): number {
  if (age === null) return 45;
  if (age < 180) return 60;
  if (age < 365) return 45;
  return 30;
}

/** The playbook a category farms by: the two core actions and the weekly cadence. */
interface Playbook {
  open: (p: SnapshotProtocol, capital: number, chain: string) => string;
  second: (p: SnapshotProtocol, capital: number, chain: string) => string;
  weekly: (p: SnapshotProtocol, chain: string) => string;
}

const PLAYBOOKS: { match: (category: string) => boolean; book: Playbook }[] = [
  {
    match: (c) => c === 'Dexs',
    book: {
      open: (p, k, ch) => `Swap $${Math.round(k / 2)} of USDC into the main pair on ${p.name} (${ch}) and back, so the wallet records real trading volume.`,
      second: (p, k, ch) => `Add $${k} of liquidity to ${p.name}'s highest-volume pool on ${ch} and keep the LP position open.`,
      weekly: (p) => `Make two or three swaps a week on ${p.name} and rebalance the LP position when it drifts out of range.`,
    },
  },
  {
    match: (c) => c.includes('Derivatives') || c.includes('Options') || c === 'Synthetics',
    book: {
      open: (p, k, ch) => `Deposit $${k} of USDC as margin on ${p.name} (${ch}) and open one small position you can hold overnight.`,
      second: (p, k, ch) => `Stake $${Math.round(k / 2)} into ${p.name}'s counterparty or insurance vault on ${ch}, the side of the book that usually earns points.`,
      weekly: (p) => `Trade two small positions a week on ${p.name} and roll the vault stake rather than withdrawing it.`,
    },
  },
  {
    match: (c) => c.includes('Lending') || c.includes('CDP') || c.includes('Collateral') || c === 'Uncollateralized Lending',
    book: {
      open: (p, k, ch) => `Supply $${k} of USDC to ${p.name} on ${ch} as collateral and leave it supplied.`,
      second: (p, k, ch) => `Borrow about 40% against the position on ${p.name}, redeposit the borrowed asset once, and keep the health factor above 1.6.`,
      weekly: (p) => `Check the position on ${p.name} weekly, top up collateral if the health factor slides, and vote in any governance poll.`,
    },
  },
  {
    match: (c) => c.includes('Curator') || c.includes('Allocator'),
    book: {
      open: (p, k, ch) => `Deposit $${k} of USDC into a ${p.name} curated vault on ${ch} and keep the vault shares in the wallet.`,
      second: (p, k, ch) => `Split a second $${Math.round(k / 2)} into a different ${p.name} vault on ${ch} so the wallet shows use of more than one strategy.`,
      weekly: (p) => `Review the vault allocations on ${p.name} weekly and move funds only when a vault's strategy changes.`,
    },
  },
  {
    match: (c) => c === 'Basis Trading',
    book: {
      open: (p, k, ch) => `Deposit $${k} of USDC into ${p.name}'s basis vault on ${ch} and hold the vault token it issues.`,
      second: (p, k, ch) => `Add $${Math.round(k / 2)} more on a second deposit day, so the wallet's history spans more than one weekly snapshot.`,
      weekly: (p) => `Check ${p.name}'s funding-rate report weekly and leave the position untouched while the basis stays positive.`,
    },
  },
  {
    match: (c) => c.includes('Yield') || c === 'Leveraged Farming' || c === 'Farm' || c === 'Liquidity Manager',
    book: {
      open: (p, k, ch) => `Deposit $${k} of USDC into ${p.name}'s main vault on ${ch} and keep the receipt shares.`,
      second: (p, k, ch) => `Stake the vault shares in ${p.name}'s gauge or locker on ${ch} when one is offered, rather than leaving them idle.`,
      weekly: (p) => `Harvest or compound the vault yield on ${p.name} once a week and leave the principal in place.`,
    },
  },
  {
    match: (c) => c === 'RWA',
    book: {
      open: (p, k, ch) => `Complete ${p.name}'s onboarding on ${ch} and mint $${k} of its yield-bearing asset.`,
      second: (p, k, ch) => `Hold the minted asset in the same wallet and make one small transfer or top-up of $${Math.round(k / 4)} in the second month.`,
      weekly: (p) => `Check ${p.name}'s attestation or reserve page weekly and keep the position through each reporting date.`,
    },
  },
  {
    match: (c) => c.includes('Stablecoin') || c.includes('Stables') || c === 'Reserve Currency',
    book: {
      open: (p, k, ch) => `Mint or deposit $${k} of the stable asset through ${p.name} on ${ch} and hold it in the wallet.`,
      second: (p, k, ch) => `Provide $${Math.round(k / 2)} of the stable asset to ${p.name}'s main liquidity pool on ${ch}.`,
      weekly: (p) => `Make one small mint, redeem or pool action on ${p.name} each week so the wallet stays active.`,
    },
  },
  {
    match: (c) => c.includes('Staking') || c.includes('Restaking') || c.includes('BTC'),
    book: {
      open: (p, k, ch) => `Stake $${k} of the chain's staking asset through ${p.name} on ${ch} and keep the receipt token.`,
      second: (p, k, ch) => `Use the receipt token once in a ${p.name} partner market on ${ch} (a lend or a pool) instead of leaving it idle.`,
      weekly: (p) => `Check ${p.name}'s points or rewards page weekly and restake any rewards it credits.`,
    },
  },
  {
    match: (c) => c === 'Chain',
    book: {
      open: (p, k, ch) => `Bridge $${k} of USDC to ${p.name} and make the wallet's first transactions there: a swap and a transfer.`,
      second: (p, k, ch) => `Use two native apps on ${p.name} (a DEX and a lending market) with $${Math.round(k / 2)} so the wallet is active beyond the bridge.`,
      weekly: (p) => `Transact on ${p.name} twice a week and keep a small balance there rather than bridging everything back.`,
    },
  },
  {
    match: (c) => c === 'Payments' || c === 'Crypto Card Issuer',
    book: {
      open: (p, k, ch) => `Open a ${p.name} account, complete its verification, and load $${k} onto it.`,
      second: (p, k, ch) => `Make three ordinary payments through ${p.name} in the first month, spread across different weeks.`,
      weekly: (p) => `Route one routine payment a week through ${p.name} and keep the account balance above $${Math.round(capitalFor(p) / 4)}.`,
    },
  },
  {
    match: (c) => c === 'Insurance',
    book: {
      open: (p, k, ch) => `Buy $${k} of cover from ${p.name} on ${ch} for a position you actually hold, and keep the policy to expiry.`,
      second: (p, k, ch) => `Stake $${Math.round(k / 2)} into ${p.name}'s underwriting pool on ${ch} if it accepts outside capital.`,
      weekly: (p) => `Check the cover and the pool position on ${p.name} weekly; renew the policy before it lapses.`,
    },
  },
];

/** The generic playbook for a category with none of its own. */
const GENERIC: Playbook = {
  open: (p, k, ch) => `Deposit $${k} of USDC into ${p.name} on ${ch} through its own app and keep the position open.`,
  second: (p, k, ch) => `Make a second, smaller deposit of $${Math.round(k / 2)} on ${p.name} two weeks later, so the wallet's history is not a single day.`,
  weekly: (p) => `Make one qualifying action a week on ${p.name}: a deposit, a withdrawal of yield only, or a governance vote.`,
};

/** The playbook for one protocol's category. */
function playbookFor(p: SnapshotProtocol): Playbook {
  const c = p.category ?? '';
  for (const entry of PLAYBOOKS) if (entry.match(c)) return entry.book;
  return GENERIC;
}

/**
 * A protocol's farm plan: six steps, each an action with a cost and a time. The plan is derived from
 * the protocol's own record (category, chains, TVL, age), never from a hand-written list of names.
 */
export function farmSteps(p: SnapshotProtocol, age: number | null): FarmStep[] {
  const chain = chainOf(p);
  const capital = capitalFor(p);
  const hold = holdDaysFor(age);
  const gas = gasPhrase(p);
  const book = playbookFor(p);
  const multi = p.chains.length > 1 ? p.chains[1]! : null;
  return [
    {
      text: `Use a fresh wallet that holds only the funds you plan to farm with, and keep its seed phrase offline.`,
      cost: 'no fee to create, and never share the phrase',
      time: '5 minutes',
    },
    {
      text: book.open(p, capital, chain),
      cost: `$${capital} of capital and ${gas}`,
      time: '15 minutes to set up',
    },
    {
      text: book.second(p, capital, chain),
      cost: `$${Math.round(capital / 2)} of capital and ${gas}`,
      time: '15 minutes',
    },
    {
      text: multi !== null
        ? `Repeat the main position on ${multi}, ${p.name}'s second chain, with $${Math.round(capital / 2)}, so the wallet is active on more than one network.`
        : book.weekly(p, chain),
      cost: multi !== null ? `$${Math.round(capital / 2)} of capital and ${gasForChain(multi)}` : `$${Math.round(capital / 2)} of capital and ${gas}`,
      time: '20 minutes',
    },
    {
      text: `Hold the position for at least ${hold} days so the activity is counted in more than one snapshot, then open ${p.name}'s own points or rewards page and claim only from the link it publishes.`,
      cost: `the $${capital} stays in the position, and never pay anyone to claim`,
      time: `${hold} days, then 10 minutes to check`,
    },
    {
      text: `Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it cleanly.`,
      cost: 'nothing but the log',
      time: '5 minutes',
    },
  ];
}

/** The live-token protocols, by market cap, for the dashboard's Live token view. */
export function liveRows(snapshot: Snapshot): LiveRow[] {
  return snapshot.protocols
    .filter((p) => !isPreToken(p) && p.category !== 'CEX')
    .sort((a, b) => (b.mcap_usd ?? 0) - (a.mcap_usd ?? 0) || b.tvl_usd - a.tvl_usd)
    .slice(0, LIVE_ROWS)
    .map((p) => ({
      slug: p.slug,
      name: p.name,
      category: p.category,
      chains: p.chains,
      tvl_usd: p.tvl_usd,
      mcap_usd: p.mcap_usd,
      change_7d: p.change_7d,
    }));
}

/** A board row's compact form for data.js. */
export function radarRow(row: BoardRow): RadarRow {
  return {
    rank: row.rank,
    slug: row.slug,
    name: row.name,
    category: row.category,
    chains: row.chains,
    tvl_usd: row.tvl_usd,
    change_7d: row.change_7d,
    mcap_usd: row.mcap_usd,
    listed_at: row.listed_at,
    age_days: row.age_days,
    watchlist: row.watchlist,
    implied_value_usd: row.implied_value_usd,
    peer_multiple: row.model.peer_multiple,
    peer_count: row.model.peer_count,
    growth_multiplier: row.model.growth_multiplier,
    age_multiplier: row.model.age_multiplier,
    reach_multiplier: row.model.reach_multiplier,
  };
}

/** Everything the dashboard renders, from the snapshot. */
export function buildRadar(snapshot: Snapshot, model: ModelConstants = MODEL): { board: BoardRow[]; radar: RadarData } {
  const board = buildBoard(snapshot, model);
  const live = liveRows(snapshot);
  const peers = peerMultiples(snapshot, model);
  const multiples: Record<string, PeerMultiple> = {};
  for (const [key, value] of peers.byCategory) multiples[key] = value;
  const early = board.filter((r) => !r.watchlist).length;
  const radar: RadarData = {
    as_of: snapshot.as_of,
    source: snapshot.source,
    floor_usd: snapshot.floor_usd,
    model,
    model_version: MODEL_VERSION,
    watchlist_size: snapshot.watchlist.length,
    board_size: board.length,
    early_size: early,
    live_size: live.length,
    global_multiple: round4(peers.global.multiple),
    global_peers: peers.global.peers,
    multiples,
    rows: board.map(radarRow),
    live,
  };
  return { board, radar };
}

/** The snapshot out of a file's text, refused unless it is the shape the model scores. */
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
    if (typeof v !== 'object' || v === null || Array.isArray(v)) throw new SnapshotError(`snapshot.json's protocol ${i} is not an object`);
    const p = v as Record<string, unknown>;
    if (typeof p.slug !== 'string' || typeof p.name !== 'string' || typeof p.tvl_usd !== 'number' || !Number.isFinite(p.tvl_usd)) {
      throw new SnapshotError(`snapshot.json's protocol ${i} lacks a slug, a name or a TVL`);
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
  return {
    as_of: o.as_of,
    source: o.source,
    floor_usd: o.floor_usd,
    protocols,
    watchlist: o.watchlist as string[],
  };
}

/** Why a board is not one the gate will take, or null: coverage, ranks, order, one shared implied value, and farm steps. */
export function boardIssue(board: BoardRow[], snapshot: Snapshot): string | null {
  const slugs = new Set(board.map((r) => r.slug));
  const missing = snapshot.watchlist.filter((s) => !slugs.has(s));
  if (missing.length > 0) return `the board misses ${missing.length} watchlist slug${missing.length === 1 ? '' : 's'}: ${missing.slice(0, 5).join(', ')}`;
  if (board.length < 100) return `the board holds ${board.length} rows, under the gate's 100`;
  const ranks = board.map((r) => r.rank).sort((a, b) => a - b);
  for (let i = 0; i < ranks.length; i++) if (ranks[i] !== i + 1) return `rank ${i + 1} is ${ranks[i]}`;
  for (let i = 1; i < board.length; i++) if (board[i]!.implied_value_usd > board[i - 1]!.implied_value_usd) return `row ${i + 1} outranks row ${i} on implied value`;
  if (board.length >= 2 && board[0]!.implied_value_usd === board[board.length - 1]!.implied_value_usd) {
    return `all ${board.length} rows share the same implied value $${board[0]!.implied_value_usd}: a board that ranks nothing by value is not a ranking`;
  }
  for (const r of board) {
    const steps = r.farm_steps;
    if (steps.length < 3 || steps.length > 12) return `${r.slug} has ${steps.length} farm steps`;
    for (const s of steps) if (s.length < 20 || s.length > 600) return `${r.slug} has a farm step of ${s.length} characters`;
    if (!Number.isSafeInteger(r.implied_value_usd) || r.implied_value_usd <= 0) return `${r.slug} has implied value ${r.implied_value_usd}`;
  }
  return null;
}

/** A compact data.js: the dashboard's whole dataset as one script, no fetch and no network. */
export function dataScript(radar: RadarData): string {
  return `window.RADAR=${JSON.stringify(radar)};\n`;
}
