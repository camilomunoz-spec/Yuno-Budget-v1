/* ── Shared utilities ──────────────────────────────────────────────────────── */

const fmt = new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 0 });
const fmtUSD = v => (v == null || v === '' || v === 0) ? '—' : '$' + fmt.format(Math.round(v));
const fmtNum = v => (v == null || v === '') ? '' : Math.round(v);

function fmtInput(input) {
  const n = parseFloat((input.value || '').replace(/,/g, '')) || 0;
  input.value = n ? fmt.format(Math.round(n)) : '';
}

function computeDeferred(total, frequency) {
  total = parseFloat(total) || 0;
  switch (frequency) {
    case 'monthly':   return { apr: total, may: total, jun: total };
    case 'quarterly': return { apr: total/3, may: total/3, jun: total/3 };
    case 'annual':    return { apr: total/12, may: total/12, jun: total/12 };
    default:          return { apr: 0, may: 0, jun: 0 };
  }
}

function priorityOptions(selected) {
  return [1,2,3].map(n =>
    `<option value="${n}" ${selected==n?'selected':''}>P${n}</option>`
  ).join('');
}

function updatePriorityStyle(sel) {
  sel.className = sel.className.replace(/\bp\d\b/g, '').trim() + ' p' + sel.value;
}

/* ── Director Form ─────────────────────────────────────────────────────────── */

let _areaData = null;
let _isGlobal = false;
let _isSubmitted = false;
let _token = '';

async function initDirectorForm(token) {
  _token = token;
  try {
    const resp = await fetch(`/api/area/${token}`);
    if (!resp.ok) throw new Error('Area not found');
    const data = await resp.json();
    _areaData = data;
    renderDirectorForm(data);
  } catch (e) {
    document.getElementById('loading').innerHTML =
      `<p style="color:#EF4444">Error: ${e.message}</p>`;
  }
}

function renderDirectorForm(data) {
  const { area, baseline_opex, budget_opex, baseline_hc, budget_hc, pl_categories, regions } = data;
  _isGlobal = area.type === 'global';
  _isSubmitted = area.status === 'submitted';

  document.getElementById('loading').style.display = 'none';
  document.getElementById('main').style.display = 'block';

  document.getElementById('area-name').textContent = area.name;
  const badge = document.getElementById('area-badge');
  badge.textContent = area.type;
  badge.className = 'badge ' + area.type;

  const statusBadge = document.getElementById('area-status');
  statusBadge.textContent = area.status;
  statusBadge.className = 'status-badge ' + area.status;

  // Instructions — plain text, no box styling
  const instrEl = document.getElementById('instructions-box');
  if (_isGlobal) {
    instrEl.innerHTML = `<strong>Global team.</strong> For each expense, select the region it applies to. If a cost benefits the whole company and cannot be allocated to one region, select HQA. &nbsp;·&nbsp; <strong>P1</strong> = Must have &nbsp;·&nbsp; <strong>P2</strong> = Important &nbsp;·&nbsp; <strong>P3</strong> = Nice to have`;
  } else {
    instrEl.innerHTML = `<strong>Regional team — ${area.fixed_region}.</strong> Your region is pre-assigned to all lines. Enter your planned budget for April, May and June. Only include costs directly allocated to your region. &nbsp;·&nbsp; <strong>P1</strong> = Must have &nbsp;·&nbsp; <strong>P2</strong> = Important &nbsp;·&nbsp; <strong>P3</strong> = Nice to have`;
  }

  if (_isSubmitted) {
    document.getElementById('submitted-overlay').style.display = 'flex';
    document.getElementById('action-bar').style.display = 'none';
  }

  window._plCategories = pl_categories;
  window._regions = regions;
  window._fixedRegion = area.fixed_region;

  if (!_isGlobal) {
    // Regional: P&L-style grid
    document.getElementById('regional-form').style.display = 'block';

    // Build baseline maps (keyed by pl_category)
    const baselineMap = {};
    for (const b of baseline_opex) {
      baselineMap[b.pl_category] = (baselineMap[b.pl_category] || 0) + (b.apr || 0);
    }

    // Build budget maps from existing saved entries
    const budgetPayroll = {};
    const budgetExpenses = {};
    const newHirePayroll = [];
    for (const op of budget_opex) {
      if (op.description && op.description.startsWith('new_hire')) {
        newHirePayroll.push({ ...op, comment: op.description.slice('new_hire:'.length) });
      } else {
        const isPayroll = PAYROLL_GROUPS.some(g => g.key === op.pl_category);
        const bucket = isPayroll ? budgetPayroll : budgetExpenses;
        bucket[op.pl_category] = { apr: op.apr, may: op.may, jun: op.jun, priority: op.priority, comment: op.description || '' };
      }
    }

    renderPayrollGrid('payroll-grid', baselineMap, budgetPayroll, newHirePayroll);
    renderExpenseGrid('expenses-grid', baselineMap, budgetExpenses);

  } else {
    // Global: legacy add-row form
    document.getElementById('global-form').style.display = 'block';

    if (!_isGlobal) {
      document.getElementById('hc-region-th').style.display = 'none';
      document.getElementById('opex-region-th').style.display = 'none';
    }

    // Baseline headcount
    const baseHcBody = document.getElementById('baseline-hc-body');
    if (baseline_hc.length) {
      baseHcBody.innerHTML = baseline_hc.map(h => `
        <tr>
          <td>${h.person_name}</td>
          <td>${h.role || '—'}</td>
          <td class="computed-cell">${fmtUSD(h.monthly_salary)}</td>
          <td>${h.region || '—'}</td>
        </tr>`).join('');
    }

    // Baseline opex
    const baseOpexBody = document.getElementById('baseline-opex-body');
    if (baseline_opex.length) {
      baseOpexBody.innerHTML = baseline_opex.map(o => `
        <tr>
          <td>${o.pl_category}</td>
          <td>${o.region}</td>
          <td class="computed-cell">${fmtUSD(o.apr)}</td>
          <td class="computed-cell">${fmtUSD(o.apr * 3)}</td>
        </tr>`).join('');
    }

    // Budget headcount
    const hcBody = document.getElementById('hc-body');
    hcBody.innerHTML = '';
    if (budget_hc.length) {
      budget_hc.forEach(hc => addHcRow(hc));
    } else if (!_isSubmitted) {
      addHcRow();
    }

    // Budget opex
    const opexBody = document.getElementById('opex-body');
    opexBody.innerHTML = '';
    if (budget_opex.length) {
      budget_opex.forEach(op => addOpexRow(op));
    } else if (!_isSubmitted) {
      addOpexRow();
    }
  }
}

