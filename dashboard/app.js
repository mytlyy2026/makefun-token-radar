// Token Launch Radar — page logic. Reads window.RADAR (written by main.ts
// beside this page as data.js), renders the board, the live-token view and
// one detail view per protocol. No fetch, no network, no framework.
// State lives in the location hash so a view can be linked or captured:
//   #detail=<slug>  one protocol's detail view
//   #cat=<category> the board filtered to one category
//   #view=live      the traded protocols set aside from the ranking
'use strict';

const R = window.RADAR;
const $ = (id) => document.getElementById(id);
const money = (n) => (n === null || n === undefined ? '—' : '$' + Math.round(n).toLocaleString('en-US'));
const moneyShort = (n) => {
  if (n === null || n === undefined) return '—';
  if (n >= 1e9) return '$' + (n / 1e9).toFixed(2) + 'B';
  if (n >= 1e6) return '$' + (n / 1e6).toFixed(1) + 'M';
  if (n >= 1e3) return '$' + (n / 1e3).toFixed(0) + 'K';
  return '$' + n;
};
const pct = (n) => (n === null || n === undefined ? '—' : (n > 0 ? '+' : '') + n.toFixed(1) + '%');
const ageText = (days) => {
  if (days === null || days === undefined) return 'unknown';
  if (days >= 365) return (days / 365).toFixed(1) + 'y';
  return days + 'd';
};
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function renderHeader() {
  $('asof').innerHTML = 'snapshot ' + esc(R.as_of) + '<br>' + esc(R.source.replace('DefiLlama ', '')) + '<br>model ' + esc(R.model_version);
  const rec = R.reconciliation;
  const v = R.validation;
  const chips = [
    ['<b>' + rec.total + '</b> protocols accounted for', ''],
    ['<b>' + rec.ranked + '</b> ranked pre-token', ''],
    ['<b>' + rec.watchlist_ranked + '/' + R.rows.filter((r) => r.on_watchlist).length + '</b> watchlist slugs on the board', ''],
    ['<b>' + rec.traded + '</b> traded, set aside as anchors', ''],
    ['<b>' + rec.wrapped + '</b> wrapped/staked products excluded', ''],
    ['<b>' + rec.other + '</b> bridges, exchanges, versions excluded', ''],
    ['LOO median fold <b>×' + v.loo_median_fold + '</b>', 'warn'],
  ];
  $('integrity').innerHTML = chips.map(([t, cls]) => '<span class="chip ' + cls + '">' + t + '</span>').join('');
}

function renderMethod() {
  const f = R.fit;
  const v = R.validation;
  const rec = R.reconciliation;
  $('methodBody').innerHTML =
    '<p class="formula">implied = round( exp(' + f.a + ' + ' + f.b + ' × ln TVL) × launch odds × growth tilt )</p>' +
    '<div class="grid">' +
    '<div><p><b>Base value.</b> An OLS power law fitted on the ' + f.anchors + ' traded anchors with a positive recorded market cap ' +
    '(15 records carry a cap of exactly $0 and one a TVL of $0; they stay in the live view, out of the fit). ' +
    'The exponent ' + f.b + ' says value grows slower than TVL: doubling TVL multiplies expected launch value by about ×' + Math.pow(2, f.b).toFixed(2) + '.</p>' +
    '<p><b>Launch odds.</b> Each category\'s token-record base rate across all ' + rec.total + ' protocols, shrunk toward the global rate with weight 10, ' +
    'times an age factor 0.85 + 0.30 × min(age, 1095d)/1095d, capped at 0.95. Odds are a propensity weight, not a prediction that a token will come.</p>' +
    '<p><b>Growth tilt.</b> 1 + clamp(7d change, −50, +100)/100 × 0.25 — a deliberately small momentum term; at weight 0.25 it leaves the leave-one-out error unchanged.</p></div>' +
    '<div><table class="mini"><tr><th>Validation (recomputed every run)</th><th class="num">Result</th></tr>' +
    '<tr><td>Leave-one-out median fold error, ' + v.anchors + ' anchors</td><td class="num">×' + v.loo_median_fold + '</td></tr>' +
    '<tr><td>Leave-one-out within 2× / within 3×</td><td class="num">' + v.loo_within_2x_pct + '% / ' + v.loo_within_3x_pct + '%</td></tr>' +
    '<tr><td>Leave-one-out rank correlation (Spearman)</td><td class="num">' + v.loo_spearman + '</td></tr>' +
    '<tr><td>Walk-forward: fit pre-2023 (' + v.wf_train + '), test later (' + v.wf_test + ')</td><td class="num">×' + v.wf_median_fold + '</td></tr>' +
    '<tr><td>Placebo (TVL shuffled) median fold / Spearman</td><td class="num">×' + v.placebo_median_fold + ' / ' + v.placebo_spearman + '</td></tr></table>' +
    '<p>Read honestly: TVL orders protocols far better than it prices them. The fold errors above are the model\'s real accuracy on protocols that did launch; treat implied values as ranking claims with wide error bars, not price targets.</p></div>' +
    '</div>';
}

