const state = {
  data: null,
  metric: 'clean_pass',
  heatmapModel: null,
  filters: { model: 'all', runner: 'all', scenario: 'all', outcome: 'all', search: '' },
};

const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => Array.from(root.querySelectorAll(selector));
const fmtPct = (n, d) => (d ? `${Math.round((100 * n) / d)}%` : '—');
const pctNum = (n, d) => (d ? (100 * n) / d : 0);
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const pretty = (value) => JSON.stringify(value, null, 2);
const domId = (value) => String(value).replace(/[^a-zA-Z0-9_-]/g, '_');
const short = (value, limit = 280) => {
  const text = typeof value === 'string' ? value : pretty(value);
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
};

function groupBy(items, keyFn) {
  return items.reduce((acc, item) => {
    const key = keyFn(item);
    (acc[key] ||= []).push(item);
    return acc;
  }, {});
}

function summarize(rows, metric = state.metric) {
  return {
    total: rows.length,
    completed: rows.filter((r) => r.completed).length,
    core_pass: rows.filter((r) => r.core_pass).length,
    clean_pass: rows.filter((r) => r.clean_pass).length,
    metric_pass: rows.filter((r) => r[metric]).length,
    avgDuration: rows.reduce((a, r) => a + (r.duration_seconds || 0), 0) / (rows.length || 1),
    avgToolCalls: rows.reduce((a, r) => a + (r.tool_calls || 0), 0) / (rows.length || 1),
    avgRunCodeCalls: rows.reduce((a, r) => a + (r.run_code_calls || 0), 0) / (rows.length || 1),
  };
}

function runnerLabel(id) {
  return state.data.runners.find((r) => r.id === id)?.label || id;
}

function scenarioLabel(id) {
  return state.data.scenarios.find((s) => s.id === id)?.label || id;
}

const MODEL_LABELS = {
  'qwen3.5-2b': 'Qwen 3.5 2B',
  'qwen3.5-4b': 'Qwen 3.5 4B',
};

function modelLabel(id) {
  return MODEL_LABELS[id] || id;
}

function passColor(pct) {
  if (pct >= 90) return 'var(--green)';
  if (pct >= 60) return 'var(--amber)';
  return 'var(--red)';
}

function bestGroup(filterFn, metric = 'clean_pass') {
  const grouped = groupBy(state.data.judgments.filter(filterFn), (j) => `${j.model}|${j.runner}`);
  return Object.entries(grouped)
    .map(([key, rows]) => {
      const [model, runner] = key.split('|');
      const s = summarize(rows, metric);
      return { model, runner, rows, summary: s, pct: pctNum(s[metric], s.total) };
    })
    .sort((a, b) => b.pct - a.pct || pctNum(b.summary.core_pass, b.summary.total) - pctNum(a.summary.core_pass, a.summary.total))[0];
}

function renderHero() {
  const metricEl = $('#headlineMetric');
  const textEl = $('#headlineText');
  if (!metricEl || !textEl) return;
  const best = bestGroup((j) => j.model === 'qwen3.5-4b', 'clean_pass');
  metricEl.textContent = `${fmtPct(best.summary.clean_pass, best.summary.total)} clean`;
  textEl.textContent = `${modelLabel(best.model)} + ${runnerLabel(best.runner)} is the strongest run in the Qwen 3.5 4B set: high basic correctness with the fewest messy traces.`;
}

function renderTakeaways() {
  const container = $('#takeaways');
  if (!container) return;
  const rows = state.data.judgments;
  const bestOverall = bestGroup((j) => j.model === 'qwen3.5-4b', 'clean_pass');
  const best2 = bestGroup((j) => j.model === 'qwen3.5-2b', 'core_pass');
  const best4Basic = bestGroup((j) => j.model === 'qwen3.5-4b', 'core_pass');
  container.innerHTML = [
    {
      k: `${fmtPct(bestOverall.summary.clean_pass, bestOverall.summary.total)} clean`,
      h: `${modelLabel(bestOverall.model)} · ${runnerLabel(bestOverall.runner)} is best`,
      p: `The strongest model-run combines ${fmtPct(bestOverall.summary.core_pass, bestOverall.summary.total)} basic pass with the cleanest execution profile.`,
    },
    {
      k: `${fmtPct(best2.summary.core_pass, best2.summary.total)} basic`,
      h: 'The Qwen 3.5 2B winner uses a different approach',
      p: `${runnerLabel(best2.runner)} is the best Qwen 3.5 2B setup, while the Qwen 3.5 4B winner is ${runnerLabel(bestOverall.runner)}. Code mode appears to need enough model capability before it pays off.`,
    },
    {
      k: `${fmtPct(best2.summary.clean_pass, best2.summary.total)} clean`,
      h: 'But the best Qwen 3.5 2B run is still not great',
      p: `Even the best Qwen 3.5 2B setup only reaches ${fmtPct(best2.summary.core_pass, best2.summary.total)} basic pass, far below the best Qwen 3.5 4B basic result (${fmtPct(best4Basic.summary.core_pass, best4Basic.summary.total)}).`,
    },
  ]
    .map((t) => `<article class="takeaway"><strong>${esc(t.k)}</strong><h3>${esc(t.h)}</h3><p>${esc(t.p)}</p></article>`)
    .join('');
}