/* ── P&L-style grid for regional teams ─────────────────────────────────────── */

const PAYROLL_LINES = [
  'Account Managers - Cost','Account Managers Benefits - Cost','Business Development - CA',
  'Business Development Benefits - CA','Finance - Benefits','Legal - Benefits','Marketing - CA',
  'Marketing Benefits - CA','Partnership - Benefits','People - Benefits','Product',
  'Sales Engineer - CA','Sales Engineer Benefits - CA','Sales OPS - CA','Sales OPS Benefits - CA',
  'SDR Benefits - CA','Staff - Benefits','Support','Support - Benefits','TAM - CA','TAM - Cost',
  'TAM Benefits - CA','TAM Benefits - Cost','Tech - Benefits','Partnerships','Licences S&M',
  'Travel expenses G&A',
];

const EXPENSE_LINES = [
  'Advertisement - CA',
  'Events - CA',
  'Miscellaneous Expenses',
  'Other Expenses',
  'Rent',
  'Travel expenses G&A',
  'Travel Expenses - CA',
];

// Payroll display groups: merges each line with its Benefits counterpart
const PAYROLL_GROUPS = [
  { key: 'Account Managers - Cost',   label: 'Account Managers',    lines: ['Account Managers - Cost', 'Account Managers Benefits - Cost'] },
  { key: 'Business Development - CA', label: 'Business Development',lines: ['Business Development - CA', 'Business Development Benefits - CA'] },
  { key: 'Marketing - CA',            label: 'Marketing',           lines: ['Marketing - CA', 'Marketing Benefits - CA'] },
  { key: 'Sales Engineer - CA',       label: 'Sales Engineer',      lines: ['Sales Engineer - CA', 'Sales Engineer Benefits - CA'] },
  { key: 'Sales OPS - CA',            label: 'Sales OPS',           lines: ['Sales OPS - CA', 'Sales OPS Benefits - CA'] },
  { key: 'TAM - CA',                  label: 'TAM (CA)',            lines: ['TAM - CA', 'TAM Benefits - CA'] },
  { key: 'TAM - Cost',                label: 'TAM (Cost)',          lines: ['TAM - Cost', 'TAM Benefits - Cost'] },
  { key: 'Support',                   label: 'Support',             lines: ['Support', 'Support - Benefits', 'Staff - Benefits'] },
  { key: 'Finance - Benefits',        label: 'Finance',             lines: ['Finance - Benefits'] },
  { key: 'Legal - Benefits',          label: 'Legal',               lines: ['Legal - Benefits'] },
  { key: 'Partnership - Benefits',    label: 'Partnerships',        lines: ['Partnership - Benefits', 'Partnerships'] },
  { key: 'People - Benefits',         label: 'People',              lines: ['People - Benefits'] },
  { key: 'Product',                   label: 'Product',             lines: ['Product'] },
  { key: 'SDR Benefits - CA',         label: 'SDR',                 lines: ['SDR Benefits - CA'] },
  { key: 'Tech - Benefits',           label: 'Tech',                lines: ['Tech - Benefits'] },
  { key: 'Licences S&M',             label: 'Licences S&M',        lines: ['Licences S&M'] },
];

/* ── Payroll grid (merged groups, pre-filled baseline, new hire rows) ───────── */