function fillFilters() {
  const cats = [...new Set(R.rows.map((r) => r.category || '(none)'))].sort();
  $('fCategory').innerHTML = '<option value="">All categories</option>' + cats.map((c) => '<option>' + esc(c) + '</option>').join('');
  const chains = [...new Set(R.rows.flatMap((r) => r.chains))].sort();
  $('fChain').innerHTML = '<option value="">All chains</option>' + chains.map((c) => '<option>' + esc(c) + '</option>').join('');
}

function currentRows() {
  const q = $('q').value.trim().toLowerCase();
  const cat = $('fCategory').value;
  const chain = $('fChain').value;
  const verdict = $('fVerdict').value;
  const minTvl = Number($('fTvl').value);
  const watchOnly = $('fWatch').checked;
  let rows = R.rows.filter((r) =>
    (q === '' || r.name.toLowerCase().includes(q) || r.slug.includes(q)) &&
    (cat === '' || (r.category || '(none)') === cat) &&
    (chain === '' || r.chains.includes(chain)) &&
    (verdict === '' || r.verdict === verdict) &&
    r.tvl_usd >= minTvl &&
    (!watchOnly || r.on_watchlist));
  const sort = $('fSort').value;
  const by = {
    rank: (a, b) => a.rank - b.rank,
    tvl: (a, b) => b.tvl_usd - a.tvl_usd,
    change: (a, b) => (b.change_7d ?? -Infinity) - (a.change_7d ?? -Infinity),
    odds: (a, b) => b.launch_odds - a.launch_odds,
    age: (a, b) => (b.age_days ?? -1) - (a.age_days ?? -1),
    multiple: (a, b) => b.implied_value_usd / b.tvl_usd - a.implied_value_usd / a.tvl_usd,
  }[sort];
  return rows.sort(by);
}

function renderBoard() {
  const rows = currentRows();
  $('rowCount').textContent = 'Showing ' + rows.length + ' of ' + R.rows.length + ' ranked protocols. Click any row for its detail view and farm plan.';
  $('boardBody').innerHTML = rows.map((r) =>
    '<tr class="rowlink" data-slug="' + esc(r.slug) + '">' +
    '<td class="num">' + r.rank + '</td>' +
    '<td><span class="pname">' + esc(r.name) + '</span>' + (r.on_watchlist ? '<span class="badge">watchlist</span>' : '') + '<br><span class="slug">' + esc(r.slug) + '</span></td>' +
    '<td>' + esc(r.category || '—') + '</td>' +
    '<td>' + esc(r.chains.slice(0, 3).join(', ') || '—') + (r.chains.length > 3 ? ' +' + (r.chains.length - 3) : '') + '</td>' +
    '<td class="num">' + moneyShort(r.tvl_usd) + '</td>' +
    '<td class="num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg') + '">' + pct(r.change_7d) + '</td>' +
    '<td class="num">' + ageText(r.age_days) + '</td>' +
    '<td class="num">' + r.launch_odds.toFixed(2) + '</td>' +
    '<td class="num"><b>' + money(r.implied_value_usd) + '</b></td>' +
    '<td><span class="verdict ' + r.verdict + '">' + r.verdict + '</span></td></tr>').join('');
  for (const tr of document.querySelectorAll('#boardBody tr')) {
    tr.addEventListener('click', () => { location.hash = 'detail=' + tr.getAttribute('data-slug'); });
  }
}

function renderLive() {
  $('liveBody').innerHTML = R.live.map((r) =>
    '<tr><td><span class="pname">' + esc(r.name) + '</span><br><span class="slug">' + esc(r.slug) + '</span></td>' +
    '<td>' + esc(r.symbol || '—') + '</td><td>' + esc(r.category || '—') + '</td>' +
    '<td class="num">' + moneyShort(r.tvl_usd) + '</td>' +
    '<td class="num">' + (r.mcap_usd ? money(r.mcap_usd) : 'records a token, no cap') + '</td>' +
    '<td class="num">' + (r.mcap_usd && r.tvl_usd ? (r.mcap_usd / r.tvl_usd).toFixed(2) + '×' : '—') + '</td>' +
    '<td class="num ' + (r.change_7d === null ? '' : r.change_7d >= 0 ? 'pos' : 'neg') + '">' + pct(r.change_7d) + '</td></tr>').join('');
}