function renderAggregateCards() {
  const container = $('#aggregateCards');
  if (!container) return;
  const by = groupBy(state.data.judgments, (j) => `${j.model}|${j.runner}`);
  const entries = Object.entries(by).sort(([a], [b]) => a.localeCompare(b));
  container.innerHTML = entries
    .map(([key, rows]) => {
      const [model, runner] = key.split('|');
      const s = summarize(rows, state.metric);
      const pct = pctNum(s.metric_pass, s.total);
      const metricName = state.metric === 'core_pass' ? 'basic pass' : state.metric === 'completed' ? 'completed run' : state.metric.replace('_', ' ');
      return `<article class="score-card" style="--score-color:${passColor(pct)}">
        <div class="score-card__top">
          <h3>${esc(modelLabel(model))} · ${esc(runnerLabel(runner))}</h3>
          <span class="score-card__sub">${s.total} attempts</span>
        </div>
        <div class="score-card__metric">${fmtPct(s.metric_pass, s.total)}</div>
        <div class="score-card__sub">${esc(metricName)} · basic ${fmtPct(s.core_pass, s.total)} · clean ${fmtPct(s.clean_pass, s.total)}</div>
      </article>`;
    })
    .join('');
}

function renderHeatmapModelToggle() {
  const container = $('#heatmapModelToggle');
  if (!container) return;
  container.innerHTML = state.data.models
    .map((model) => `<button class="segmented__button ${model === state.heatmapModel ? 'is-active' : ''}" data-heatmap-model="${esc(model)}">${esc(modelLabel(model))}</button>`)
    .join('');
}

function renderHeatmap() {
  const heatmap = $('#heatmap');
  if (!heatmap) return;
  const model = state.heatmapModel || state.data.models[0];
  const scenarios = state.data.scenarios;
  const modelRows = state.data.judgments.filter((j) => j.model === model);
  const columns = state.data.runners
    .map((runner) => [runner.id, modelRows.filter((j) => j.runner === runner.id)])
    .filter(([, attempts]) => attempts.length);
  const caption = $('#heatmapCaption');
  if (caption) caption.textContent = 'Each cell is average score over five attempts.';
  const header = `<tr><th></th>${columns.map(([runner]) => `<th>${esc(runnerLabel(runner))}</th>`).join('')}</tr>`;
  const average = `<tr class="heatmap__average"><th>Average over all scenarios</th>${columns
    .map(([runner, attempts]) => {
      const pass = attempts.filter((j) => j[state.metric]).length;
      const pct = pctNum(pass, attempts.length);
      const title = `${modelLabel(model)} · ${runnerLabel(runner)} average · ${pass}/${attempts.length}`;
      return `<td><span class="heat-cell" style="--pct:${pct.toFixed(1)}" title="${esc(title)}">${fmtPct(pass, attempts.length)}</span></td>`;
    })
    .join('')}</tr>`;
  const body = scenarios
    .map((scenario) => {
      const cells = columns
        .map(([runner, attempts]) => {
          const subset = attempts.filter((j) => j.scenario === scenario.id);
          const pass = subset.filter((j) => j[state.metric]).length;
          const pct = pctNum(pass, subset.length);
          const title = `${scenario.label} · ${modelLabel(model)} · ${runnerLabel(runner)} · ${pass}/${subset.length}`;
          return `<td><span class="heat-cell" style="--pct:${pct.toFixed(1)}" title="${esc(title)}">${fmtPct(pass, subset.length)}</span></td>`;
        })
        .join('');
      return `<tr><th>${esc(scenario.label)}</th>${cells}</tr>`;
    })
    .join('');
  heatmap.innerHTML = `<table>${header}${average}${body}</table>`;
}