function renderPayrollGrid(gridId, baselineMap, budgetMap, newHireData) {
  const disabled = _isSubmitted ? 'disabled' : '';
  let rows = '';
  let totBaseline = 0, totApr = 0, totMay = 0, totJun = 0;

  const sortedGroups = [...PAYROLL_GROUPS].sort((a, b) => {
    const ba = a.lines.reduce((s, l) => s + (baselineMap[l] || 0), 0);
    const bb = b.lines.reduce((s, l) => s + (baselineMap[l] || 0), 0);
    return bb - ba;
  });

  for (const g of sortedGroups) {
    const baseline = g.lines.reduce((s, l) => s + (baselineMap[l] || 0), 0);
    const bud = budgetMap[g.key] || null;
    // Payroll is recurring: pre-fill months with baseline if no draft saved yet
    const apr = bud ? (bud.apr || 0) : baseline;
    const may = bud ? (bud.may || 0) : baseline;
    const jun = bud ? (bud.jun || 0) : baseline;
    if (baseline < 100 && apr < 100 && may < 100 && jun < 100) continue;

    const total = apr + may + jun;
    const baseQ2 = baseline * 3;
    const delta = total - baseQ2;
    const deltaClass = delta > 0 ? 'pos' : (delta < 0 ? 'neg' : 'zero');
    const deltaStr = (delta >= 0 ? '+' : '') + fmtUSD(delta);
    const p = bud?.priority || 1;
    const comment = escHtml(bud?.comment || '');
    totBaseline += baseline; totApr += apr; totMay += may; totJun += jun;

    rows += `<tr data-group-key="${escHtml(g.key)}">
      <td class="col-line">${escHtml(g.label)}</td>
      <td class="col-region">${escHtml(window._fixedRegion || '')}</td>
      <td class="col-baseline">${fmtUSD(baseline)}</td>
      <td class="col-input"><input type="text" class="pl-apr" value="${apr ? fmt.format(Math.round(apr)) : ''}" ${disabled} onfocus="this.value=this.value.replace(/,/g,'')" onblur="fmtInput(this)" oninput="recalcPLRow(this)"></td>
      <td class="col-input"><input type="text" class="pl-may" value="${may ? fmt.format(Math.round(may)) : ''}" ${disabled} onfocus="this.value=this.value.replace(/,/g,'')" onblur="fmtInput(this)" oninput="recalcPLRow(this)"></td>
      <td class="col-input"><input type="text" class="pl-jun" value="${jun ? fmt.format(Math.round(jun)) : ''}" ${disabled} onfocus="this.value=this.value.replace(/,/g,'')" onblur="fmtInput(this)" oninput="recalcPLRow(this)"></td>
      <td class="col-total pl-total-cell">${fmtUSD(total)}</td>
      <td class="col-delta pl-delta-cell ${deltaClass}">${deltaStr}</td>
      <td class="col-priority"><select class="priority-sel p${p}" ${disabled} onchange="updatePriorityStyle(this)">${priorityOptions(p)}</select></td>
      <td class="col-comment"><input type="text" class="pl-comment" maxlength="50" placeholder="Comment…" value="${comment}" ${disabled}></td>
      <td></td>
    </tr>`;
  }

  const totQ2 = totApr + totMay + totJun;
  const totDelta = totQ2 - totBaseline * 3;

  // Subtotal row is rendered inside tbody (new hire rows get appended after it)
  const subtotalRow = `<tr class="subtotal-row">
    <td class="col-line">TOTAL</td>
    <td></td>
    <td style="text-align:right">${fmtUSD(totBaseline)}</td>
    <td style="text-align:right">${fmtUSD(totApr)}</td>
    <td style="text-align:right">${fmtUSD(totMay)}</td>
    <td style="text-align:right">${fmtUSD(totJun)}</td>
    <td style="text-align:right">${fmtUSD(totQ2)}</td>
    <td style="text-align:right;color:${totDelta > 0 ? 'var(--red)' : 'var(--green)'}">${(totDelta >= 0 ? '+' : '') + fmtUSD(totDelta)}</td>
    <td></td><td></td><td></td>
  </tr>`;

  document.getElementById(gridId).innerHTML = `
    <div class="pl-grid">
      <div class="pl-grid-header">
        <span class="pl-grid-title">1 · Payroll &amp; Benefits</span>
        <span class="pl-grid-tag">PAYROLL</span>
        <span class="pl-grid-currency">USD</span>
      </div>
      <table class="pl-table">
        <thead>
          <tr>
            <th class="col-line">P&L Line</th>
            <th>Region</th>
            <th>Baseline Jan-26</th>
            <th>April</th><th>May</th><th>June</th>
            <th>Total Q2</th>
            <th>Δ vs Baseline</th>
            <th class="col-priority">Priority</th>
            <th class="col-comment">Comment</th>
            <th></th>
          </tr>
        </thead>
        <tbody>${rows}${subtotalRow}</tbody>
        <tfoot>
          <tr class="grand-total-row">
            <td class="col-line">NEW TOTAL</td>
            <td></td>
            <td style="text-align:right">${fmtUSD(totBaseline)}</td>
            <td style="text-align:right">${fmtUSD(totApr)}</td>
            <td style="text-align:right">${fmtUSD(totMay)}</td>
            <td style="text-align:right">${fmtUSD(totJun)}</td>
            <td style="text-align:right">${fmtUSD(totQ2)}</td>
            <td style="text-align:right;color:${totDelta > 0 ? 'var(--red)' : 'var(--green)'}">${(totDelta >= 0 ? '+' : '') + fmtUSD(totDelta)}</td>
            <td></td><td></td><td></td>
          </tr>
        </tfoot>
      </table>
      ${!_isSubmitted ? '<button class="btn-add" onclick="addNewHireRow(this.closest(\'.pl-grid\'))">+ Add new hire</button>' : ''}
    </div>`;

  const gridEl = document.getElementById(gridId).querySelector('.pl-grid');
  for (const nh of (newHireData || [])) addNewHireRow(gridEl, nh);
}