function renderDetail(slug) {
  const r = R.rows.find((x) => x.slug === slug);
  const view = $('detailView');
  if (!r) { view.innerHTML = '<p>Unknown protocol.</p>'; return; }
  const multiple = (r.implied_value_usd / r.tvl_usd).toFixed(3);
  const stat = (k, val) => '<div class="stat"><span>' + k + '</span><b>' + val + '</b></div>';
  view.innerHTML =
    '<button class="ghost" id="backBtn" type="button">← Back to the board</button>' +
    '<div class="detail-head"><div><h2 style="font-size:22px;margin:10px 0 2px">' + esc(r.name) +
    (r.on_watchlist ? '<span class="badge">watchlist</span>' : '') + '</h2>' +
    '<p class="count" style="margin:0">Rank #' + r.rank + ' of ' + R.rows.length + ' · ' + esc(r.category || 'uncategorised') + ' · records no token in the snapshot</p></div>' +
    '<div><div class="big-value">' + money(r.implied_value_usd) + '</div><p class="count" style="margin:0;text-align:right">implied launch value · verdict <span class="verdict ' + r.verdict + '">' + r.verdict + '</span></p></div></div>' +
    '<div class="detail-grid">' +
    '<div class="card"><h3>The record</h3>' +
    stat('TVL', money(r.tvl_usd)) + stat('TVL change, 7d', pct(r.change_7d)) +
    stat('Chains', esc(r.chains.join(', ') || '—')) + stat('Tracked since', esc(r.listed_at || 'unknown')) +
    stat('Age with no token recorded', r.age_days === null ? 'unknown' : r.age_days + ' days') +
    stat('On the house watchlist', r.on_watchlist ? 'yes' : 'no — found below the $50M floor') + '</div>' +
    '<div class="card"><h3>How this value is derived</h3>' +
    stat('Base value exp(a + b·ln TVL)', money(r.base_value_usd)) +
    stat('Launch odds', r.launch_odds.toFixed(3)) +
    stat('Growth tilt', '×' + r.growth_tilt.toFixed(3)) +
    stat('Implied value', money(r.implied_value_usd)) +
    stat('Implied / TVL', multiple + '×') +
    '<p style="color:var(--muted)">Base × odds × tilt, rounded to whole dollars. The model\'s leave-one-out median fold error on traded anchors is ×' + R.validation.loo_median_fold + ' — read this value as a ranking claim, not a price.</p></div>' +
    '</div>' +
    '<div class="card" style="margin-top:16px"><h3>Farm plan — ' + esc(r.name) + '</h3><ol class="steps">' +
    r.farm_steps.map((s) => '<li>' + esc(s) + '</li>').join('') + '</ol></div>';
  $('backBtn').addEventListener('click', () => { location.hash = ''; });
}

function applyHash() {
  const h = new URLSearchParams(location.hash.replace(/^#/, ''));
  const detail = h.get('detail');
  const live = h.get('view') === 'live';
  $('tabBoard').classList.toggle('active', !live);
  $('tabLive').classList.toggle('active', live);
  $('boardView').hidden = live || detail !== null;
  $('liveView').hidden = !live || detail !== null;
  $('detailView').hidden = detail === null;
  if (detail !== null) renderDetail(detail);
  if (h.get('cat')) { $('fCategory').value = h.get('cat'); renderBoard(); }
}

function init() {
  renderHeader();
  renderMethod();
  fillFilters();
  renderBoard();
  renderLive();
  for (const id of ['q', 'fCategory', 'fChain', 'fVerdict', 'fTvl', 'fSort']) $(id).addEventListener('input', renderBoard);
  $('fWatch').addEventListener('change', renderBoard);
  $('methodToggle').addEventListener('click', () => {
    const body = $('methodBody');
    const hidden = body.style.display === 'none';
    body.style.display = hidden ? '' : 'none';
    $('methodToggle').textContent = hidden ? 'Hide method' : 'Show method';
  });
  $('tabBoard').addEventListener('click', () => { location.hash = ''; applyHash(); });
  $('tabLive').addEventListener('click', () => { location.hash = 'view=live'; });
  window.addEventListener('hashchange', applyHash);
  applyHash();
}
init();