function populateFilters() {
  const model = $('#modelFilter');
  const runner = $('#runnerFilter');
  const scenario = $('#scenarioFilter');
  if (!model || !runner || !scenario) return;
  model.innerHTML = `<option value="all">All models</option>${state.data.models.map((m) => `<option value="${esc(m)}">${esc(modelLabel(m))}</option>`).join('')}`;
  runner.innerHTML = `<option value="all">All runners</option>${state.data.runners.map((r) => `<option value="${esc(r.id)}">${esc(r.label)}</option>`).join('')}`;
  scenario.innerHTML = `<option value="all">All scenarios</option>${state.data.scenarios.map((s) => `<option value="${esc(s.id)}">${esc(s.label)}</option>`).join('')}`;
}

function matchesFilters(j) {
  const f = state.filters;
  if (f.model !== 'all' && j.model !== f.model) return false;
  if (f.runner !== 'all' && j.runner !== f.runner) return false;
  if (f.scenario !== 'all' && j.scenario !== f.scenario) return false;
  if (f.outcome === 'core_pass' && !j.core_pass) return false;
  if (f.outcome === 'core_fail' && j.core_pass) return false;
  if (f.outcome === 'clean_pass' && !j.clean_pass) return false;
  if (f.outcome === 'execution_error' && j.completed) return false;
  if (f.search) {
    const trace = state.data.traces[j.id];
    const haystack = `${JSON.stringify(j)} ${JSON.stringify(trace)}`.toLowerCase();
    if (!haystack.includes(f.search.toLowerCase())) return false;
  }
  return true;
}

function outcomeChips(j) {
  return [
    `<span class="chip ${j.completed ? 'chip--good' : 'chip--bad'}">${j.completed ? 'completed run' : 'execution error'}</span>`,
    `<span class="chip ${j.core_pass ? 'chip--good' : 'chip--bad'}">${j.core_pass ? 'logically correct' : 'logic fail'}</span>`,
    `<span class="chip ${j.clean_pass ? 'chip--good' : 'chip--warn'}">${j.clean_pass ? 'production ready' : 'not production ready'}</span>`,
    `<span class="chip">tools ${j.tool_calls}</span>`,
    j.run_code_calls ? `<span class="chip">code ${j.run_code_calls}</span>` : '',
    j.tool_errors ? `<span class="chip chip--warn">tool errors ${j.tool_errors}</span>` : '',
  ].join('');
}

function renderAttemptList() {
  const summary = $('#attemptSummary');
  const list = $('#attemptList');
  if (!summary || !list) return;
  const rows = state.data.judgments.filter(matchesFilters);
  summary.textContent = `${rows.length} attempts shown · ${rows.filter((r) => r.core_pass).length} logically correct · ${rows.filter((r) => r.clean_pass).length} production ready`;
  list.innerHTML = rows
    .sort((a, b) => `${a.model}|${a.runner}|${a.scenario}|${a.trial_index}`.localeCompare(`${b.model}|${b.runner}|${b.scenario}|${b.trial_index}`))
    .map((j) => renderAttemptCard(j))
    .join('');
}

function renderAttemptCard(j) {
  const reasons = (j.reasons || []).length ? `<ul class="reason-list">${j.reasons.map((r) => `<li>${esc(r)}</li>`).join('')}</ul>` : '';
  return `<article class="attempt-card" data-id="${esc(j.id)}">
    <div class="attempt-card__head">
      <div>
        <h3>${esc(modelLabel(j.model))} · ${esc(runnerLabel(j.runner))} · ${esc(j.scenario_label)} · trial ${esc(j.trial_index)}</h3>
        <div class="chips">${outcomeChips(j)}</div>
        ${reasons}
      </div>
      <div class="attempt-card__actions">
        <button class="button trace-toggle" data-id="${esc(j.id)}">Show trace</button>
      </div>
    </div>
    <div class="trace" id="trace-${domId(j.id)}"></div>
  </article>`;
}

function toolCallsTable(calls) {
  if (!calls?.length) return '<p>No tool calls recorded.</p>';
  return `<table class="mini-table"><thead><tr><th>#</th><th>name</th><th>kwargs</th><th>result/error</th></tr></thead><tbody>${calls
    .map((tc, i) => `<tr><td>${i + 1}</td><td>${esc(tc.name)}</td><td><pre>${esc(pretty(tc.kwargs))}</pre></td><td><pre>${esc(tc.error ? `ERROR: ${tc.error.message || pretty(tc.error)}` : short(tc.result, 900))}</pre></td></tr>`)
    .join('')}</tbody></table>`;
}

function codeCallsView(metadata) {
  const calls = metadata?.run_code_calls || [];
  const returns = metadata?.run_code_returns || [];
  if (!calls.length && !returns.length) return '<p>No run_code calls for this runner.</p>';
  return `<table class="mini-table"><thead><tr><th>#</th><th>code</th><th>return</th></tr></thead><tbody>${calls
    .map((c, i) => `<tr><td>${i + 1}</td><td><pre>${esc(c.code || pretty(c))}</pre></td><td><pre>${esc(short(returns[i] || {}, 1600))}</pre></td></tr>`)
    .join('')}</tbody></table>`;
}