function addNewHireRow(gridEl, data) {
  const tbody = gridEl.querySelector('tbody');
  const disabled = _isSubmitted ? 'disabled' : '';
  const tr = document.createElement('tr');
  tr.dataset.newHire = 'true';
  // Build options only from group rows already shown in the grid
  const groupOptions = Array.from(tbody.querySelectorAll('tr[data-group-key]')).map(row => {
    const key = row.dataset.groupKey;
    const label = row.querySelector('.col-line').textContent;
    return `<option value="${key}" ${data?.pl_category === key ? 'selected' : ''}>${label}</option>`;
  }).join('');
  const p = data?.priority || 1;
  const apr = data?.apr || '';
  const may = data?.may || '';
  const jun = data?.jun || '';
  const comment = escHtml(data?.comment || '');
  const name = escHtml(data?.vendor || '');

  tr.innerHTML = `
    <td class="col-line col-newhire">
      <select class="nh-group" ${disabled}><option value="">— Category —</option>${groupOptions}</select>
      <input type="text" class="nh-name" placeholder="Name / role" maxlength="50" value="${name}" ${disabled}>
    </td>
    <td class="col-region">${window._fixedRegion || ''}</td>
    <td class="col-baseline new-hire-tag">New hire</td>
    <td class="col-input"><input type="text" class="pl-apr" value="${apr ? fmt.format(Math.round(apr)) : ''}" placeholder="0" ${disabled} onfocus="this.value=this.value.replace(/,/g,'')" onblur="fmtInput(this)" oninput="recalcPLRow(this)"></td>
    <td class="col-input"><input type="text" class="pl-may" value="${may ? fmt.format(Math.round(may)) : ''}" placeholder="0" ${disabled} onfocus="this.value=this.value.replace(/,/g,'')" onblur="fmtInput(this)" oninput="recalcPLRow(this)"></td>
    <td class="col-input"><input type="text" class="pl-jun" value="${jun ? fmt.format(Math.round(jun)) : ''}" placeholder="0" ${disabled} onfocus="this.value=this.value.replace(/,/g,'')" onblur="fmtInput(this)" oninput="recalcPLRow(this)"></td>
    <td class="col-total pl-total-cell">—</td>
    <td class="col-delta pl-delta-cell zero">—</td>
    <td class="col-priority"><select class="priority-sel p${p}" ${disabled} onchange="updatePriorityStyle(this)">${priorityOptions(p)}</select></td>
    <td class="col-comment"><input type="text" class="pl-comment" maxlength="50" placeholder="Comment…" value="${comment}" ${disabled}></td>
    <td>${!_isSubmitted ? '<button class="btn-delete" onclick="deleteRow(this)">×</button>' : ''}</td>
  `;
  tbody.appendChild(tr);
  recalcPLFooter(gridEl);
}

/* ── Expense grid (fixed rows, no pre-fill, only non-zero shown) ─────────────── */

function renderExpenseGrid(gridId, baselineMap, budgetMap) {
  const disabled = _isSubmitted ? 'disabled' : '';
  let rows = '';
  let totBaseline = 0, totApr = 0, totMay = 0, totJun = 0;

  for (const line of EXPENSE_LINES) {
    const baseline = baselineMap[line] || 0;
    const bud = budgetMap[line] || null;
    const apr = bud ? (bud.apr || 0) : 0;
    const may = bud ? (bud.may || 0) : 0;
    const jun = bud ? (bud.jun || 0) : 0;
    if (baseline < 100 && apr < 100 && may < 100 && jun < 100) continue;

    const total = apr + may + jun;
    const baseQ2 = baseline * 3;
    const delta = total - baseQ2;
    const deltaClass = delta > 0 ? 'pos' : (delta < 0 ? 'neg' : 'zero');
    const deltaStr = (total === 0 && baseline === 0) ? '—' : (delta >= 0 ? '+' : '') + fmtUSD(delta);
    const p = bud?.priority || 1;
    const comment = escHtml(bud?.comment || '');
    totBaseline += baseline; totApr += apr; totMay += may; totJun += jun;

    rows += `<tr data-line="${escHtml(line)}">
      <td class="col-line">${escHtml(line)}</td>
      <td class="col-region">${escHtml(window._fixedRegion || '')}</td>
      <td class="col-baseline">${fmtUSD(baseline)}</td>
      <td class="col-input"><input type="text" class="pl-apr" value="${apr ? fmt.format(Math.round(apr)) : ''}" placeholder="0" ${disabled} onfocus="this.value=this.value.replace(/,/g,'')" onblur="fmtInput(this)" oninput="recalcPLRow(this)"></td>
      <td class="col-input"><input type="text" class="pl-may" value="${may ? fmt.format(Math.round(may)) : ''}" placeholder="0" ${disabled} onfocus="this.value=this.value.replace(/,/g,'')" onblur="fmtInput(this)" oninput="recalcPLRow(this)"></td>
      <td class="col-input"><input type="text" class="pl-jun" value="${jun ? fmt.format(Math.round(jun)) : ''}" placeholder="0" ${disabled} onfocus="this.value=this.value.replace(/,/g,'')" onblur="fmtInput(this)" oninput="recalcPLRow(this)"></td>
      <td class="col-total pl-total-cell">${total > 0 ? fmtUSD(total) : '—'}</td>
      <td class="col-delta pl-delta-cell ${deltaClass}">${deltaStr}</td>
      <td class="col-priority"><select class="priority-sel p${p}" ${disabled} onchange="updatePriorityStyle(this)">${priorityOptions(p)}</select></td>
      <td class="col-comment"><input type="text" class="pl-comment" maxlength="50" placeholder="Comment…" value="${comment}" ${disabled}></td>
    </tr>`;
  }

  const totQ2 = totApr + totMay + totJun;
  const totDelta = totQ2 - totBaseline * 3;

  document.getElementById(gridId).innerHTML = `
    <div class="pl-grid">
      <div class="pl-grid-header">
        <span class="pl-grid-title">2 · Expenses</span>
        <span class="pl-grid-tag">EXPENSES</span>
        <span class="pl-grid-currency">USD</span>
      </div>
      <table class="pl-table">
        <thead>
          <tr>
            <th class="col-line">P&L Line</th>
            <th>Region</th>
            <th>Baseline Jan-26</th>
            <th>April</th><th>May</th><th>June</th>
            <th>Total Q2</th>
            <th>Δ vs Baseline</th>
            <th class="col-priority">Priority</th>
            <th class="col-comment">Comment</th>
          </tr>
        </thead>
        <tbody>${rows}</tbody>
        <tfoot>
          <tr>
            <td class="col-line">TOTAL</td>
            <td></td>
            <td style="text-align:right">${fmtUSD(totBaseline)}</td>
            <td style="text-align:right">${fmtUSD(totApr)}</td>
            <td style="text-align:right">${fmtUSD(totMay)}</td>
            <td style="text-align:right">${fmtUSD(totJun)}</td>
            <td style="text-align:right">${fmtUSD(totQ2)}</td>
            <td style="text-align:right;color:${totDelta > 0 ? 'var(--red)' : 'var(--green)'}">${(totDelta >= 0 ? '+' : '') + fmtUSD(totDelta)}</td>
            <td></td><td></td>
          </tr>
        </tfoot>
      </table>
    </div>`;
}

