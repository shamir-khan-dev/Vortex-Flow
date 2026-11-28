/**
 * VortexFlow Enterprise Dashboard Controller
 * Seamless multi-view navigation, plain-English fraud verdicts,
 * interactive payment testing, live streaming, and load benchmarking.
 */

(function () {
  'use strict';

  const API_BASE = window.location.origin;

  // Navigation Titles
  const VIEW_TITLES = {
    'view-overview': 'Dashboard Overview',
    'view-screener': 'Transaction Screener & Inspector',
    'view-stream': 'Live Transaction Stream Feed',
    'view-benchmark': 'High-Concurrency Stress Benchmark',
    'view-dlq': 'Quarantined Payments (Dead Letter Queue)',
    'view-guide': 'Architecture & How It Works'
  };

  // Scenario Presets
  const SCENARIOS = {
    coffee: {
      title: 'Legitimate Coffee Purchase',
      account: 'ACC_COFFEE_LOVER_12',
      amount: '4.50',
      country: 'US',
      prevCountry: 'US',
      failure: false,
      burst: 1
    },
    velocity: {
      title: 'Automated Bot Burst Attack',
      account: 'ACC_BURST_BOT_01',
      amount: '22.00',
      country: 'US',
      prevCountry: 'US',
      failure: false,
      burst: 6 // fires 6 rapid payments to breach the 60s window
    },
    whale: {
      title: 'Huge Wire Transfer Anomaly',
      account: 'ACC_PRIVATE_WEALTH_77',
      amount: '85000.00',
      country: 'US',
      prevCountry: 'US',
      failure: false,
      burst: 1
    },
    sanction: {
      title: 'OFAC Sanctioned Jurisdiction',
      account: 'ACC_SUSPICIOUS_ENTITY',
      amount: '1250.00',
      country: 'KP',
      prevCountry: 'US',
      failure: false,
      burst: 1
    },
    geojump: {
      title: 'Instant Cross-Border Location Jump',
      account: 'ACC_CARD_TRAVELER',
      amount: '320.00',
      country: 'CA',
      prevCountry: 'US',
      failure: false,
      burst: 1
    },
    idempotent: {
      title: 'Duplicate Payment Retransmit',
      account: 'ACC_DOUBLE_TAP_USER',
      amount: '55.00',
      country: 'US',
      prevCountry: 'US',
      failure: false,
      fixedToken: 'TX_IDEMPOTENT_RETRY_TOKEN_777',
      burst: 1
    }
  };

  // Internal State
  const state = {
    currentView: 'view-overview',
    isStreaming: false,
    streamTimer: null,
    totalProcessed: 0,
    startTime: Date.now()
  };

  // Helpers
  function formatMoney(amount) {
    return '$' + Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function randomToken(prefix = 'TX') {
    const hex = Math.random().toString(16).substring(2, 8).toUpperCase();
    return `${prefix}_${hex}`;
  }

  function formatTime(epochSec) {
    const d = epochSec ? new Date(epochSec * 1000) : new Date();
    return d.toTimeString().split(' ')[0];
  }

  // ============================================================================
  // NAVIGATION CONTROLLER
  // ============================================================================

  function switchView(targetViewId) {
    if (!document.getElementById(targetViewId)) return;

    // Update active nav link
    document.querySelectorAll('.sidebar-nav .nav-link').forEach(link => {
      if (link.getAttribute('data-target') === targetViewId) {
        link.classList.add('active');
      } else {
        link.classList.remove('active');
      }
    });

    // Update visible page view
    document.querySelectorAll('.view-section').forEach(view => {
      if (view.id === targetViewId) {
        view.classList.add('active');
      } else {
        view.classList.remove('active');
      }
    });

    // Update Breadcrumbs
    const title = VIEW_TITLES[targetViewId] || 'Dashboard';
    document.getElementById('breadcrumb-current-view').textContent = title;
    state.currentView = targetViewId;

    // Auto-refresh data when viewing DLQ
    if (targetViewId === 'view-dlq') {
      refreshDlq();
    }
  }

  // ============================================================================
  // API CALLS
  // ============================================================================

  async function postEvaluate(payload) {
    const resp = await fetch(`${API_BASE}/api/evaluate`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload)
    });
    if (!resp.ok) {
      throw new Error(`Screening failed: HTTP ${resp.status}`);
    }
    return await resp.json();
  }

  async function fetchStats() {
    try {
      const resp = await fetch(`${API_BASE}/api/stats`);
      if (!resp.ok) return null;
      return await resp.json();
    } catch (e) {
      return null;
    }
  }

  async function fetchDlq() {
    try {
      const resp = await fetch(`${API_BASE}/api/dlq`);
      if (!resp.ok) return null;
      return await resp.json();
    } catch (e) {
      return null;
    }
  }

  async function postSimulate(count) {
    const resp = await fetch(`${API_BASE}/api/simulate-stream`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ event_count: count })
    });
    if (!resp.ok) {
      throw new Error(`Simulation failed: HTTP ${resp.status}`);
    }
    return await resp.json();
  }

  // ============================================================================
  // RENDERERS
  // ============================================================================

  function updateOverviewKpis(stats) {
    if (!stats) return;

    const total = stats.total_processed || 0;
    const approved = stats.total_approved || 0;
    const flagged = stats.total_flagged || 0;
    const rejected = stats.total_rejected || 0;
    const dlq = stats.dlq_count || 0;

    document.getElementById('ov-total').textContent = total.toLocaleString();
    const elapsedSec = (Date.now() - state.startTime) / 1000;
    const rate = total > 0 ? (total / Math.max(1, elapsedSec)).toFixed(1) : 0;
    document.getElementById('ov-rate').textContent = `${rate} payments / sec`;

    document.getElementById('ov-approved').textContent = approved.toLocaleString();
    document.getElementById('ov-approved-pct').textContent = total ? `${((approved / total) * 100).toFixed(1)}% clean traffic` : '0.0% clean traffic';

    document.getElementById('ov-flagged').textContent = flagged.toLocaleString();
    document.getElementById('ov-flagged-pct').textContent = total ? `${((flagged / total) * 100).toFixed(1)}% anomalous` : '0.0% anomalous';

    document.getElementById('ov-rejected').textContent = rejected.toLocaleString();
    document.getElementById('ov-rejected-pct').textContent = total ? `${((rejected / total) * 100).toFixed(1)}% blocked` : '0.0% blocked';

    // Sidebar DLQ badge
    document.getElementById('sidebar-dlq-badge').textContent = dlq;
  }

  function renderScreenerResult(data) {
    const banner = document.getElementById('wb-verdict-banner');
    const title = document.getElementById('wb-verdict-title');
    const desc = document.getElementById('wb-verdict-desc');
    const scoreBadge = document.getElementById('wb-score-badge');
    const latencyPill = document.getElementById('wb-latency-pill');

    latencyPill.textContent = `${data.processing_time_micros} µs response`;
    scoreBadge.textContent = `Risk Score: ${data.risk_score.toFixed(1)} / 100`;

    // Plain English decision translations
    if (data.decision === 'APPROVED') {
      banner.style.backgroundColor = 'var(--color-green-bg)';
      banner.style.borderColor = 'rgba(16, 185, 129, 0.4)';
      title.className = 'verdict-title color-green';
      title.textContent = '✅ PAYMENT APPROVED';
      desc.textContent = `Safe transaction of ${formatMoney(data.amount_dollars)} from Account ${data.account_id}. No suspicious anomalies detected.`;
      scoreBadge.className = 'scenario-badge-pill badge-approved';
    } else if (data.decision === 'FLAGGED_FOR_REVIEW') {
      banner.style.backgroundColor = 'var(--color-amber-bg)';
      banner.style.borderColor = 'rgba(245, 158, 11, 0.4)';
      title.className = 'verdict-title color-amber';
      title.textContent = '⚠️ FLAGGED FOR SUSPICIOUS ACTIVITY';
      desc.textContent = `Payment flagged due to unusual behavior (${data.reasons.join(', ')}). Requires secondary verification.`;
      scoreBadge.className = 'scenario-badge-pill badge-flagged';
    } else if (data.decision === 'REJECTED') {
      banner.style.backgroundColor = 'var(--color-red-bg)';
      banner.style.borderColor = 'rgba(239, 68, 68, 0.4)';
      title.className = 'verdict-title color-red';
      title.textContent = '🛑 HARD BLOCKED / FRAUD DETECTED';
      desc.textContent = `Payment automatically blocked. Reason: ${data.reasons.join(', ')}.`;
      scoreBadge.className = 'scenario-badge-pill badge-rejected';
    } else if (data.decision === 'DLQ_ROUTED') {
      banner.style.backgroundColor = 'var(--color-purple-bg)';
      banner.style.borderColor = 'rgba(168, 85, 247, 0.4)';
      title.className = 'verdict-title color-purple';
      title.textContent = '🛡️ DOWNSTREAM FAILURE — QUARANTINED TO DLQ';
      desc.textContent = 'The bank or downstream scoring API timed out. Evaluated 3 retries with exponential backoff and safely stored in DLQ.';
      scoreBadge.className = 'scenario-badge-pill badge-purple';
    }

    // Step 1: Idempotency
    const s1 = document.getElementById('step-1-status');
    if (data.is_idempotent_hit) {
      s1.className = 'step-pill-right badge-approved';
      s1.textContent = 'CACHE HIT (0ms)';
    } else {
      s1.className = 'step-pill-right badge-blue';
      s1.textContent = 'UNIQUE TOKEN';
    }

    // Step 2: Velocity
    const s2 = document.getElementById('step-2-status');
    const vel = data.velocity_count;
    s2.textContent = `${vel} tx in 60s`;
    if (vel > 5) {
      s2.className = 'step-pill-right badge-rejected';
    } else if (vel > 3) {
      s2.className = 'step-pill-right badge-flagged';
    } else {
      s2.className = 'step-pill-right badge-approved';
    }

    // Step 3: Risk Score
    const s3 = document.getElementById('step-3-status');
    s3.textContent = `Score: ${data.risk_score.toFixed(1)}`;
    if (data.risk_score >= 75) s3.className = 'step-pill-right badge-rejected';
    else if (data.risk_score >= 40) s3.className = 'step-pill-right badge-flagged';
    else s3.className = 'step-pill-right badge-approved';

    // Step 4: Dispatch
    const s4 = document.getElementById('step-4-status');
    if (data.decision === 'DLQ_ROUTED') {
      s4.className = 'step-pill-right badge-purple';
      s4.textContent = 'QUARANTINED (DLQ)';
    } else {
      s4.className = 'step-pill-right badge-approved';
      s4.textContent = 'COMMITTED';
    }

    // Reasons box
    document.getElementById('wb-reasons-box').textContent = data.reasons && data.reasons.length
      ? data.reasons.join(' • ')
      : 'All heuristics normal.';

    // Push into stream feeds
    pushTransactionToTables({
      time: formatTime(),
      decision: data.decision,
      token: data.transaction_id,
      account: data.account_id,
      amount: formatMoney(data.amount_dollars),
      country: document.getElementById('wb-country').value,
      velocity: data.velocity_count,
      score: data.risk_score.toFixed(1),
      latency: `${data.processing_time_micros} µs`
    });
  }

  function pushTransactionToTables(ev) {
    let badgeClass = 'badge-approved';
    if (ev.decision === 'FLAGGED_FOR_REVIEW') badgeClass = 'badge-flagged';
    else if (ev.decision === 'REJECTED') badgeClass = 'badge-rejected';
    else if (ev.decision === 'DLQ_ROUTED') badgeClass = 'badge-purple';

    const trHtml = `
      <td>${ev.time}</td>
      <td><span class="scenario-badge-pill ${badgeClass}">${ev.decision.replace(/_/g, ' ')}</span></td>
      <td><code>${ev.token}</code></td>
      <td>${ev.account}</td>
      <td>${ev.amount}</td>
      <td>${ev.country}</td>
      <td>${ev.velocity}</td>
      <td>${ev.latency}</td>
    `;

    // 1. Overview recent table
    const ovTbody = document.getElementById('overview-recent-tbody');
    const ovEmpty = ovTbody.querySelector('.empty-state-row');
    if (ovEmpty) ovEmpty.remove();

    const ovTr = document.createElement('tr');
    ovTr.innerHTML = trHtml;
    ovTbody.insertBefore(ovTr, ovTbody.firstChild);
    if (ovTbody.children.length > 10) ovTbody.removeChild(ovTbody.lastChild);

    // 2. Full stream table
    const streamTbody = document.getElementById('stream-feed-tbody');
    const streamEmpty = streamTbody.querySelector('.empty-state-row');
    if (streamEmpty) streamEmpty.remove();

    const fullTr = document.createElement('tr');
    fullTr.innerHTML = `
      <td>${ev.time}</td>
      <td><span class="scenario-badge-pill ${badgeClass}">${ev.decision.replace(/_/g, ' ')}</span></td>
      <td><code>${ev.token}</code></td>
      <td>${ev.account}</td>
      <td>${ev.amount}</td>
      <td>${ev.country}</td>
      <td>${ev.velocity}</td>
      <td>${ev.score}</td>
      <td>${ev.latency}</td>
    `;
    streamTbody.insertBefore(fullTr, streamTbody.firstChild);
    if (streamTbody.children.length > 100) streamTbody.removeChild(streamTbody.lastChild);
  }

  async function refreshDlq() {
    const data = await fetchDlq();
    const tbody = document.getElementById('dlq-view-tbody');
    if (!tbody) return;

    if (!data || !data.items || data.items.length === 0) {
      tbody.innerHTML = `
        <tr class="empty-state-row">
          <td colspan="6">Dead Letter Queue is empty. All transactions are processing normally!</td>
        </tr>
      `;
      document.getElementById('sidebar-dlq-badge').textContent = '0';
      return;
    }

    document.getElementById('sidebar-dlq-badge').textContent = data.count;

    tbody.innerHTML = data.items.map(item => `
      <tr>
        <td>${item.timestamp_iso}</td>
        <td><code>${item.transaction_id}</code></td>
        <td>${item.account_id}</td>
        <td>${formatMoney(item.amount_dollars)}</td>
        <td><span class="scenario-badge-pill badge-flagged">${item.retry_count} retries</span></td>
        <td style="color: var(--color-red);">${item.error_reason}</td>
      </tr>
    `).join('');
  }

  // ============================================================================
  // WORKFLOWS & ACTIONS
  // ============================================================================

  async function runScenario(scenarioKey) {
    const sc = SCENARIOS[scenarioKey];
    if (!sc) return;

    // Switch to screener workbench so user sees the visual execution
    switchView('view-screener');

    document.getElementById('wb-account').value = sc.account;
    document.getElementById('wb-amount').value = sc.amount;
    document.getElementById('wb-country').value = sc.country;
    document.getElementById('wb-prev-country').value = sc.prevCountry;
    document.getElementById('wb-simulate-failure').checked = sc.failure;

    if (sc.burst > 1) {
      for (let i = 0; i < sc.burst; i++) {
        const token = `${sc.account}_BURST_${i + 1}`;
        document.getElementById('wb-token').value = token;
        const payload = {
          transaction_id: token,
          account_id: sc.account,
          amount_cents: Math.round(parseFloat(sc.amount) * 100),
          country_code: sc.country,
          previous_country: sc.prevCountry,
          simulate_failure: false
        };
        const res = await postEvaluate(payload);
        renderScreenerResult(res);
      }
    } else {
      const token = sc.fixedToken || randomToken(`TX_${scenarioKey.toUpperCase()}`);
      document.getElementById('wb-token').value = token;
      const payload = {
        transaction_id: token,
        account_id: sc.account,
        amount_cents: Math.round(parseFloat(sc.amount) * 100),
        country_code: sc.country,
        previous_country: sc.prevCountry,
        simulate_failure: sc.failure
      };
      const res = await postEvaluate(payload);
      renderScreenerResult(res);
    }

    const stats = await fetchStats();
    updateOverviewKpis(stats);
  }

  async function handleScreenerForm(e) {
    if (e) e.preventDefault();
    const btn = document.getElementById('wb-btn-submit');
    btn.disabled = true;
    btn.textContent = 'Checking with VortexFlow Engine...';

    const token = document.getElementById('wb-token').value.trim();
    const account = document.getElementById('wb-account').value.trim();
    const amountVal = parseFloat(document.getElementById('wb-amount').value);
    const country = document.getElementById('wb-country').value;
    const prevCountry = document.getElementById('wb-prev-country').value;
    const failure = document.getElementById('wb-simulate-failure').checked;

    const payload = {
      transaction_id: token,
      account_id: account,
      amount_cents: Math.round(amountVal * 100),
      country_code: country,
      previous_country: prevCountry === country ? null : prevCountry,
      simulate_failure: failure
    };

    try {
      const res = await postEvaluate(payload);
      renderScreenerResult(res);
      const stats = await fetchStats();
      updateOverviewKpis(stats);
    } catch (err) {
      alert('Screening error: ' + err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = '🛡️ Run Fraud Screening Check';
    }
  }

  function toggleLiveStream() {
    const btn = document.getElementById('btn-stream-toggle');
    const lbl = document.getElementById('stream-status-text');

    if (state.isStreaming) {
      clearInterval(state.streamTimer);
      state.isStreaming = false;
      btn.textContent = '▶ Start Real-Time Stream';
      btn.className = 'btn btn-primary';
      lbl.textContent = 'Stream is currently paused. Click "Start Real-Time Stream" to run.';
    } else {
      state.isStreaming = true;
      btn.textContent = '⏸ Pause Stream';
      btn.className = 'btn btn-secondary';
      lbl.textContent = '🟢 Stream running live (~5 simulated payments / second).';

      state.streamTimer = setInterval(async () => {
        try {
          const res = await postSimulate(5);
          if (res.events_sample) {
            res.events_sample.forEach(ev => {
              pushTransactionToTables({
                time: formatTime(),
                decision: ev.decision,
                token: ev.transaction_id,
                account: ev.account_id,
                amount: formatMoney(ev.amount_dollars),
                country: ev.country,
                velocity: ev.velocity,
                score: ev.score.toFixed(1),
                latency: `${ev.latency_micros} µs`
              });
            });
          }
          const stats = await fetchStats();
          updateOverviewKpis(stats);
        } catch (e) {
          console.error(e);
        }
      }, 1000);
    }
  }

  async function runBenchmark(size) {
    const msg = document.getElementById('bench-status-msg');
    msg.textContent = `Running test with ${size} simultaneous payments...`;

    try {
      const data = await postSimulate(size);
      document.getElementById('bench-speed').textContent = Number(data.throughput_events_per_sec).toLocaleString();
      document.getElementById('bench-time').textContent = `${data.elapsed_seconds}s`;
      document.getElementById('bench-p50').textContent = `${data.p50_latency_micros} µs`;
      document.getElementById('bench-p95').textContent = `${data.p95_latency_micros} µs`;
      document.getElementById('bench-p99').textContent = `${data.p99_latency_micros} µs`;

      const total = data.total_processed;
      const appPct = (data.approved_count / total) * 100;
      const flagPct = (data.flagged_count / total) * 100;
      const rejPct = (data.rejected_count / total) * 100;

      document.getElementById('dist-seg-app').style.width = `${appPct}%`;
      document.getElementById('dist-seg-flag').style.width = `${flagPct}%`;
      document.getElementById('dist-seg-rej').style.width = `${rejPct}%`;

      document.getElementById('dist-count-app').textContent = `${data.approved_count} (${appPct.toFixed(1)}%)`;
      document.getElementById('dist-count-flag').textContent = `${data.flagged_count} (${flagPct.toFixed(1)}%)`;
      document.getElementById('dist-count-rej').textContent = `${data.rejected_count} (${rejPct.toFixed(1)}%)`;

      msg.textContent = `Completed ${total} payments in ${data.elapsed_seconds}s (${data.throughput_events_per_sec} tx/s)!`;

      const stats = await fetchStats();
      updateOverviewKpis(stats);
    } catch (err) {
      msg.textContent = `Benchmark failed: ${err.message}`;
    }
  }

  // ============================================================================
  // EVENT LISTENERS INITIALIZATION
  // ============================================================================

  function init() {
    // Sidebar nav links
    document.querySelectorAll('.sidebar-nav .nav-link').forEach(link => {
      link.addEventListener('click', () => {
        const target = link.getAttribute('data-target');
        switchView(target);
      });
    });

    // Shortcuts in cards
    document.querySelectorAll('.nav-shortcut').forEach(btn => {
      btn.addEventListener('click', () => {
        const target = btn.getAttribute('data-target');
        switchView(target);
      });
    });

    // Quick Test header button
    document.getElementById('btn-quick-test').addEventListener('click', () => {
      runScenario('coffee');
    });

    // Scenario cards in Overview
    document.querySelectorAll('.scenario-card').forEach(card => {
      card.addEventListener('click', () => {
        const scenario = card.getAttribute('data-scenario');
        runScenario(scenario);
      });
    });

    // Screener Form submit
    document.getElementById('form-screen-workbench').addEventListener('submit', handleScreenerForm);

    // Random Token generator
    document.getElementById('wb-btn-random').addEventListener('click', () => {
      document.getElementById('wb-token').value = randomToken('TX');
    });

    // Live Stream controls
    document.getElementById('btn-stream-toggle').addEventListener('click', toggleLiveStream);
    document.getElementById('btn-stream-clear').addEventListener('click', () => {
      document.getElementById('stream-feed-tbody').innerHTML = `
        <tr class="empty-state-row"><td colspan="9">Feed cleared.</td></tr>
      `;
    });

    // Benchmark Run buttons
    document.querySelectorAll('.btn-run-bench').forEach(btn => {
      btn.addEventListener('click', () => {
        const size = parseInt(btn.getAttribute('data-size'), 10);
        runBenchmark(size);
      });
    });

    // DLQ controls
    document.getElementById('btn-dlq-refresh').addEventListener('click', refreshDlq);
    document.getElementById('btn-dlq-clear').addEventListener('click', async () => {
      await fetch(`${API_BASE}/api/dlq/clear`, { method: 'POST' });
      refreshDlq();
      const stats = await fetchStats();
      updateOverviewKpis(stats);
    });

    // Reset Gateway state
    document.getElementById('btn-reset-state').addEventListener('click', async () => {
      if (confirm('Reset in-memory deduplication and velocity windows?')) {
        await fetch(`${API_BASE}/api/reset`, { method: 'POST' });
        const stats = await fetchStats();
        updateOverviewKpis(stats);
        refreshDlq();
        alert('VortexFlow in-memory state reset successfully.');
      }
    });

    // Initialize first token & poll KPIs
    document.getElementById('wb-token').value = randomToken('TX');
    fetchStats().then(updateOverviewKpis);
    fetchDlq();

    setInterval(() => {
      fetchStats().then(updateOverviewKpis);
    }, 3000);
  }

  window.addEventListener('DOMContentLoaded', init);

})();