function finalView(trace) {
  const att = trace.attempt;
  const meta = att.metadata || {};
  return `<div class="mini-table-wrap"><table class="mini-table"><tbody>
    <tr><th>Status</th><td>${esc(att.status)}</td></tr>
    <tr><th>Execution error</th><td><pre>${esc(att.execution_error ? pretty(att.execution_error) : 'None')}</pre></td></tr>
    <tr><th>Agent output</th><td><pre>${esc(meta.agent_output || '')}</pre></td></tr>
    <tr><th>Usage</th><td><pre>${esc(pretty(meta.usage || {}))}</pre></td></tr>
    <tr><th>Prompt</th><td><pre>${esc(att.prompt || '')}</pre></td></tr>
  </tbody></table></div>`;
}

function tracePane(id, tab = 'tools') {
  const trace = state.data.traces[id];
  if (!trace) return '<div class="trace__body"><p>Trace not found in static data.</p></div>';
  const tabs = [
    ['tools', 'Tool calls'],
    ['code', 'Code calls'],
    ['final', 'Prompt/output'],
    ['raw', 'Raw JSON'],
  ];
  let body = '';
  if (tab === 'tools') body = toolCallsTable(trace.attempt.tool_calls || []);
  if (tab === 'code') body = codeCallsView(trace.attempt.metadata || {});
  if (tab === 'final') body = finalView(trace);
  if (tab === 'raw') body = `<pre>${esc(pretty(trace.trial))}</pre>`;
  return `<div class="trace__tabs">${tabs.map(([key, label]) => `<button class="trace__tab ${key === tab ? 'is-active' : ''}" data-tab="${key}" data-id="${esc(id)}">${esc(label)}</button>`).join('')}</div><div class="trace__body">${body}</div>`;
}

function wireEvents() {
  $$('[data-metric]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $$('[data-metric]').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      state.metric = btn.dataset.metric;
      renderHeatmap();
    });
  });
  $$('[data-heatmap-model]').forEach((btn) => {
    btn.addEventListener('click', () => {
      $$('[data-heatmap-model]').forEach((b) => b.classList.remove('is-active'));
      btn.classList.add('is-active');
      state.heatmapModel = btn.dataset.heatmapModel;
      renderHeatmap();
    });
  });
  ['modelFilter', 'runnerFilter', 'scenarioFilter', 'outcomeFilter'].forEach((id) => {
    const el = $(`#${id}`);
    if (!el) return;
    el.addEventListener('change', (event) => {
      const key = id.replace('Filter', '');
      state.filters[key] = event.target.value;
      renderAttemptList();
    });
  });
  const search = $('#searchFilter');
  if (search) {
    search.addEventListener('input', (event) => {
      state.filters.search = event.target.value.trim();
      renderAttemptList();
    });
  }
  const collapseAll = $('#collapseAll');
  if (collapseAll) {
    collapseAll.addEventListener('click', () => {
      $$('.trace').forEach((el) => el.classList.remove('is-open'));
      $$('.trace-toggle').forEach((btn) => (btn.textContent = 'Show trace'));
    });
  }
  document.addEventListener('click', (event) => {
    const toggle = event.target.closest('.trace-toggle');
    if (toggle) {
      const id = toggle.dataset.id;
      const pane = $(`#trace-${domId(id)}`);
      const isOpen = pane.classList.toggle('is-open');
      toggle.textContent = isOpen ? 'Hide trace' : 'Show trace';
      if (isOpen && !pane.dataset.rendered) {
        pane.innerHTML = tracePane(id);
        pane.dataset.rendered = 'true';
      }
      return;
    }
    const tab = event.target.closest('.trace__tab');
    if (tab) {
      const pane = $(`#trace-${domId(tab.dataset.id)}`);
      pane.innerHTML = tracePane(tab.dataset.id, tab.dataset.tab);
    }
  });
}

async function init() {
  const response = await fetch('data/report-data.json?v=default-4b-1');
  state.data = await response.json();
  state.heatmapModel = state.data.models.includes('qwen3.5-4b') ? 'qwen3.5-4b' : state.data.models[0];
  renderHero();
  renderTakeaways();
  renderHeatmapModelToggle();
  renderHeatmap();
  populateFilters();
  renderAttemptList();
  wireEvents();
}

init().catch((error) => {
  document.body.innerHTML = `<main class="section"><h1>Report failed to load</h1><pre>${esc(error.stack || error.message)}</pre></main>`;
});