function recalcPLRow(input) {
  const tr = input.closest('tr');
  const gridEl = tr.closest('.pl-grid');
  const baselineCell = tr.querySelector('.col-baseline');
  const baselineVal = parseFloat(baselineCell.textContent.replace(/[$,]/g, '')) || 0;

  const apr = parseFloat((tr.querySelector('.pl-apr').value || '').replace(/,/g, '')) || 0;
  const may = parseFloat((tr.querySelector('.pl-may').value || '').replace(/,/g, '')) || 0;
  const jun = parseFloat((tr.querySelector('.pl-jun').value || '').replace(/,/g, '')) || 0;
  const total = apr + may + jun;
  const delta = total - baselineVal * 3;

  tr.querySelector('.pl-total-cell').textContent = total > 0 ? fmtUSD(total) : '—';
  const deltaCell = tr.querySelector('.pl-delta-cell');
  const isNewHire = tr.dataset.newHire === 'true';
  deltaCell.textContent = isNewHire ? (total > 0 ? fmtUSD(total) : '—') :
    ((total === 0 && baselineVal === 0) ? '—' : (delta >= 0 ? '+' : '') + fmtUSD(delta));
  deltaCell.className = 'col-delta pl-delta-cell ' + (delta > 0 ? 'pos' : delta < 0 ? 'neg' : 'zero');

  recalcPLFooter(gridEl);
}

function recalcPLFooter(gridEl) {
  const subtotalRow = gridEl.querySelector('tr.subtotal-row');

  if (subtotalRow) {
    // Payroll grid: separate group totals vs new hire totals
    let totBase = 0, totGApr = 0, totGMay = 0, totGJun = 0;
    gridEl.querySelectorAll('tbody tr[data-group-key]').forEach(tr => {
      totBase += parseFloat(tr.querySelector('.col-baseline').textContent.replace(/[$,]/g, '')) || 0;
      totGApr += parseFloat((tr.querySelector('.pl-apr').value || '').replace(/,/g, '')) || 0;
      totGMay += parseFloat((tr.querySelector('.pl-may').value || '').replace(/,/g, '')) || 0;
      totGJun += parseFloat((tr.querySelector('.pl-jun').value || '').replace(/,/g, '')) || 0;
    });
    let totNHApr = 0, totNHMay = 0, totNHJun = 0;
    gridEl.querySelectorAll('tbody tr[data-new-hire]').forEach(tr => {
      totNHApr += parseFloat((tr.querySelector('.pl-apr').value || '').replace(/,/g, '')) || 0;
      totNHMay += parseFloat((tr.querySelector('.pl-may').value || '').replace(/,/g, '')) || 0;
      totNHJun += parseFloat((tr.querySelector('.pl-jun').value || '').replace(/,/g, '')) || 0;
    });

    // Update subtotal row (group only)
    const subQ2 = totGApr + totGMay + totGJun;
    const subDelta = subQ2 - totBase * 3;
    const sc = subtotalRow.querySelectorAll('td');
    sc[2].textContent = fmtUSD(totBase);
    sc[3].textContent = fmtUSD(totGApr); sc[4].textContent = fmtUSD(totGMay); sc[5].textContent = fmtUSD(totGJun);
    sc[6].textContent = fmtUSD(subQ2);
    sc[7].textContent = (subDelta >= 0 ? '+' : '') + fmtUSD(subDelta);
    sc[7].style.color = subDelta > 0 ? 'var(--red)' : 'var(--green)';

    // Update NEW TOTAL (group + new hires)
    const gApr = totGApr + totNHApr, gMay = totGMay + totNHMay, gJun = totGJun + totNHJun;
    const gQ2 = gApr + gMay + gJun, gDelta = gQ2 - totBase * 3;
    const fc = gridEl.querySelectorAll('tfoot td');
    fc[2].textContent = fmtUSD(totBase);
    fc[3].textContent = fmtUSD(gApr); fc[4].textContent = fmtUSD(gMay); fc[5].textContent = fmtUSD(gJun);
    fc[6].textContent = fmtUSD(gQ2);
    fc[7].textContent = (gDelta >= 0 ? '+' : '') + fmtUSD(gDelta);
    fc[7].style.color = gDelta > 0 ? 'var(--red)' : 'var(--green)';
  } else {
    // Expense grid: simple total
    let totBaseline = 0, totApr = 0, totMay = 0, totJun = 0;
    gridEl.querySelectorAll('tbody tr').forEach(tr => {
      totBaseline += parseFloat(tr.querySelector('.col-baseline').textContent.replace(/[$,]/g, '')) || 0;
      totApr += parseFloat((tr.querySelector('.pl-apr').value || '').replace(/,/g, '')) || 0;
      totMay += parseFloat((tr.querySelector('.pl-may').value || '').replace(/,/g, '')) || 0;
      totJun += parseFloat((tr.querySelector('.pl-jun').value || '').replace(/,/g, '')) || 0;
    });
    const totQ2 = totApr + totMay + totJun;
    const totDelta = totQ2 - totBaseline * 3;
    const cells = gridEl.querySelectorAll('tfoot td');
    cells[2].textContent = fmtUSD(totBaseline);
    cells[3].textContent = fmtUSD(totApr); cells[4].textContent = fmtUSD(totMay); cells[5].textContent = fmtUSD(totJun);
    cells[6].textContent = fmtUSD(totQ2);
    cells[7].textContent = (totDelta >= 0 ? '+' : '') + fmtUSD(totDelta);
    cells[7].style.color = totDelta > 0 ? 'var(--red)' : 'var(--green)';
  }
}

