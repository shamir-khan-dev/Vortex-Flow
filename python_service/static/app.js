/* ==============================================================================
   VORTEXFLOW CONSOLE - FRONTEND CLIENT CONTROLLER
   Full interactive control for transaction screening, sliding window velocity,
   idempotency deduplication, DLQ quarantine, and load benchmark execution.
   ============================================================================== */

(function () {
  'use strict';

  const API_BASE = window.location.origin;

  // Application State
  const state = {
    isStreaming: false,
    streamTimer: null,
    lastToken: null
  };

  // DOM Cache
  const el = {
    // KPIs
    kpiTotal: document.getElementById('kpi-total-processed'),
    kpiApproved: document.getElementById('kpi-approved'),
    kpiFlagged: document.getElementById('kpi-flagged'),
    kpiRejected: document.getElementById('kpi-rejected'),
    kpiAccounts: document.getElementById('kpi-active-accounts'),
    kpiDlq: document.getElementById('kpi-dlq-count'),
    btnResetGateway: document.getElementById('btn-reset-gateway'),

    // Screener Form
    form: document.getElementById('screener-form'),
    inputTxId: document.getElementById('input-tx-id'),
    btnRandomTx: document.getElementById('btn-random-tx'),
    inputAccId: document.getElementById('input-acc-id'),
    inputAmount: document.getElementById('input-amount'),
    selectCountry: document.getElementById('select-country'),
    selectPrevCountry: document.getElementById('select-prev-country'),
    checkFailure: document.getElementById('check-failure'),
    btnSubmit: document.getElementById('btn-submit-tx'),

    // Pipeline Steps
    latencyBadge: document.getElementById('eval-latency-badge'),
    stage1Badge: document.getElementById('stage-1-badge'),
    stage2Badge: document.getElementById('stage-2-badge'),
    stage3Badge: document.getElementById('stage-3-badge'),
    stage4Badge: document.getElementById('stage-4-badge'),
    verdictPill: document.getElementById('outcome-verdict-pill'),
    scoreVal: document.getElementById('outcome-score-val'),
    barTicket: document.getElementById('bar-ticket'),
    ptsTicket: document.getElementById('pts-ticket'),
    barVelocity: document.getElementById('bar-velocity'),
    ptsVelocity: document.getElementById('pts-velocity'),
    barGeo: document.getElementById('bar-geo'),
    ptsGeo: document.getElementById('pts-geo'),
    reasonsList: document.getElementById('outcome-reasons-list'),

    // Stream Table
    streamTbody: document.getElementById('stream-table-body'),
    btnToggleStream: document.getElementById('btn-toggle-stream'),
    btnClearTable: document.getElementById('btn-clear-table'),
    streamRateLbl: document.getElementById('stream-rate-lbl'),

    // Benchmark
    benchThroughput: document.getElementById('bench-val-throughput'),
    benchDuration: document.getElementById('bench-val-duration'),
    benchP50: document.getElementById('bench-val-p50'),
    benchP95: document.getElementById('bench-val-p95'),
    benchP99: document.getElementById('bench-val-p99'),
    segApp: document.getElementById('seg-approved'),
    segFlag: document.getElementById('seg-flagged'),
    segRej: document.getElementById('seg-rejected'),
    cntApp: document.getElementById('legend-approved-cnt'),
    cntFlag: document.getElementById('legend-flagged-cnt'),
    cntRej: document.getElementById('legend-rejected-cnt'),
    benchStatus: document.getElementById('bench-status'),

    // Subtabs & DLQ
    accountsGrid: document.getElementById('accounts-grid'),
    dlqTbody: document.getElementById('dlq-table-body'),
    btnRefreshDlq: document.getElementById('btn-refresh-dlq'),
    btnClearDlq: document.getElementById('btn-clear-dlq'),

    // Preset & Tab Buttons
    presetBtns: document.querySelectorAll('.preset-btn'),
    tabBtns: document.querySelectorAll('.tab-btn'),
    subtabBtns: document.querySelectorAll('.sub-tab-btn')
  };

  // Utilities
  function generateToken(prefix = 'TX') {
    const hex = Math.random().toString(16).substring(2, 8).toUpperCase();
    return `${prefix}_${hex}`;
  }

  function formatDollars(amount) {
    return '$' + Number(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }

  function nowTimeStr() {
    return new Date().toTimeString().split(' ')[0];
  }

  // ============================================================================
  // EVALUATION API
  // ============================================================================

  async function evaluateTransaction(payload) {
    try {
      const resp = await fetch(`${API_BASE}/api/evaluate`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      if (!resp.ok) {
        throw new Error(`HTTP error ${resp.status}`);
      }
      return await resp.json();
    } catch (err) {
      console.error('API Error:', err);
      throw err;
    }
  }

  function renderEvaluationResults(res) {
    state.lastToken = res.transaction_id;

    // Latency
    el.latencyBadge.textContent = `${res.processing_time_micros} µs latency`;

    // Stage 1: Idempotency
    if (res.is_idempotent_hit) {
      el.stage1Badge.className = 'stage-status-badge badge-success';
      el.stage1Badge.textContent = 'CACHE HIT (0ms)';
    } else {
      el.stage1Badge.className = 'stage-status-badge badge-active';
      el.stage1Badge.textContent = 'CACHE MISS (New)';
    }

    // Stage 2: Sliding Window Velocity
    const vel = res.velocity_count;
    el.stage2Badge.textContent = `${vel} tx in 60s`;
    if (vel > 5) {
      el.stage2Badge.className = 'stage-status-badge badge-danger';
    } else if (vel > 3) {
      el.stage2Badge.className = 'stage-status-badge badge-warn';
    } else {
      el.stage2Badge.className = 'stage-status-badge badge-success';
    }

    // Stage 3: Risk Score
    el.stage3Badge.textContent = `SCORE: ${res.risk_score.toFixed(1)}`;
    if (res.risk_score >= 75.0) {
      el.stage3Badge.className = 'stage-status-badge badge-danger';
    } else if (res.risk_score >= 40.0) {
      el.stage3Badge.className = 'stage-status-badge badge-warn';
    } else {
      el.stage3Badge.className = 'stage-status-badge badge-success';
    }

    // Stage 4: DLQ / Dispatch
    if (res.decision === 'DLQ_ROUTED') {
      el.stage4Badge.className = 'stage-status-badge badge-danger';
      el.stage4Badge.textContent = 'ROUTED TO DLQ';
    } else {
      el.stage4Badge.className = 'stage-status-badge badge-success';
      el.stage4Badge.textContent = 'COMMITTED';
    }

    // Verdict Banner
    el.verdictPill.textContent = res.decision.replace(/_/g, ' ');
    if (res.decision === 'APPROVED') {
      el.verdictPill.className = 'verdict-pill verdict-approved';
    } else if (res.decision === 'FLAGGED_FOR_REVIEW') {
      el.verdictPill.className = 'verdict-pill verdict-flagged';
    } else if (res.decision === 'REJECTED') {
      el.verdictPill.className = 'verdict-pill verdict-rejected';
    } else if (res.decision === 'DLQ_ROUTED') {
      el.verdictPill.className = 'verdict-pill verdict-dlq';
    }

    el.scoreVal.textContent = res.risk_score.toFixed(1);

    // Factor Breakdown Bars & Points
    let ticketPts = 0;
    if (res.reasons.some(r => r.includes('10X'))) ticketPts = 35;
    else if (res.reasons.some(r => r.includes('4X'))) ticketPts = 20;
    else if (res.reasons.some(r => r.includes('2X'))) ticketPts = 10;
    el.barTicket.style.width = `${Math.min(100, (ticketPts / 35) * 100)}%`;
    el.ptsTicket.textContent = `+${ticketPts}`;

    let velPts = 0;
    if (res.reasons.some(r => r.includes('CRITICAL_SPIKE'))) velPts = 50;
    else if (res.reasons.some(r => r.includes('ELEVATED'))) velPts = 40;
    else if (vel > 1) velPts = 15;
    el.barVelocity.style.width = `${Math.min(100, (velPts / 50) * 100)}%`;
    el.ptsVelocity.textContent = `+${velPts}`;

    let geoPts = 0;
    if (res.reasons.some(r => r.includes('SANCTIONED'))) geoPts = 25;
    else if (res.reasons.some(r => r.includes('CROSS_BORDER'))) geoPts = 15;
    el.barGeo.style.width = `${Math.min(100, (geoPts / 25) * 100)}%`;
    el.ptsGeo.textContent = `+${geoPts}`;

    // Reasons List
    el.reasonsList.innerHTML = '';
    res.reasons.forEach(reason => {
      const li = document.createElement('li');
      li.textContent = reason;
      el.reasonsList.appendChild(li);
    });

    // Append to live feed table
    appendFeedRow({
      time: nowTimeStr(),
      token: res.transaction_id,
      account: res.account_id,
      amount: res.amount_dollars,
      country: el.selectCountry.value,
      velocity: res.velocity_count,
      decision: res.decision,
      latency: `${res.processing_time_micros} µs`
    });

    refreshVitals();
  }

  // ============================================================================
  // PRESET SCENARIO ACTIONS
  // ============================================================================

  const presets = {
    coffee: {
      account: 'ACC_COFFEE_LOVER_12',
      amount: 4.50,
      country: 'US',
      prevCountry: 'US',
      failure: false
    },
    velocity: {
      account: 'ACC_BURST_BOT_01',
      amount: 22.00,
      country: 'US',
      prevCountry: 'US',
      failure: false,
      burstCount: 6
    },
    whale: {
      account: 'ACC_INSTITUTIONAL_99',
      amount: 75000.00,
      country: 'US',
      prevCountry: 'US',
      failure: false
    },
    sanction: {
      account: 'ACC_SUSPECT_ENTITY_04',
      amount: 1400.00,
      country: 'KP',
      prevCountry: 'US',
      failure: false
    },
    geojump: {
      account: 'ACC_TRAVELER_88',
      amount: 250.00,
      country: 'CA',
      prevCountry: 'US',
      failure: false
    },
    idempotent: {
      account: 'ACC_RETRY_PAYMENT_77',
      amount: 55.00,
      country: 'US',
      prevCountry: 'US',
      failure: false,
      fixedToken: 'TX_IDEMPOTENT_RETRY_777'
    },
    timeout: {
      account: 'ACC_FAULTY_TIMEOUT_01',
      amount: 195.00,
      country: 'US',
      prevCountry: 'US',
      failure: true
    }
  };

  async function handlePreset(key) {
    const p = presets[key];
    if (!p) return;

    el.inputAccId.value = p.account;
    el.inputAmount.value = p.amount.toFixed(2);
    el.selectCountry.value = p.country;
    el.selectPrevCountry.value = p.prevCountry;
    el.checkFailure.checked = !!p.failure;

    if (p.fixedToken) {
      el.inputTxId.value = p.fixedToken;
    } else {
      el.inputTxId.value = generateToken(`TX_${key.toUpperCase()}`);
    }

    if (p.burstCount) {
      for (let i = 0; i < p.burstCount; i++) {
        const token = `${el.inputTxId.value}_${i + 1}`;
        el.inputTxId.value = token;
        const payload = {
          transaction_id: token,
          account_id: p.account,
          amount_cents: Math.round(p.amount * 100),
          country_code: p.country,
          previous_country: p.prevCountry,
          simulate_failure: false
        };
        const res = await evaluateTransaction(payload);
        renderEvaluationResults(res);
      }
    } else {
      const payload = {
        transaction_id: el.inputTxId.value,
        account_id: p.account,
        amount_cents: Math.round(p.amount * 100),
        country_code: p.country,
        previous_country: p.prevCountry,
        simulate_failure: p.failure
      };
      const res = await evaluateTransaction(payload);
      renderEvaluationResults(res);
    }
  }

  // ============================================================================
  // STREAM ACTIVITY FEED
  // ============================================================================

  function appendFeedRow(ev) {
    const empty = el.streamTbody.querySelector('.empty-row');
    if (empty) empty.remove();

    const tr = document.createElement('tr');

    let badgeClass = 'badge-success';
    if (ev.decision === 'FLAGGED_FOR_REVIEW') badgeClass = 'badge-warn';
    else if (ev.decision === 'REJECTED') badgeClass = 'badge-danger';
    else if (ev.decision === 'DLQ_ROUTED') badgeClass = 'badge-pending';

    tr.innerHTML = `
      <td>${ev.time}</td>
      <td title="${ev.token}"><b>${ev.token}</b></td>
      <td>${ev.account}</td>
      <td>${formatDollars(ev.amount)}</td>
      <td>${ev.country}</td>
      <td>${ev.velocity}</td>
      <td><span class="table-badge ${badgeClass}">${ev.decision.replace(/_/g, ' ')}</span></td>
      <td>${ev.latency}</td>
    `;

    el.streamTbody.insertBefore(tr, el.streamTbody.firstChild);

    if (el.streamTbody.children.length > 75) {
      el.streamTbody.removeChild(el.streamTbody.lastChild);
    }
  }

  function toggleStream() {
    if (state.isStreaming) {
      clearInterval(state.streamTimer);
      state.isStreaming = false;
      el.btnToggleStream.textContent = '▶ Start Live Stream';
      el.btnToggleStream.className = 'btn btn-primary btn-sm';
      el.streamRateLbl.textContent = 'Stream: Paused';
    } else {
      state.isStreaming = true;
      el.btnToggleStream.textContent = '❚❚ Pause Stream';
      el.btnToggleStream.className = 'btn btn-secondary btn-sm';
      el.streamRateLbl.textContent = 'Stream: Active (~5 tx/sec)';

      state.streamTimer = setInterval(async () => {
        try {
          const resp = await fetch(`${API_BASE}/api/simulate-stream`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ event_count: 5 })
          });
          if (resp.ok) {
            const data = await resp.json();
            if (data.events_sample) {
              data.events_sample.forEach(item => {
                appendFeedRow({
                  time: nowTimeStr(),
                  token: item.transaction_id,
                  account: item.account_id,
                  amount: item.amount_dollars,
                  country: item.country,
                  velocity: item.velocity,
                  decision: item.decision,
                  latency: `${item.latency_micros} µs`
                });
              });
            }
            refreshVitals();
          }
        } catch (err) {
          console.error('Stream tick error:', err);
        }
      }, 1000);
    }
  }

  // ============================================================================
  // LOAD BENCHMARK HARNESS
  // ============================================================================

  async function runBenchmark(count) {
    el.benchStatus.textContent = `Running benchmark with ${count} simulated events...`;
    el.benchThroughput.textContent = 'Calculating...';
    el.benchDuration.textContent = '...';
    el.benchP50.textContent = '...';
    el.benchP95.textContent = '...';
    el.benchP99.textContent = '...';

    try {
      const resp = await fetch(`${API_BASE}/api/simulate-stream`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ event_count: count })
      });
      const data = await resp.json();

      el.benchThroughput.textContent = Number(data.throughput_events_per_sec).toLocaleString();
      el.benchDuration.textContent = `${data.elapsed_seconds}s`;
      el.benchP50.textContent = `${data.p50_latency_micros} µs`;
      el.benchP95.textContent = `${data.p95_latency_micros} µs`;
      el.benchP99.textContent = `${data.p99_latency_micros} µs`;

      el.cntApp.textContent = data.approved_count;
      el.cntFlag.textContent = data.flagged_count;
      el.cntRej.textContent = data.rejected_count;

      const total = data.total_processed;
      const appPct = (data.approved_count / total) * 100;
      const flagPct = (data.flagged_count / total) * 100;
      const rejPct = (data.rejected_count / total) * 100;

      el.segApp.style.width = `${appPct}%`;
      el.segFlag.style.width = `${flagPct}%`;
      el.segRej.style.width = `${rejPct}%`;

      el.benchStatus.textContent = `Completed ${total} events in ${data.elapsed_seconds}s (${data.throughput_events_per_sec} tx/sec).`;

      if (data.events_sample) {
        data.events_sample.forEach(item => {
          appendFeedRow({
            time: nowTimeStr(),
            token: item.transaction_id,
            account: item.account_id,
            amount: item.amount_dollars,
            country: item.country,
            velocity: item.velocity,
            decision: item.decision,
            latency: `${item.latency_micros} µs`
          });
        });
      }

      refreshVitals();
    } catch (err) {
      console.error('Benchmark failed:', err);
      el.benchStatus.textContent = 'Benchmark execution failed.';
    }
  }

  // ============================================================================
  // VITALS & SUBTABS REFRESH
  // ============================================================================

  async function refreshVitals() {
    try {
      const resp = await fetch(`${API_BASE}/api/stats`);
      if (!resp.ok) return;
      const stats = await resp.json();

      el.kpiTotal.textContent = stats.total_processed.toLocaleString();
      el.kpiApproved.textContent = stats.total_approved.toLocaleString();
      el.kpiFlagged.textContent = stats.total_flagged.toLocaleString();
      el.kpiRejected.textContent = stats.total_rejected.toLocaleString();
      el.kpiAccounts.textContent = stats.active_accounts_tracked;
      el.kpiDlq.textContent = stats.dlq_count;

      // Render Active Accounts in Sliding Window Grid
      if (stats.active_accounts && stats.active_accounts.length > 0) {
        el.accountsGrid.innerHTML = '';
        stats.active_accounts.forEach(acc => {
          const card = document.createElement('div');
          card.className = 'account-card';

          let pillClass = 'vel-low';
          if (acc.active_window_txs > 5) pillClass = 'vel-crit';
          else if (acc.active_window_txs > 3) pillClass = 'vel-warn';

          card.innerHTML = `
            <div class="account-card-header">
              <span class="acc-id">${acc.account_id}</span>
              <span class="acc-vel-pill ${pillClass}">${acc.active_window_txs} tx</span>
            </div>
            <div class="acc-meta">Last seen ${acc.last_active_seconds_ago}s ago</div>
          `;
          el.accountsGrid.appendChild(card);
        });
      } else {
        el.accountsGrid.innerHTML = `
          <div class="empty-state">No accounts active in sliding window yet. Run a velocity preset or stream to populate.</div>
        `;
      }
    } catch (err) {
      console.error('Vitals refresh error:', err);
    }
  }

  async function refreshDlq() {
    try {
      const resp = await fetch(`${API_BASE}/api/dlq`);
      if (!resp.ok) return;
      const data = await resp.json();

      el.dlqTbody.innerHTML = '';
      if (!data.items || data.items.length === 0) {
        el.dlqTbody.innerHTML = `
          <tr class="empty-row">
            <td colspan="6">Dead Letter Queue is empty. No faulted transactions quarantined.</td>
          </tr>
        `;
        return;
      }

      data.items.forEach(item => {
        const tr = document.createElement('tr');
        tr.innerHTML = `
          <td>${item.timestamp_iso}</td>
          <td><b>${item.transaction_id}</b></td>
          <td>${item.account_id}</td>
          <td>${formatDollars(item.amount_dollars)}</td>
          <td><span class="table-badge badge-warn">${item.retry_count} retries</span></td>
          <td class="text-rose">${item.error_reason}</td>
        `;
        el.dlqTbody.appendChild(tr);
      });
    } catch (err) {
      console.error('DLQ refresh error:', err);
    }
  }

  // ============================================================================
  // EVENT LISTENERS BINDING
  // ============================================================================

  function init() {
    // Form submission
    el.form.addEventListener('submit', async (e) => {
      e.preventDefault();
      el.btnSubmit.disabled = true;
      el.btnSubmit.textContent = 'Screening...';

      try {
        const payload = {
          transaction_id: el.inputTxId.value.trim(),
          account_id: el.inputAccId.value.trim(),
          amount_cents: Math.round(parseFloat(el.inputAmount.value) * 100),
          country_code: el.selectCountry.value,
          previous_country: el.selectPrevCountry.value || null,
          simulate_failure: el.checkFailure.checked
        };
        const res = await evaluateTransaction(payload);
        renderEvaluationResults(res);
      } catch (err) {
        alert('Transaction evaluation failed: ' + err.message);
      } finally {
        el.btnSubmit.disabled = false;
        el.btnSubmit.textContent = 'Screen Transaction Through Dual-Core Engine';
      }
    });

    // Random Token Button
    el.btnRandomTx.addEventListener('click', () => {
      el.inputTxId.value = generateToken('TX_MANUAL');
    });

    // Reset Gateway State Button
    el.btnResetGateway.addEventListener('click', async () => {
      if (confirm('Reset in-memory idempotency cache and sliding window history?')) {
        await fetch(`${API_BASE}/api/reset`, { method: 'POST' });
        refreshVitals();
        refreshDlq();
      }
    });

    // Presets
    el.presetBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        const key = btn.getAttribute('data-preset');
        handlePreset(key);
      });
    });

    // Top Tabs (Stream vs Benchmark)
    el.tabBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        el.tabBtns.forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.tab-content').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        const target = btn.getAttribute('data-tab');
        document.getElementById(target).classList.add('active');
      });
    });

    // Bottom Subtabs (Windows vs DLQ vs Architecture)
    el.subtabBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        el.subtabBtns.forEach(b => b.classList.remove('active'));
        document.querySelectorAll('.sub-tab-content').forEach(p => p.classList.remove('active'));
        btn.classList.add('active');
        const target = btn.getAttribute('data-subtab');
        document.getElementById(target).classList.add('active');
        if (target === 'dlq-tab') refreshDlq();
      });
    });

    // Stream Controls
    el.btnToggleStream.addEventListener('click', toggleStream);
    el.btnClearTable.addEventListener('click', () => {
      el.streamTbody.innerHTML = `
        <tr class="empty-row">
          <td colspan="8">Feed cleared.</td>
        </tr>
      `;
    });

    // Benchmark Run Buttons
    document.querySelectorAll('.btn-bench-run').forEach(btn => {
      btn.addEventListener('click', () => {
        const count = parseInt(btn.getAttribute('data-count'), 10);
        runBenchmark(count);
      });
    });

    // DLQ Actions
    el.btnRefreshDlq.addEventListener('click', refreshDlq);
    el.btnClearDlq.addEventListener('click', async () => {
      await fetch(`${API_BASE}/api/dlq/clear`, { method: 'POST' });
      refreshDlq();
      refreshVitals();
    });

    // Initial load
    refreshVitals();
    refreshDlq();
    setInterval(refreshVitals, 3000);
  }

  window.addEventListener('DOMContentLoaded', init);
})();
