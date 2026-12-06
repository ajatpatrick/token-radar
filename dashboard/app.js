// Token Radar's dashboard. It reads window.RADAR (written beside dashboard/ by main.ts) and renders
// the ranked board, search and filters, a per-protocol detail view with the model's own arithmetic
// and the protocol's farm plan, and the live-token set the board sets aside. No network: every byte
// it shows is in data.js.
(function () {
  'use strict';

  var DATA = window.RADAR;
  if (!DATA) return;
  var app = document.getElementById('board');
  var state = { q: '', category: 'all', chain: 'all', watch: false, tab: 'pre-token', sort: 'implied', dir: -1, selected: null };

  var usd = new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 0 });
  function fmtUsd(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    if (Math.abs(n) >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
    if (Math.abs(n) >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
    if (Math.abs(n) >= 1e3) return '$' + Math.round(n / 1e3) + 'K';
    return usd.format(n);
  }
  function fmtPct(n) {
    if (n === null || n === undefined || !isFinite(n)) return 'n/a';
    return (n > 0 ? '+' : '') + n.toFixed(2) + '%';
  }
  function fmtAge(days) {
    if (days === null || days === undefined) return 'unknown';
    if (days >= 365) return (days / 365).toFixed(1) + 'y';
    return Math.max(0, Math.round(days)) + 'd';
  }
  function fmtMult(n) { return (Math.round(n * 1000) / 1000).toString() + 'x'; }

  // The model in one function: the page recomputes a row from the snapshot figures and the peer
  // multiples data.js carries, and checks the number board.json carries, so the page's code and the
  // board's data are visibly the same arithmetic.
  function multipleOf(row) {
    var entry = DATA.multiples[row.category || ''];
    return entry ? entry.multiple : DATA.global_multiple;
  }
  function impliedOf(row) {
    var m = DATA.model;
    var growth = Math.min(m.growth_cap, Math.max(m.growth_floor, row.change_7d === null || row.change_7d === undefined ? 0 : row.change_7d));
    var growthMult = 1 + (growth / 100) * m.growth_weight;
    var age = row.age_days === null || row.age_days === undefined ? m.unknown_age_days : row.age_days;
    var ageMult = m.age_floor + (Math.min(Math.max(age, 0), m.age_days) / m.age_days) * m.age_range;
    var reachMult = 1 + m.reach_per_chain * Math.min(Math.max((row.chains || []).length - 1, 0), m.reach_max_chains);
    return Math.max(1, Math.round(row.tvl_usd * multipleOf(row) * growthMult * ageMult * reachMult));
  }

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (k) {
        if (k === 'class') node.className = attrs[k];
        else if (k === 'text') node.textContent = attrs[k];
        else if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), attrs[k]);
        else if (attrs[k] !== null && attrs[k] !== undefined) node.setAttribute(k, attrs[k]);
      });
    }
    for (var i = 2; i < arguments.length; i++) {
      var child = arguments[i];
      if (child === null || child === undefined) continue;
      if (Array.isArray(child)) child.forEach(function (c) { if (c) node.appendChild(c); });
      else if (typeof child === 'string') node.appendChild(document.createTextNode(child));
      else node.appendChild(child);
    }
    return node;
  }

  // The farm plan is the same derivation main.ts writes to board.json: the category's playbook, the
  // first chain's network fee, the TVL's capital tier and the age's hold decide every step. No name
  // is special-cased.
  var GAS_USD = { Ethereum: 4, Solana: 0.02, Base: 0.06, Arbitrum: 0.15, 'Arbitrum One': 0.15, Optimism: 0.08, 'OP Mainnet': 0.08, 'BNB Chain': 0.1, Polygon: 0.01, Avalanche: 0.25, Gnosis: 0.01, 'zkSync Era': 0.1, Linea: 0.08, Scroll: 0.08, Mantle: 0.05, Blast: 0.05, Sui: 0.01, Aptos: 0.01, Near: 0.01, Tron: 0.3, Bitcoin: 1.5, Fantom: 0.05, Sonic: 0.01, Berachain: 0.02, Monad: 0.01, Hyperliquid: 0.02, Starknet: 0.05, Taiko: 0.05, Mode: 0.03, Zora: 0.02 };
  function chainOf(p) { return p.chains && p.chains.length > 0 ? p.chains[0] : 'its main chain'; }
  function gasForChain(chain) {
    var g = GAS_USD[chain];
    if (g === undefined) g = 0.5;
    return g < 0.1 ? 'under $0.10 of network fees' : 'about $' + g.toFixed(2) + ' of network fees';
  }
  function gasPhrase(p) { return gasForChain(chainOf(p)); }
  function capitalFor(p) {
    if (p.tvl_usd >= 1e9) return 500;
    if (p.tvl_usd >= 2.5e8) return 250;
    if (p.tvl_usd >= 5e7) return 150;
    if (p.tvl_usd >= 1e7) return 75;
    return 40;
  }
  function holdDaysFor(age) {
    if (age === null || age === undefined) return 45;
    if (age < 180) return 60;
    if (age < 365) return 45;
    return 30;
  }
  function half(k) { return Math.round(k / 2); }
  var PLAYBOOKS = [
    { test: function (c) { return c === 'Dexs'; },
      open: function (p, k, ch) { return 'Swap $' + half(k) + ' of USDC into the main pair on ' + p.name + ' (' + ch + ') and back, so the wallet records real trading volume.'; },
      second: function (p, k, ch) { return 'Add $' + k + " of liquidity to " + p.name + "'s highest-volume pool on " + ch + ' and keep the LP position open.'; },
      weekly: function (p) { return 'Make two or three swaps a week on ' + p.name + ' and rebalance the LP position when it drifts out of range.'; } },
    { test: function (c) { return c.indexOf('Derivatives') >= 0 || c.indexOf('Options') >= 0 || c === 'Synthetics'; },
      open: function (p, k, ch) { return 'Deposit $' + k + ' of USDC as margin on ' + p.name + ' (' + ch + ') and open one small position you can hold overnight.'; },
      second: function (p, k, ch) { return 'Stake $' + half(k) + ' into ' + p.name + "'s counterparty or insurance vault on " + ch + ', the side of the book that usually earns points.'; },
      weekly: function (p) { return 'Trade two small positions a week on ' + p.name + ' and roll the vault stake rather than withdrawing it.'; } },
    { test: function (c) { return c.indexOf('Lending') >= 0 || c.indexOf('CDP') >= 0 || c.indexOf('Collateral') >= 0 || c === 'Uncollateralized Lending'; },
      open: function (p, k, ch) { return 'Supply $' + k + ' of USDC to ' + p.name + ' on ' + ch + ' as collateral and leave it supplied.'; },
      second: function (p, k) { return 'Borrow about 40% against the position on ' + p.name + ', redeposit the borrowed asset once, and keep the health factor above 1.6.'; },
      weekly: function (p) { return 'Check the position on ' + p.name + ' weekly, top up collateral if the health factor slides, and vote in any governance poll.'; } },
    { test: function (c) { return c.indexOf('Curator') >= 0 || c.indexOf('Allocator') >= 0; },
      open: function (p, k, ch) { return 'Deposit $' + k + ' of USDC into a ' + p.name + ' curated vault on ' + ch + ' and keep the vault shares in the wallet.'; },
      second: function (p, k, ch) { return 'Split a second $' + half(k) + ' into a different ' + p.name + ' vault on ' + ch + " so the wallet shows use of more than one strategy."; },
      weekly: function (p) { return "Review the vault allocations on " + p.name + " weekly and move funds only when a vault's strategy changes."; } },
    { test: function (c) { return c === 'Basis Trading'; },
      open: function (p, k, ch) { return 'Deposit $' + k + ' of USDC into ' + p.name + "'s basis vault on " + ch + ' and hold the vault token it issues.'; },
      second: function (p, k) { return 'Add $' + half(k) + " more on a second deposit day, so the wallet's history spans more than one weekly snapshot."; },
      weekly: function (p) { return "Check " + p.name + "'s funding-rate report weekly and leave the position untouched while the basis stays positive."; } },
    { test: function (c) { return c.indexOf('Yield') >= 0 || c === 'Leveraged Farming' || c === 'Farm' || c === 'Liquidity Manager'; },
      open: function (p, k, ch) { return 'Deposit $' + k + ' of USDC into ' + p.name + "'s main vault on " + ch + ' and keep the receipt shares.'; },
      second: function (p, k, ch) { return 'Stake the vault shares in ' + p.name + "'s gauge or locker on " + ch + ' when one is offered, rather than leaving them idle.'; },
      weekly: function (p) { return 'Harvest or compound the vault yield on ' + p.name + ' once a week and leave the principal in place.'; } },
    { test: function (c) { return c === 'RWA'; },
      open: function (p, k, ch) { return 'Complete ' + p.name + "'s onboarding on " + ch + ' and mint $' + k + ' of its yield-bearing asset.'; },
      second: function (p, k) { return 'Hold the minted asset in the same wallet and make one small transfer or top-up of $' + Math.round(k / 4) + ' in the second month.'; },
      weekly: function (p) { return "Check " + p.name + "'s attestation or reserve page weekly and keep the position through each reporting date."; } },
    { test: function (c) { return c.indexOf('Stablecoin') >= 0 || c.indexOf('Stables') >= 0 || c === 'Reserve Currency'; },
      open: function (p, k, ch) { return 'Mint or deposit $' + k + ' of the stable asset through ' + p.name + ' on ' + ch + ' and hold it in the wallet.'; },
      second: function (p, k, ch) { return 'Provide $' + half(k) + ' of the stable asset to ' + p.name + "'s main liquidity pool on " + ch + '.'; },
      weekly: function (p) { return 'Make one small mint, redeem or pool action on ' + p.name + ' each week so the wallet stays active.'; } },
    { test: function (c) { return c.indexOf('Staking') >= 0 || c.indexOf('Restaking') >= 0 || c.indexOf('BTC') >= 0; },
      open: function (p, k, ch) { return "Stake $" + k + " of the chain's staking asset through " + p.name + ' on ' + ch + ' and keep the receipt token.'; },
      second: function (p, k, ch) { return 'Use the receipt token once in a ' + p.name + ' partner market on ' + ch + ' (a lend or a pool) instead of leaving it idle.'; },
      weekly: function (p) { return "Check " + p.name + "'s points or rewards page weekly and restake any rewards it credits."; } },
    { test: function (c) { return c === 'Chain'; },
      open: function (p, k) { return 'Bridge $' + k + ' of USDC to ' + p.name + " and make the wallet's first transactions there: a swap and a transfer."; },
      second: function (p, k) { return 'Use two native apps on ' + p.name + ' (a DEX and a lending market) with $' + half(k) + ' so the wallet is active beyond the bridge.'; },
      weekly: function (p) { return 'Transact on ' + p.name + ' twice a week and keep a small balance there rather than bridging everything back.'; } },
    { test: function (c) { return c === 'Payments' || c === 'Crypto Card Issuer'; },
      open: function (p, k) { return 'Open a ' + p.name + ' account, complete its verification, and load $' + k + ' onto it.'; },
      second: function (p) { return 'Make three ordinary payments through ' + p.name + ' in the first month, spread across different weeks.'; },
      weekly: function (p) { return 'Route one routine payment a week through ' + p.name + ' and keep the account balance above $' + Math.round(capitalFor(p) / 4) + '.'; } },
    { test: function (c) { return c === 'Insurance'; },
      open: function (p, k, ch) { return 'Buy $' + k + ' of cover from ' + p.name + ' on ' + ch + ' for a position you actually hold, and keep the policy to expiry.'; },
      second: function (p, k, ch) { return 'Stake $' + half(k) + ' into ' + p.name + "'s underwriting pool on " + ch + ' if it accepts outside capital.'; },
      weekly: function (p) { return 'Check the cover and the pool position on ' + p.name + ' weekly; renew the policy before it lapses.'; } }
  ];
  var GENERIC = {
    open: function (p, k, ch) { return 'Deposit $' + k + ' of USDC into ' + p.name + ' on ' + ch + ' through its own app and keep the position open.'; },
    second: function (p, k) { return 'Make a second, smaller deposit of $' + half(k) + ' on ' + p.name + " two weeks later, so the wallet's history is not a single day."; },
    weekly: function (p) { return 'Make one qualifying action a week on ' + p.name + ': a deposit, a withdrawal of yield only, or a governance vote.'; }
  };
  function playbookFor(p) {
    var c = p.category || '';
    for (var i = 0; i < PLAYBOOKS.length; i++) if (PLAYBOOKS[i].test(c)) return PLAYBOOKS[i];
    return GENERIC;
  }
  function stepText(step) {
    var s = step.text + ' Cost: ' + step.cost + '. Time: ' + step.time + '.';
    if (s.length > 600) s = s.slice(0, 596) + '...';
    if (s.length < 20) s = s + " Hold the position and check the protocol's own page.";
    return s;
  }
  function farmSteps(p) {
    var chain = chainOf(p);
    var capital = capitalFor(p);
    var hold = holdDaysFor(p.age_days);
    var gas = gasPhrase(p);
    var book = playbookFor(p);
    var multi = p.chains && p.chains.length > 1 ? p.chains[1] : null;
    return [
      { text: 'Use a fresh wallet that holds only the funds you plan to farm with, and keep its seed phrase offline.', cost: 'no fee to create, and never share the phrase', time: '5 minutes' },
      { text: book.open(p, capital, chain), cost: '$' + capital + ' of capital and ' + gas, time: '15 minutes to set up' },
      { text: book.second(p, capital, chain), cost: '$' + half(capital) + ' of capital and ' + gas, time: '15 minutes' },
      { text: multi !== null ? "Repeat the main position on " + multi + ", " + p.name + "'s second chain, with $" + half(capital) + ', so the wallet is active on more than one network.' : book.weekly(p, chain), cost: '$' + half(capital) + ' of capital and ' + (multi !== null ? gasForChain(multi) : gas), time: '20 minutes' },
      { text: 'Hold the position for at least ' + hold + " days so the activity is counted in more than one snapshot, then open " + p.name + "'s own points or rewards page and claim only from the link it publishes.", cost: 'the $' + capital + ' stays in the position, and never pay anyone to claim', time: hold + ' days, then 10 minutes to check' },
      { text: 'Write the wallet, the dates and every transaction in a farm log so you can repeat the position or unwind it cleanly.', cost: 'nothing but the log', time: '5 minutes' }
    ].map(stepText);
  }

  function readHash() {
    var hash = window.location.hash.replace(/^#/, '');
    if (!hash) return;
    var params = new URLSearchParams(hash);
    if (params.get('q')) state.q = params.get('q');
    if (params.get('p')) state.selected = params.get('p');
    if (params.get('category')) state.category = params.get('category');
    if (params.get('chain')) state.chain = params.get('chain');
    if (params.get('watch')) state.watch = params.get('watch') === '1';
  }
  function writeHash() {
    var params = new URLSearchParams();
    if (state.q) params.set('q', state.q);
    if (state.category !== 'all') params.set('category', state.category);
    if (state.chain !== 'all') params.set('chain', state.chain);
    if (state.watch) params.set('watch', '1');
    if (state.selected) params.set('p', state.selected);
    var next = params.toString();
    if (next) window.history.replaceState(null, '', '#' + next);
    else window.history.replaceState(null, '', window.location.pathname + window.location.search);
  }

  function rows() {
    var q = state.q.trim().toLowerCase();
    return DATA.rows.filter(function (r) {
      if (state.watch && !r.watchlist) return false;
      if (state.category !== 'all' && (r.category || 'Other') !== state.category) return false;
      if (state.chain !== 'all' && (r.chains || []).indexOf(state.chain) < 0) return false;
      if (!q) return true;
      var hay = [r.name, r.slug, r.category, (r.chains || []).join(' ')].join(' ').toLowerCase();
      return hay.indexOf(q) >= 0;
    });
  }
  function sortedRows(list) {
    var key = state.sort;
    return list.slice().sort(function (a, b) {
      var av, bv;
      if (key === 'name') { av = a.name.toLowerCase(); bv = b.name.toLowerCase(); }
      else if (key === 'tvl') { av = a.tvl_usd; bv = b.tvl_usd; }
      else if (key === 'growth') { av = a.change_7d === null ? -Infinity : a.change_7d; bv = b.change_7d === null ? -Infinity : b.change_7d; }
      else if (key === 'age') { av = a.age_days === null ? Infinity : a.age_days; bv = b.age_days === null ? Infinity : b.age_days; }
      else if (key === 'mult') { av = a.peer_multiple; bv = b.peer_multiple; }
      else { av = a.implied_value_usd; bv = b.implied_value_usd; }
      if (av < bv) return -state.dir;
      if (av > bv) return state.dir;
      return a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0;
    });
  }

  function header() {
    return el('header', { class: 'top' },
      el('div', { class: 'brand' }, el('span', { class: 'mark' }), el('span', { class: 'brand-name', text: 'Token Radar' })),
      el('div', { class: 'top-meta' },
        el('span', { text: 'Snapshot ' + DATA.as_of }),
        el('span', { text: 'DefiLlama protocol index' }),
        el('span', { text: DATA.model_version + ' model' })
      )
    );
  }

  function lede() {
    return el('section', { class: 'lede' },
      el('div', null,
        el('h1', { text: DATA.watchlist_size + ' watchlist protocols, ranked by implied value' }),
        el('p', { text: 'The watchlist is the floor: every protocol with at least $' + Math.round(DATA.floor_usd / 1e6) + 'M of TVL and no token on record. The early radar adds ' + DATA.early_size + ' pre-token protocols below that floor. Each implied value is what the market already pays for a dollar of TVL in the same line of business, adjusted for growth, age and reach. A model, not a promise.' })
      ),
      el('div', { class: 'facts' },
        el('div', { class: 'fact' }, el('span', { text: 'Watchlist covered' }), el('b', { text: DATA.watchlist_size + ' / ' + DATA.watchlist_size })),
        el('div', { class: 'fact' }, el('span', { text: 'Pre-token rows scored' }), el('b', { text: String(DATA.board_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Early rows below the floor' }), el('b', { text: String(DATA.early_size) })),
        el('div', { class: 'fact' }, el('span', { text: 'Snapshot median multiple' }), el('b', { text: fmtMult(DATA.global_multiple) })),
        el('div', { class: 'fact' }, el('span', { text: 'Live-token protocols set aside' }), el('b', { text: String(DATA.live_size) }))
      )
    );
  }

  function controls() {
    var categories = Array.from(new Set(DATA.rows.map(function (r) { return r.category || 'Other'; }))).sort();
    var chains = Array.from(new Set(DATA.rows.flatMap(function (r) { return r.chains || []; }))).sort();
    var search = el('input', { type: 'search', id: 'q', placeholder: 'Search name, category or chain', value: state.q, 'aria-label': 'Search the board' });
    search.addEventListener('input', function () { state.q = search.value; writeHash(); render(); });
    var select = el('select', { id: 'category', 'aria-label': 'Filter by category' },
      el('option', { value: 'all', text: 'All categories' }),
      categories.map(function (c) { return el('option', { value: c, text: c, selected: c === state.category ? 'selected' : null }); })
    );
    select.addEventListener('change', function () { state.category = select.value; writeHash(); render(); });
    var chainSelect = el('select', { id: 'chain', 'aria-label': 'Filter by chain' },
      el('option', { value: 'all', text: 'All chains' }),
      chains.map(function (c) { return el('option', { value: c, text: c, selected: c === state.chain ? 'selected' : null }); })
    );
    chainSelect.addEventListener('change', function () { state.chain = chainSelect.value; writeHash(); render(); });
    var watch = el('input', { type: 'checkbox', id: 'watch', checked: state.watch ? 'checked' : null });
    watch.addEventListener('change', function () { state.watch = watch.checked; writeHash(); render(); });
    var pre = el('button', { type: 'button', 'aria-pressed': state.tab === 'pre-token' ? 'true' : 'false', text: 'Pre-token', onclick: function () { state.tab = 'pre-token'; render(); } });
    var live = el('button', { type: 'button', 'aria-pressed': state.tab === 'live' ? 'true' : 'false', text: 'Live token', onclick: function () { state.tab = 'live'; render(); } });
    return el('div', { class: 'controls' },
      el('div', { class: 'field' }, el('label', { for: 'q', text: 'Search' }), search),
      el('div', { class: 'field' }, el('label', { for: 'category', text: 'Category' }), select),
      el('div', { class: 'field' }, el('label', { for: 'chain', text: 'Chain' }), chainSelect),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Watchlist' }), el('label', { class: 'check' }, watch, el('span', { text: 'Watchlist only' }))),
      el('div', { class: 'field' }, el('span', { class: 'sub', text: 'Token status' }), el('div', { class: 'tabs' }, pre, live)),
      el('span', { class: 'count', text: state.tab === 'pre-token' ? rows().length + ' rows shown' : DATA.live.length + ' live-token protocols' })
    );
  }

  function sortHeader(key, label) {
    return el('th', { scope: 'col' },
      el('button', { type: 'button', onclick: function () { if (state.sort === key) state.dir = -state.dir; else { state.sort = key; state.dir = key === 'name' ? 1 : -1; } render(); } },
        label,
        state.sort === key ? el('span', { 'aria-hidden': 'true', text: state.dir < 0 ? ' v' : ' ^' }) : null
      )
    );
  }

  function boardTable() {
    var list = sortedRows(rows());
    if (list.length === 0) {
      return el('div', { class: 'panel' }, el('div', { class: 'empty' },
        el('h2', { text: 'No protocol matches that filter' }),
        el('p', { text: 'Clear the search or pick another category or chain to see the board again.' }),
        el('button', { class: 'button primary', type: 'button', text: 'Clear filters', onclick: function () { state.q = ''; state.category = 'all'; state.chain = 'all'; state.watch = false; writeHash(); render(); } })
      ));
    }
    var max = 0;
    list.forEach(function (r) { if (r.implied_value_usd > max) max = r.implied_value_usd; });
    if (max <= 0) max = 1;
    var tbody = el('tbody');
    list.forEach(function (r) {
      var growth = r.change_7d === null ? 'n/a' : fmtPct(r.change_7d);
      var growthClass = r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg';
      var tr = el('tr', {
        'data-selected': state.selected === r.slug ? 'true' : 'false',
        tabindex: '0',
        onclick: function () { openDetail(r.slug); },
        onkeydown: function (e) { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); openDetail(r.slug); } }
      },
        el('td', { class: 'num', text: String(r.rank) }),
        el('td', null, el('div', { class: 'name' },
          el('b', { text: r.name }, r.watchlist ? el('span', { class: 'badge', text: 'watchlist' }) : null),
          el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') })
        )),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + growthClass, text: growth }),
        el('td', { class: 'num', text: fmtAge(r.age_days) }),
        el('td', { class: 'num', text: fmtMult(r.peer_multiple) }),
        el('td', null, el('div', { class: 'implied' },
          el('div', { class: 'bar', 'aria-hidden': 'true' }, el('i', { style: 'width:' + Math.max(3, Math.round((r.implied_value_usd / max) * 100)) + '%' })),
          el('span', { class: 'num', text: fmtUsd(r.implied_value_usd) })
        )),
        el('td', null, el('span', { class: 'status', text: 'no token' }))
      );
      tbody.appendChild(tr);
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Pre-token protocols, strongest implied value first. Select a row for its model and farm plan.' }),
          el('thead', null, el('tr', null,
            sortHeader('implied', 'Rank'),
            sortHeader('name', 'Protocol'),
            sortHeader('tvl', 'TVL'),
            sortHeader('growth', '7d'),
            sortHeader('age', 'Age'),
            sortHeader('mult', 'Peer x'),
            sortHeader('implied', 'Implied value'),
            el('th', { scope: 'col', text: 'Token' })
          )),
          tbody
        )
      )
    );
  }

  function liveTable() {
    var tbody = el('tbody');
    DATA.live.forEach(function (r) {
      tbody.appendChild(el('tr', null,
        el('td', { class: 'num', text: 'live' }),
        el('td', null, el('div', { class: 'name' }, el('b', { text: r.name }), el('span', { class: 'sub', text: (r.category || 'Other') + ' on ' + (r.chains && r.chains.length ? r.chains.slice(0, 2).join(', ') : 'an unnamed chain') }))),
        el('td', { class: 'num', text: fmtUsd(r.tvl_usd) }),
        el('td', { class: 'num ' + (r.change_7d !== null && r.change_7d >= 0 ? 'pos' : 'neg'), text: fmtPct(r.change_7d) }),
        el('td', { class: 'num', text: fmtUsd(r.mcap_usd) }),
        el('td', null, el('span', { class: 'status live', text: 'already trades' }))
      ));
    });
    return el('div', { class: 'panel' },
      el('div', { class: 'table-wrap' },
        el('table', null,
          el('caption', { class: 'sub', text: 'Token live: these protocols already trade, so their market cap is a fact, not a model. They are set aside from the pre-token ranking; their market-cap-to-TVL ratios are the peer multiples the board is scored with.' }),
          el('thead', null, el('tr', null, el('th', { scope: 'col', text: 'Status' }), el('th', { scope: 'col', text: 'Protocol' }), el('th', { scope: 'col', text: 'TVL' }), el('th', { scope: 'col', text: '7d' }), el('th', { scope: 'col', text: 'Market cap' }), el('th', { scope: 'col', text: 'Token' }))),
          tbody
        )
      )
    );
  }

  function modelPanel() {
    var m = DATA.model;
    return el('section', { class: 'panel model' },
      el('h2', { text: 'How implied value is computed' }),
      el('p', { class: 'sub', text: 'Every row is scored by one function of the snapshot figures. No protocol name is special-cased, and no row is hand-picked.' }),
      el('div', { class: 'formula' },
        'implied = round( tvl x peer_multiple x growth x age x reach )'
      ),
      el('p', { class: 'sub', text: 'peer_multiple is the median market-cap-to-TVL ratio of the tokenised protocols in the same category (at least ' + m.peer_min + ' peers, clamped to ' + m.mult_min + 'x-' + m.mult_max + 'x); a thinner category uses the snapshot median, ' + fmtMult(DATA.global_multiple) + ' from ' + DATA.global_peers + ' tokenised protocols. growth = 1 + clamp(change_7d, ' + m.growth_floor + ', ' + m.growth_cap + ') / 100 x ' + m.growth_weight + '. age = ' + m.age_floor + ' + min(age_days, ' + m.age_days + ') / ' + m.age_days + ' x ' + m.age_range + ', the record of how long the protocol has run with no token; an unlisted age uses ' + m.unknown_age_days + ' days. reach = 1 + ' + m.reach_per_chain + ' for each extra chain, up to ' + m.reach_max_chains + '. The early radar is every pre-token launch candidate below the watchlist floor, by TVL, and the live-token protocols are set aside with their market caps shown.' })
    );
  }

  var dialog = el('dialog', { class: 'detail', id: 'detail', 'aria-labelledby': 'detail-title' });
  dialog.addEventListener('close', function () { state.selected = null; writeHash(); });

  function openDetail(slug) {
    var row = DATA.rows.filter(function (r) { return r.slug === slug; })[0];
    if (!row) return;
    state.selected = slug;
    writeHash();
    dialog.textContent = '';
    var steps = farmSteps(row);
    var peerEntry = DATA.multiples[row.category || ''];
    var peerNote = peerEntry && peerEntry.peers >= DATA.model.peer_min
      ? 'median of ' + peerEntry.peers + ' tokenised ' + (row.category || 'uncategorised') + ' protocols'
      : 'snapshot median: the category has too few tokenised peers of its own';
    dialog.appendChild(el('div', { class: 'detail-head' },
      el('div', null,
        el('span', { class: 'brand-name', text: 'Rank ' + row.rank + ' of ' + DATA.board_size + (row.watchlist ? ' - watchlist' : ' - early radar') }),
        el('h2', { id: 'detail-title', text: row.name }),
        el('p', { class: 'sub', text: (row.category || 'Other') + ' on ' + (row.chains && row.chains.length ? row.chains.join(', ') : 'an unnamed chain') + (row.listed_at ? ' - tracked since ' + row.listed_at : '') })
      ),
      el('button', { class: 'close', type: 'button', 'aria-label': 'Close details', text: 'Close', onclick: function () { dialog.close(); } })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Implied value' }),
      el('div', { class: 'equation' },
        el('div', null, el('span', { text: 'TVL' }), el('b', { class: 'num', text: fmtUsd(row.tvl_usd) })),
        el('div', null, el('span', { text: 'Peer multiple' }), el('b', { class: 'num', text: fmtMult(row.peer_multiple) })),
        el('div', null, el('span', { text: 'Seven-day growth' }), el('b', { class: 'num', text: fmtPct(row.change_7d) })),
        el('div', null, el('span', { text: 'Growth multiplier' }), el('b', { class: 'num', text: String(row.growth_multiplier) })),
        el('div', null, el('span', { text: 'Age with no token' }), el('b', { class: 'num', text: fmtAge(row.age_days) })),
        el('div', null, el('span', { text: 'Age multiplier' }), el('b', { class: 'num', text: String(row.age_multiplier) })),
        el('div', null, el('span', { text: 'Reach multiplier' }), el('b', { class: 'num', text: String(row.reach_multiplier) })),
        el('div', null, el('span', { text: 'Implied value' }), el('b', { class: 'num', text: fmtUsd(row.implied_value_usd) }))
      ),
      el('p', { class: 'sub', text: 'Peer multiple: ' + peerNote + '. Model ' + DATA.model_version + ': the same function scores every protocol. The page recomputes this row as ' + fmtUsd(impliedOf(row)) + (impliedOf(row) === row.implied_value_usd ? ', the same number board.json carries.' : ', which differs from the board: the data would be stale.') + ' This is an estimate, not a price.' })
    ));
    dialog.appendChild(el('section', { class: 'detail-section' },
      el('h3', { text: 'Farm plan' }),
      el('ol', { class: 'steps' }, steps.map(function (s) {
        var at = s.indexOf(' Cost: ');
        var action = at >= 0 ? s.slice(0, at) : s;
        var tail = at >= 0 ? s.slice(at + 1) : '';
        return el('li', null, el('b', { text: action }), el('span', { class: 'cost', text: tail }));
      }))
    ));
    if (typeof dialog.showModal === 'function') {
      if (!dialog.open) dialog.showModal();
    } else {
      dialog.setAttribute('open', '');
    }
  }

  function render() {
    app.textContent = '';
    var shell = el('div', { class: 'shell' });
    shell.appendChild(header());
    shell.appendChild(lede());
    shell.appendChild(controls());
    shell.appendChild(state.tab === 'pre-token' ? boardTable() : liveTable());
    if (state.tab === 'pre-token') shell.appendChild(modelPanel());
    app.appendChild(shell);
    app.setAttribute('aria-busy', 'false');
    if (!dialog.isConnected) app.appendChild(dialog);
    if (state.selected) openDetail(state.selected);
  }

  readHash();
  render();
  window.addEventListener('keydown', function (e) {
    if (e.key === 'Escape' && dialog.open) dialog.close();
  });
})();