function escHtml(str) {
  return String(str).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');
}

/* ── Global form row builders ──────────────────────────────────────────────── */

function addHcRow(data) {
  const tbody = document.getElementById('hc-body');
  const tr = document.createElement('tr');
  const disabled = _isSubmitted ? 'disabled' : '';
  const p = data?.priority || 1;

  const regionCell = _isGlobal
    ? `<td><select class="region-sel" ${disabled}>${regionOptions(data?.region)}</select></td>`
    : `<td style="display:none"><input type="hidden" value="${_areaData.area.fixed_region || 'HQA'}"></td>`;

  tr.innerHTML = `
    <td><select class="hc-priority priority-sel p${p}" ${disabled} onchange="updatePriorityStyle(this)">
      ${priorityOptions(p)}
    </select></td>
    <td><input type="text" class="hc-name" placeholder="Full name" value="${data?.person_name||''}" ${disabled}></td>
    <td><input type="text" class="hc-role" placeholder="Role / position" value="${data?.role||''}" ${disabled}></td>
    <td><input type="number" class="hc-salary" placeholder="0" value="${data?.monthly_salary||''}" ${disabled}></td>
    <td><select class="hc-currency" ${disabled}>
      <option value="USD" ${data?.currency==='USD'?'selected':''}>USD</option>
      <option value="COP" ${data?.currency==='COP'?'selected':''}>COP</option>
      <option value="MXN" ${data?.currency==='MXN'?'selected':''}>MXN</option>
      <option value="BRL" ${data?.currency==='BRL'?'selected':''}>BRL</option>
      <option value="ARS" ${data?.currency==='ARS'?'selected':''}>ARS</option>
      <option value="PEN" ${data?.currency==='PEN'?'selected':''}>PEN</option>
    </select></td>
    <td><select class="hc-type" ${disabled}>
      <option value="existing" ${!data||data.entry_type==='existing'?'selected':''}>Existing</option>
      <option value="new_hire" ${data?.entry_type==='new_hire'?'selected':''}>New hire</option>
    </select></td>
    <td><select class="hc-start" ${disabled}>
      <option value="">—</option>
      <option value="Q2_APR" ${data?.start_month==='Q2_APR'?'selected':''}>April</option>
      <option value="Q2_MAY" ${data?.start_month==='Q2_MAY'?'selected':''}>May</option>
      <option value="Q2_JUN" ${data?.start_month==='Q2_JUN'?'selected':''}>June</option>
    </select></td>
    ${regionCell}
    <td><input type="text" class="hc-notes" placeholder="Notes" value="${data?.notes||''}" ${disabled}></td>
    <td>${!_isSubmitted ? '<button class="btn-delete" onclick="deleteRow(this)" title="Remove">×</button>' : ''}</td>
  `;
  tbody.appendChild(tr);
}

function addOpexRow(data) {
  const tbody = document.getElementById('opex-body');
  const tr = document.createElement('tr');
  const disabled = _isSubmitted ? 'disabled' : '';
  const cats = (window._plCategories || []);
  const catOptions = cats.map(c => `<option value="${c}" ${data?.pl_category===c?'selected':''}>${c}</option>`).join('');
  const p = data?.priority || 1;

  const regionCell = _isGlobal
    ? `<td><select class="opex-region" ${disabled}>${regionOptions(data?.region)}</select></td>`
    : `<td style="display:none"><input type="hidden" value="${_areaData.area.fixed_region || 'HQA'}"></td>`;

  const freq = data?.frequency || 'monthly';
  const total = data?.total_amount || '';
  const d = data ? { apr: data.apr, may: data.may, jun: data.jun } : { apr: 0, may: 0, jun: 0 };

  tr.innerHTML = `
    <td><select class="opex-priority priority-sel p${p}" ${disabled} onchange="updatePriorityStyle(this)">
      ${priorityOptions(p)}
    </select></td>
    <td><select class="opex-cat" ${disabled}>
      <option value="">— Select category —</option>
      ${catOptions}
    </select></td>
    <td><input type="text" class="opex-vendor" placeholder="Vendor / tool" value="${data?.vendor||''}" ${disabled}></td>
    <td><input type="text" class="opex-desc" placeholder="Description" value="${data?.description||''}" ${disabled}></td>
    ${regionCell}
    <td><select class="opex-freq" ${disabled} onchange="recalcOpexRow(this)">
      <option value="monthly"   ${freq==='monthly'?'selected':''}>Monthly</option>
      <option value="quarterly" ${freq==='quarterly'?'selected':''}>Quarterly</option>
      <option value="annual"    ${freq==='annual'?'selected':''}>Annual</option>
    </select></td>
    <td><input type="number" class="opex-amount" placeholder="0" value="${total}" ${disabled} oninput="recalcOpexRow(this)"></td>
    <td><select class="opex-currency" ${disabled}>
      <option value="USD">USD</option>
      <option value="COP" ${data?.currency==='COP'?'selected':''}>COP</option>
      <option value="MXN" ${data?.currency==='MXN'?'selected':''}>MXN</option>
      <option value="BRL" ${data?.currency==='BRL'?'selected':''}>BRL</option>
    </select></td>
    <td class="computed-cell apr-cell">${fmtUSD(d.apr)}</td>
    <td class="computed-cell may-cell">${fmtUSD(d.may)}</td>
    <td class="computed-cell jun-cell">${fmtUSD(d.jun)}</td>
    <td class="computed-cell total-cell">${fmtUSD((d.apr||0)+(d.may||0)+(d.jun||0))}</td>
    <td>${!_isSubmitted ? '<button class="btn-delete" onclick="deleteRow(this)" title="Remove">×</button>' : ''}</td>
  `;
  tbody.appendChild(tr);
}

function regionOptions(selected) {
  const regions = window._regions || ['LATAM','BRA','APAC','EU','MENA','AME','US','HQA'];
  return regions.map(r => `<option value="${r}" ${selected===r?'selected':''}>${r}</option>`).join('');
}

function recalcOpexRow(el) {
  const tr = el.closest('tr');
  const amount = parseFloat(tr.querySelector('.opex-amount')?.value) || 0;
  const freq = tr.querySelector('.opex-freq')?.value || 'monthly';
  const { apr, may, jun } = computeDeferred(amount, freq);
  tr.querySelector('.apr-cell').textContent = fmtUSD(apr);
  tr.querySelector('.may-cell').textContent = fmtUSD(may);
  tr.querySelector('.jun-cell').textContent = fmtUSD(jun);
  tr.querySelector('.total-cell').textContent = fmtUSD(apr + may + jun);
}

function deleteRow(btn) {
  btn.closest('tr').remove();
}

/* ── Collect form data ─────────────────────────────────────────────────────── */

function collectFormData() {
  if (!_isGlobal) {
    const opex = [];
    const region = _areaData?.area?.fixed_region || 'HQA';

    // Payroll grid: merged group rows + new hire rows
    document.querySelectorAll('#payroll-grid .pl-grid tbody tr').forEach(tr => {
      const groupKey = tr.dataset.groupKey;
      const isNewHire = tr.dataset.newHire === 'true';
      const apr = parseFloat((tr.querySelector('.pl-apr')?.value || '').replace(/,/g, '')) || 0;
      const may = parseFloat((tr.querySelector('.pl-may')?.value || '').replace(/,/g, '')) || 0;
      const jun = parseFloat((tr.querySelector('.pl-jun')?.value || '').replace(/,/g, '')) || 0;
      const priority = parseInt(tr.querySelector('.priority-sel')?.value) || 1;
      const comment = (tr.querySelector('.pl-comment')?.value || '').trim().slice(0, 50);

      if (isNewHire) {
        const plCategory = tr.querySelector('.nh-group')?.value;
        const name = (tr.querySelector('.nh-name')?.value || '').trim();
        if (!plCategory || (apr === 0 && may === 0 && jun === 0)) return;
        opex.push({ pl_category: plCategory, vendor: name, description: 'new_hire:' + comment,
          region, frequency: 'monthly', total_amount: apr + may + jun, apr, may, jun, currency: 'USD', priority });
      } else if (groupKey) {
        if (apr === 0 && may === 0 && jun === 0) return;
        opex.push({ pl_category: groupKey, vendor: '', description: comment,
          region, frequency: 'monthly', total_amount: apr + may + jun, apr, may, jun, currency: 'USD', priority });
      }
    });

    // Expense grid
    document.querySelectorAll('#expenses-grid .pl-grid tbody tr[data-line]').forEach(tr => {
      const line = tr.dataset.line;
      const apr = parseFloat((tr.querySelector('.pl-apr')?.value || '').replace(/,/g, '')) || 0;
      const may = parseFloat((tr.querySelector('.pl-may')?.value || '').replace(/,/g, '')) || 0;
      const jun = parseFloat((tr.querySelector('.pl-jun')?.value || '').replace(/,/g, '')) || 0;
      const priority = parseInt(tr.querySelector('.priority-sel')?.value) || 1;
      const comment = (tr.querySelector('.pl-comment')?.value || '').trim().slice(0, 50);
      if (apr === 0 && may === 0 && jun === 0) return;
      opex.push({ pl_category: line, vendor: '', description: comment,
        region, frequency: 'monthly', total_amount: apr + may + jun, apr, may, jun, currency: 'USD', priority });
    });

    return { headcount: [], opex };
  }

  // Global: legacy collect
  const headcount = [];
  document.querySelectorAll('#hc-body tr').forEach(tr => {
    const name = tr.querySelector('.hc-name')?.value?.trim();
    if (!name) return;
    headcount.push({
      person_name:    name,
      role:           tr.querySelector('.hc-role')?.value || '',
      monthly_salary: parseFloat(tr.querySelector('.hc-salary')?.value) || 0,
      currency:       tr.querySelector('.hc-currency')?.value || 'USD',
      entry_type:     tr.querySelector('.hc-type')?.value || 'existing',
      start_month:    tr.querySelector('.hc-start')?.value || '',
      region:         tr.querySelector('.region-sel, [type=hidden]')?.value || (_areaData?.area?.fixed_region || 'HQA'),
      notes:          tr.querySelector('.hc-notes')?.value || '',
      priority:       parseInt(tr.querySelector('.hc-priority')?.value) || 1,
    });
  });

  const opex = [];
  document.querySelectorAll('#opex-body tr').forEach(tr => {
    const cat = tr.querySelector('.opex-cat')?.value;
    const amount = parseFloat(tr.querySelector('.opex-amount')?.value);
    if (!cat || !amount) return;
    opex.push({
      pl_category:  cat,
      vendor:       tr.querySelector('.opex-vendor')?.value || '',
      description:  tr.querySelector('.opex-desc')?.value || '',
      region:       tr.querySelector('.opex-region, [type=hidden]')?.value || (_areaData?.area?.fixed_region || 'HQA'),
      frequency:    tr.querySelector('.opex-freq')?.value || 'monthly',
      total_amount: amount,
      currency:     tr.querySelector('.opex-currency')?.value || 'USD',
      priority:     parseInt(tr.querySelector('.opex-priority')?.value) || 1,
    });
  });

  return { headcount, opex };
}

async function saveDraft() {
  const body = collectFormData();
  const resp = await fetch(`/api/area/${_token}/save`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await resp.json();
  const msg = document.getElementById('save-msg');
  if (data.ok) {
    msg.textContent = '✓ Draft saved at ' + new Date().toLocaleTimeString();
    msg.style.color = '#10B981';
    document.getElementById('area-status').textContent = 'draft';
    document.getElementById('area-status').className = 'status-badge draft';
  } else {
    msg.textContent = '✗ ' + (data.error || 'Error saving');
    msg.style.color = '#EF4444';
  }
  setTimeout(() => { msg.textContent = ''; }, 4000);
}

async function submitBudget() {
  if (!confirm('Submit your budget to Finance? You will not be able to edit it after submitting.')) return;
  const body = collectFormData();
  const resp = await fetch(`/api/area/${_token}/submit`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = await resp.json();
  if (data.ok) {
    document.getElementById('submitted-overlay').style.display = 'flex';
    document.getElementById('action-bar').style.display = 'none';
  } else {
    alert('Error: ' + (data.error || 'Could not submit'));
  }
}

/* ── Admin Dashboard ───────────────────────────────────────────────────────── */

async function initAdminDashboard(adminToken) {
  try {
    const resp = await fetch(`/api/consolidated`, {
      headers: { 'X-Admin-Token': adminToken }
    });
    const data = await resp.json();
    renderStatusTable(data.areas, adminToken);
    renderPLTable(data.opex, data.headcount);
    setTimeout(() => initAdminDashboard(adminToken), 30000);
  } catch (e) {
    console.error('Dashboard error:', e);
  }
}

function renderStatusTable(areas, adminToken) {
  const tbody = document.getElementById('status-body');
  tbody.innerHTML = areas.map(a => `
    <tr>
      <td><strong>${a.name}</strong></td>
      <td><span class="badge ${a.type}">${a.type}</span></td>
      <td>${a.leader_name || '—'}</td>
      <td class="st-${a.status}">${a.status.charAt(0).toUpperCase() + a.status.slice(1)}</td>
      <td>${a.submitted_at ? new Date(a.submitted_at).toLocaleString() : '—'}</td>
      <td><a href="/fill/${a.token}" target="_blank" style="color:var(--yuno-blue);text-decoration:none;">Open ↗</a></td>
    </tr>`).join('');

  const submitted = areas.filter(a => a.status === 'submitted').length;
  document.title = `Budget Q2-26 — ${submitted}/${areas.length} submitted`;
}

function renderPLTable(opexRows, hcRows) {
  const ALL_LINES = [...PAYROLL_LINES, ...EXPENSE_LINES];

  const pivot = {};
  for (const cat of ALL_LINES) pivot[cat] = { baseline: 0, apr: 0, may: 0, jun: 0 };

  for (const row of opexRows) {
    const cat = row.pl_category;
    if (!pivot[cat]) pivot[cat] = { baseline: 0, apr: 0, may: 0, jun: 0 };
    if (row.is_baseline) {
      pivot[cat].baseline += (row.apr + row.may + row.jun) / 3;
    } else {
      pivot[cat].apr += row.apr;
      pivot[cat].may += row.may;
      pivot[cat].jun += row.jun;
    }
  }

  for (const hc of (hcRows || [])) {
    const cat = 'Staff - Benefits';
    if (!pivot[cat]) pivot[cat] = { baseline: 0, apr: 0, may: 0, jun: 0 };
    if (hc.is_baseline) {
      pivot[cat].baseline += hc.monthly_total || 0;
    } else {
      pivot[cat].apr += hc.monthly_total || 0;
      pivot[cat].may += hc.monthly_total || 0;
      pivot[cat].jun += hc.monthly_total || 0;
    }
  }

  const tbody = document.getElementById('pl-body');
  let totB = 0, totApr = 0, totMay = 0, totJun = 0;

  tbody.innerHTML = ALL_LINES.map(cat => {
    const d = pivot[cat] || { baseline: 0, apr: 0, may: 0, jun: 0 };
    const totalQ2 = d.apr + d.may + d.jun;
    const delta = totalQ2 - (d.baseline * 3);
    totB += d.baseline; totApr += d.apr; totMay += d.may; totJun += d.jun;
    const deltaClass = delta > 0 ? 'delta-pos' : (delta < 0 ? 'delta-neg' : '');
    const sign = delta > 0 ? '+' : '';
    if (d.baseline === 0 && totalQ2 === 0) return '';
    return `<tr>
      <td>${cat}</td>
      <td class="num-col" style="color:#6B7280">${fmtUSD(d.baseline)}</td>
      <td class="num-col">${fmtUSD(d.apr)}</td>
      <td class="num-col">${fmtUSD(d.may)}</td>
      <td class="num-col">${fmtUSD(d.jun)}</td>
      <td class="num-col"><strong>${fmtUSD(totalQ2)}</strong></td>
      <td class="num-col ${deltaClass}">${d.baseline > 0 || totalQ2 > 0 ? sign + fmtUSD(delta) : '—'}</td>
    </tr>`;
  }).join('');

  const totalQ2 = totApr + totMay + totJun;
  const totDelta = totalQ2 - (totB * 3);
  const sign = totDelta > 0 ? '+' : '';
  document.getElementById('pl-foot').innerHTML = `<tr>
    <td>TOTAL</td>
    <td class="num-col">${fmtUSD(totB)}</td>
    <td class="num-col">${fmtUSD(totApr)}</td>
    <td class="num-col">${fmtUSD(totMay)}</td>
    <td class="num-col">${fmtUSD(totJun)}</td>
    <td class="num-col">${fmtUSD(totalQ2)}</td>
    <td class="num-col ${totDelta > 0 ? 'delta-pos' : 'delta-neg'}">${sign + fmtUSD(totDelta)}</td>
  </tr>`;
}
