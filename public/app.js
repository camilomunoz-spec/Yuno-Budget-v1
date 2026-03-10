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
    case 'one-time':  return { apr: total, may: 0, jun: 0 };
    default:          return { apr: 0, may: 0, jun: 0 };
  }
}

function computeAccrual(amount, frequency) {
  const factors = { monthly: 1, quarterly: 1/3, annual: 1/12, 'one-time': 1 };
  return (parseFloat(amount) || 0) * (factors[frequency] || 0);
}

function frequencyOptions(selected) {
  return [
    ['monthly','Monthly'], ['quarterly','Quarterly'],
    ['annual','Annual'], ['one-time','One-time']
  ].map(([v,l]) => `<option value="${v}" ${selected===v?'selected':''}>${l}</option>`).join('');
}

function priorityOptions(selected) {
  return [1,2,3].map(n =>
    `<option value="${n}" ${selected==n?'selected':''}>P${n}</option>`
  ).join('');
}

function updatePriorityStyle(sel) {
  sel.className = sel.className.replace(/\bp\d\b/g, '').trim() + ' p' + sel.value;
}

function toggleSection(gridEl) {
  const collapsed = gridEl.classList.toggle('collapsed');
  const chevron = gridEl.querySelector('.pl-grid-toggle');
  if (chevron) chevron.textContent = collapsed ? '+' : '−';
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
    const newExpenseData = [];
    for (const op of budget_opex) {
      if (op.description && op.description.startsWith('new_hire')) {
        newHirePayroll.push({ ...op, comment: op.description.slice('new_hire:'.length) });
      } else if (op.description && op.description.startsWith('new_expense')) {
        newExpenseData.push({ ...op, comment: op.description.slice('new_expense:'.length) });
      } else {
        const isPayroll = PAYROLL_GROUPS.some(g => g.key === op.pl_category);
        const bucket = isPayroll ? budgetPayroll : budgetExpenses;
        bucket[op.pl_category] = { apr: op.apr, may: op.may, jun: op.jun, priority: op.priority, comment: op.description || '', frequency: op.frequency || 'monthly', total_amount: op.total_amount || 0 };
      }
    }

    renderPayrollGrid('payroll-grid', baselineMap, budgetPayroll, newHirePayroll);
    const baseNewExp    = newExpenseData.filter(e => BASE_EXPENSE_ADD_OPTS.includes(e.pl_category));
    const nonBaseNewExp = newExpenseData.filter(e => !BASE_EXPENSE_ADD_OPTS.includes(e.pl_category));
    renderBaseExpenseGrid('expenses-grid', baselineMap, budgetExpenses, baseNewExp);
    renderNonBaseExpenseGrid('expenses-grid', baselineMap, nonBaseNewExp);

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

const BASE_EXPENSE_LINES     = ['Advertisement - CA', 'Rent'];
const BASE_EXPENSE_ADD_OPTS  = ['Advertisement - CA', 'Rent', 'Contract Renewals'];
const NONBASE_EXPENSE_LINES  = ['Events - CA', 'Miscellaneous Expenses', 'Travel expenses G&A', 'Travel Expenses - CA'];
const ALL_EXPENSE_OPTIONS    = [...NONBASE_EXPENSE_LINES, 'Others'];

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
      <td class="col-priority"><span class="priority-base-tag">Base</span></td>
      <td class="col-comment"><input type="text" class="pl-comment" maxlength="50" placeholder="Justification…" value="${comment}" ${disabled}></td>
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
    <div class="pl-grid collapsed">
      <div class="pl-grid-header" onclick="toggleSection(this.closest('.pl-grid'))">
        <span class="pl-grid-toggle">+</span>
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
            <th>Apr-26</th><th>May-26</th><th>Jun-26</th>
            <th>Total Q2</th>
            <th>Δ vs Baseline</th>
            <th class="col-priority">Priority</th>
            <th class="col-comment">Exp. Justification</th>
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
    <td class="col-comment"><input type="text" class="pl-comment" maxlength="50" placeholder="Justification…" value="${comment}" ${disabled}></td>
    <td>${!_isSubmitted ? '<button class="btn-delete" onclick="deleteRow(this)">×</button>' : ''}</td>
  `;
  tbody.appendChild(tr);
  recalcPLFooter(gridEl);
}

function addExpenseRow(gridEl, data) {
  const tbody = gridEl.querySelector('tbody');
  const dis = _isSubmitted ? 'disabled' : '';
  const tr = document.createElement('tr');
  tr.dataset.newExpense = 'true';

  // Parse saved data
  const vendor   = data?.vendor || '';
  const contract = data?.frequency || 'monthly';
  const amount   = data?.total_amount || 0;
  const descBody = (data?.description || '').replace(/^new_base:\|?/, '');
  const billing  = (descBody.match(/bill:([^|]+)/) || [])[1] || 'monthly';
  const cashApr  = parseInt((descBody.match(/pay_apr:(\d+)/) || [])[1] || 0);
  const cashMay  = parseInt((descBody.match(/pay_may:(\d+)/) || [])[1] || 0);
  const cashJun  = parseInt((descBody.match(/pay_jun:(\d+)/) || [])[1] || 0);
  const payMonth = cashApr ? 'apr' : cashMay ? 'may' : cashJun ? 'jun' : 'apr';

  // P&L accrual from contract freq
  const plFactors = { monthly: 1, quarterly: 1/3, annual: 1/12 };
  const plMonthly = Math.round(amount * (plFactors[contract] || 0));
  tr.dataset.apr = plMonthly; tr.dataset.may = plMonthly; tr.dataset.jun = plMonthly;

  const selCategory = data?.pl_category || '';
  const p = data?.priority || 1;
  const opts = BASE_EXPENSE_ADD_OPTS.map(o =>
    `<option value="${escHtml(o)}" ${selCategory === o ? 'selected' : ''}>${escHtml(o)}</option>`
  ).join('');

  const payMonthOpts = ['apr','may','jun'].map(m =>
    `<option value="${m}" ${payMonth === m ? 'selected' : ''}>${m.charAt(0).toUpperCase()+m.slice(1)}</option>`
  ).join('');

  const contractOpts = ['monthly','quarterly','annual'].map(f =>
    `<option value="${f}" ${contract === f ? 'selected' : ''}>${f.charAt(0).toUpperCase()+f.slice(1)}</option>`
  ).join('');

  const billingOpts = ['monthly','quarterly','annual','one-time'].map(f =>
    `<option value="${f}" ${billing === f ? 'selected' : ''}>${f.charAt(0).toUpperCase()+f.slice(1)}</option>`
  ).join('');

  const plApr = plMonthly ? fmtUSD(plMonthly) : '—';
  const plQ2  = plMonthly * 3;
  const cashQ2 = cashApr + cashMay + cashJun;

  tr.innerHTML = `
    <td class="col-line col-newhire">
      <select class="ne-category" ${dis}>
        <option value="">— Category —</option>${opts}
      </select>
    </td>
    <td class="col-region">${escHtml(window._fixedRegion || '')}</td>
    <td class="col-baseline">
      <div class="be-vendor-wrap">
        <div><input type="text" class="be-vendor" placeholder="Vendor / Provider" value="${escHtml(vendor)}" maxlength="80" ${dis}></div>
        <div class="be-pay-wrap" style="${billing === 'monthly' ? 'display:none' : ''}">
          <label>Pay month</label>
          <select class="be-pay-month" ${dis} onchange="applyBaseExpenseRow(this)">${payMonthOpts}</select>
        </div>
      </div>
    </td>
    <td class="col-freq">
      <div class="be-freq-stack">
        <div><label>Contract</label><select class="exp-freq" ${dis} onchange="applyBaseExpenseRow(this)">${contractOpts}</select></div>
        <div><label>Billing</label><select class="be-billing" ${dis} onchange="applyBaseExpenseRow(this)">${billingOpts}</select></div>
      </div>
    </td>
    <td class="col-input col-amount">
      <input type="text" class="exp-amount" value="${amount ? fmt.format(Math.round(amount)) : ''}" placeholder="0" ${dis}
        onfocus="this.value=this.value.replace(/,/g,'')" onblur="fmtInput(this)" oninput="applyBaseExpenseRow(this)">
    </td>
    <td class="col-accrual exp-apr-cell col-pl-output col-pl-first">
      <div class="be-pl">${plApr}</div>
      <div class="be-cash">${cashApr ? 'Cash ' + fmtUSD(cashApr) : ''}</div>
    </td>
    <td class="col-accrual exp-may-cell col-pl-output">
      <div class="be-pl">${plApr}</div>
      <div class="be-cash">${cashMay ? 'Cash ' + fmtUSD(cashMay) : ''}</div>
    </td>
    <td class="col-accrual exp-jun-cell col-pl-output">
      <div class="be-pl">${plApr}</div>
      <div class="be-cash">${cashJun ? 'Cash ' + fmtUSD(cashJun) : ''}</div>
    </td>
    <td class="col-total pl-total-cell col-pl-output">
      <div class="be-pl-q2">${plQ2 ? fmtUSD(plQ2) : '—'}</div>
      <div class="be-cash-q2">${cashQ2 ? 'Cash ' + fmtUSD(cashQ2) : ''}</div>
    </td>
    <td class="col-delta pl-delta-cell col-pl-output ${plQ2 > 0 ? 'pos' : 'zero'}">${plQ2 > 0 ? '+' + fmtUSD(plQ2) : '—'}</td>
    <td class="col-priority"><select class="priority-sel p${p}" ${dis} onchange="updatePriorityStyle(this)">${priorityOptions(p)}</select></td>
    <td>${!_isSubmitted ? '<button class="btn-delete" onclick="deleteRow(this)">×</button>' : ''}</td>
  `;
  tbody.appendChild(tr);
  recalcExpenseFooter(gridEl);
}

function applyBaseExpenseRow(el) {
  const tr = el.closest('tr');
  if (!tr || !tr.dataset.newExpense) return;
  const amount   = parseFloat((tr.querySelector('.exp-amount')?.value || '').replace(/,/g,'')) || 0;
  const contract = tr.querySelector('.exp-freq')?.value || 'monthly';
  const billing  = tr.querySelector('.be-billing')?.value || 'monthly';
  const payMonth = tr.querySelector('.be-pay-month')?.value || 'apr';

  // Show/hide pay month selector
  const payWrap = tr.querySelector('.be-pay-wrap');
  if (payWrap) payWrap.style.display = billing === 'monthly' ? 'none' : '';

  // P&L accrual (contract frequency)
  const plFactors = { monthly: 1, quarterly: 1/3, annual: 1/12 };
  const plMonthly = Math.round(amount * (plFactors[contract] || 0));

  // Cash outflow (billing frequency)
  let cashApr = 0, cashMay = 0, cashJun = 0;
  if (billing === 'monthly') {
    cashApr = cashMay = cashJun = Math.round(amount);
  } else {
    if (payMonth === 'apr') cashApr = Math.round(amount);
    else if (payMonth === 'may') cashMay = Math.round(amount);
    else cashJun = Math.round(amount);
  }

  // Store P&L in dataset for footer recalc
  tr.dataset.apr = plMonthly; tr.dataset.may = plMonthly; tr.dataset.jun = plMonthly;

  tr.querySelector('.exp-apr-cell .be-pl').textContent = plMonthly ? fmtUSD(plMonthly) : '—';
  tr.querySelector('.exp-may-cell .be-pl').textContent = plMonthly ? fmtUSD(plMonthly) : '—';
  tr.querySelector('.exp-jun-cell .be-pl').textContent = plMonthly ? fmtUSD(plMonthly) : '—';

  tr.querySelector('.exp-apr-cell .be-cash').textContent = cashApr ? 'Cash ' + fmtUSD(cashApr) : '';
  tr.querySelector('.exp-may-cell .be-cash').textContent = cashMay ? 'Cash ' + fmtUSD(cashMay) : '';
  tr.querySelector('.exp-jun-cell .be-cash').textContent = cashJun ? 'Cash ' + fmtUSD(cashJun) : '';

  const plQ2 = plMonthly * 3;
  const cashQ2 = cashApr + cashMay + cashJun;
  tr.querySelector('.pl-total-cell .be-pl-q2').textContent = plQ2 ? fmtUSD(plQ2) : '—';
  tr.querySelector('.pl-total-cell .be-cash-q2').textContent = cashQ2 ? 'Cash ' + fmtUSD(cashQ2) : '';

  const deltaCell = tr.querySelector('.pl-delta-cell');
  if (deltaCell) {
    deltaCell.textContent = plQ2 > 0 ? '+' + fmtUSD(plQ2) : '—';
    deltaCell.className = 'col-delta pl-delta-cell col-pl-output ' + (plQ2 > 0 ? 'pos' : 'zero');
  }

  recalcExpenseFooter(tr.closest('.pl-grid'));
}

/* ── 2.1 Base Expense grid ───────────────────────────────────────────────────── */

function renderBaseExpenseGrid(containerId, baselineMap, budgetMap, newExpenseData) {
  const disabled = _isSubmitted ? 'disabled' : '';
  let rows = '';
  let totBaseline = 0, totApr = 0, totMay = 0, totJun = 0;

  for (const line of BASE_EXPENSE_LINES) {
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
    const comment = escHtml(bud?.comment || '');
    totBaseline += baseline; totApr += apr; totMay += may; totJun += jun;
    rows += `<tr data-line="${escHtml(line)}">
      <td class="col-line">${escHtml(line)}</td>
      <td class="col-region">${escHtml(window._fixedRegion || '')}</td>
      <td class="col-baseline">${fmtUSD(baseline)}</td>
      <td class="col-freq" style="color:var(--yuno-gray);text-align:center">Monthly</td>
      <td class="col-amount"></td>
      <td class="col-input"><input type="text" class="pl-apr" value="${apr ? fmt.format(Math.round(apr)) : ''}" placeholder="0" ${disabled} onfocus="this.value=this.value.replace(/,/g,'')" onblur="fmtInput(this)" oninput="recalcPLRow(this)"></td>
      <td class="col-input"><input type="text" class="pl-may" value="${may ? fmt.format(Math.round(may)) : ''}" placeholder="0" ${disabled} onfocus="this.value=this.value.replace(/,/g,'')" onblur="fmtInput(this)" oninput="recalcPLRow(this)"></td>
      <td class="col-input"><input type="text" class="pl-jun" value="${jun ? fmt.format(Math.round(jun)) : ''}" placeholder="0" ${disabled} onfocus="this.value=this.value.replace(/,/g,'')" onblur="fmtInput(this)" oninput="recalcPLRow(this)"></td>
      <td class="col-total pl-total-cell">${total > 0 ? fmtUSD(total) : '—'}</td>
      <td class="col-delta pl-delta-cell ${deltaClass}">${deltaStr}</td>
      <td class="col-priority"><span class="priority-base-tag">Base</span></td>
      <td class="col-comment"><input type="text" class="pl-comment" maxlength="50" placeholder="Justification…" value="${comment}" ${disabled}></td>
      <td></td>
    </tr>`;
  }

  const totQ2 = totApr + totMay + totJun;
  const totDelta = totQ2 - totBaseline * 3;
  const subtotalRow = `<tr class="subtotal-row">
    <td class="col-line">TOTAL</td><td></td>
    <td style="text-align:right">${fmtUSD(totBaseline)}</td>
    <td></td><td></td>
    <td style="text-align:right">${fmtUSD(totApr)}</td>
    <td style="text-align:right">${fmtUSD(totMay)}</td>
    <td style="text-align:right">${fmtUSD(totJun)}</td>
    <td style="text-align:right">${fmtUSD(totQ2)}</td>
    <td style="text-align:right;color:${totDelta > 0 ? 'var(--red)' : 'var(--green)'}">${(totDelta >= 0 ? '+' : '') + fmtUSD(totDelta)}</td>
    <td></td><td></td><td></td>
  </tr>`;

  const div = document.createElement('div');
  div.className = 'pl-grid pl-grid-base collapsed';
  div.innerHTML = `
    <div class="pl-grid-header" onclick="toggleSection(this.closest('.pl-grid'))">
      <span class="pl-grid-toggle">+</span>
      <span class="pl-grid-title">2.1 · Base Expenses</span>
      <span class="pl-grid-tag">BASE</span>
      <span class="pl-grid-currency">USD</span>
    </div>
    <table class="pl-table">
      <thead><tr>
        <th class="col-line">P&L Line</th>
        <th>Region</th>
        <th>Baseline Jan-26</th>
        <th class="col-freq">Frequency</th>
        <th class="col-amount">Amount</th>
        <th class="col-pl-output col-pl-first">Apr-26</th>
        <th class="col-pl-output">May-26</th>
        <th class="col-pl-output">Jun-26</th>
        <th class="col-pl-output">Total Q2</th>
        <th class="col-pl-output">Δ vs Baseline</th>
        <th class="col-priority">Priority</th>
        <th class="col-comment">Exp. Justification</th>
        <th></th>
      </tr></thead>
      <tbody>${rows}${subtotalRow}</tbody>
      <tfoot><tr class="grand-total-row">
        <td class="col-line">NEW TOTAL</td><td></td>
        <td style="text-align:right">${fmtUSD(totBaseline)}</td>
        <td></td><td></td>
        <td style="text-align:right">${fmtUSD(totApr)}</td>
        <td style="text-align:right">${fmtUSD(totMay)}</td>
        <td style="text-align:right">${fmtUSD(totJun)}</td>
        <td style="text-align:right">${fmtUSD(totQ2)}</td>
        <td style="text-align:right;color:${totDelta > 0 ? 'var(--red)' : 'var(--green)'}">${(totDelta >= 0 ? '+' : '') + fmtUSD(totDelta)}</td>
        <td></td><td></td><td></td>
      </tr></tfoot>
    </table>
    ${!_isSubmitted ? '<button class="btn-add" onclick="addExpenseRow(this.closest(\'.pl-grid\'))">+ Add base expense</button>' : ''}`;

  const container = document.getElementById(containerId);
  container.innerHTML = '';
  container.appendChild(div);
  for (const ne of (newExpenseData || [])) addExpenseRow(div, ne);
}

/* ── 2.2 Non-Base Expense grid ───────────────────────────────────────────────── */

function addNonBaseExpenseRow(gridEl, data) {
  const tbody = gridEl.querySelector('tbody');
  const disabled = _isSubmitted ? 'disabled' : '';
  const tr = document.createElement('tr');
  tr.dataset.newExpense = 'true';

  // Parse saved description: "new_expense:{detail}|qty:{n}|unit:{cost}"
  let detail = '', qty = '', unitCost = '';
  const rawDesc = data?.description || '';
  const descBody = rawDesc.replace(/^new_expense:/, '');
  const parts = descBody.split('|');
  detail   = parts[0] || '';
  qty      = (parts[1] || '').replace('qty:', '');
  unitCost = (parts[2] || '').replace('unit:', '');

  tr.dataset.apr = parseInt(data?.apr || 0);
  tr.dataset.may = parseInt(data?.may || 0);
  tr.dataset.jun = parseInt(data?.jun || 0);
  const savedApr = +tr.dataset.apr, savedMay = +tr.dataset.may, savedJun = +tr.dataset.jun;
  const totQ2 = savedApr + savedMay + savedJun;
  const freq = data?.frequency || 'monthly';
  const p = data?.priority || 1;
  const isOneTime = freq === 'one-time';
  const opts = ALL_EXPENSE_OPTIONS.map(o =>
    `<option value="${escHtml(o)}" ${(data?.pl_category === o) ? 'selected' : ''}>${escHtml(o)}</option>`
  ).join('');

  tr.innerHTML = `
    <td class="col-line col-newhire">
      <select class="ne-category" ${disabled} onchange="updateNonBaseCategoryRef(this)">
        <option value="">— Category —</option>${opts}
      </select>
    </td>
    <td class="col-region">${escHtml(window._fixedRegion || '')}</td>
    <td class="col-nb-jan26">${data?.pl_category && (window._nonBaselineMap||{})[data.pl_category] ? fmtUSD(Math.round((window._nonBaselineMap||{})[data.pl_category])) : '—'}</td>
    <td class="col-nb-detail">
      <input type="text" class="nb-detail" maxlength="80" placeholder="Purpose / detail…" value="${escHtml(detail)}" ${disabled}>
    </td>
    <td class="col-nb-qty">
      <input type="number" class="nb-qty" min="1" placeholder="Qty" value="${escHtml(qty)}" ${disabled} oninput="applyNonBaseRow(this)">
    </td>
    <td class="col-nb-x">×</td>
    <td class="col-nb-unit">
      <input type="text" class="nb-unit" placeholder="Unit $" value="${escHtml(unitCost)}" ${disabled}
        onfocus="this.value=this.value.replace(/,/g,'')" onblur="fmtInput(this)" oninput="applyNonBaseRow(this)">
    </td>
    <input type="hidden" class="exp-amount" value="${qty && unitCost ? Math.round(+qty * +unitCost) : ''}">
    <td class="col-freq">
      <select class="exp-freq" ${disabled} onchange="applyFrequencyAmount(this)">${frequencyOptions(freq)}</select>
    </td>
    <td class="col-accrual exp-apr-cell col-pl-output col-pl-first">
      <input type="text" class="exp-month-input${isOneTime ? ' exp-month-editable' : ''}" ${isOneTime ? '' : 'readonly'}
        value="${savedApr ? fmt.format(savedApr) : ''}" placeholder="—" ${disabled}
        onfocus="this.value=this.value.replace(/,/g,'')" onblur="fmtInput(this);applyOneTimeMonths(this)" oninput="applyOneTimeMonths(this)">
    </td>
    <td class="col-accrual exp-may-cell col-pl-output">
      <input type="text" class="exp-month-input${isOneTime ? ' exp-month-editable' : ''}" ${isOneTime ? '' : 'readonly'}
        value="${savedMay ? fmt.format(savedMay) : ''}" placeholder="—" ${disabled}
        onfocus="this.value=this.value.replace(/,/g,'')" onblur="fmtInput(this);applyOneTimeMonths(this)" oninput="applyOneTimeMonths(this)">
    </td>
    <td class="col-accrual exp-jun-cell col-pl-output">
      <input type="text" class="exp-month-input${isOneTime ? ' exp-month-editable' : ''}" ${isOneTime ? '' : 'readonly'}
        value="${savedJun ? fmt.format(savedJun) : ''}" placeholder="—" ${disabled}
        onfocus="this.value=this.value.replace(/,/g,'')" onblur="fmtInput(this);applyOneTimeMonths(this)" oninput="applyOneTimeMonths(this)">
    </td>
    <td class="col-total pl-total-cell col-pl-output">${totQ2 > 0 ? fmtUSD(totQ2) : '—'}</td>
    <td class="col-delta pl-delta-cell col-pl-output ${totQ2 > 0 ? 'pos' : 'zero'}">${totQ2 > 0 ? '+' + fmtUSD(totQ2) : '—'}</td>
    <td class="col-priority"><select class="priority-sel p${p}" ${disabled} onchange="updatePriorityStyle(this)">${priorityOptions(p)}</select></td>
    <td>${!_isSubmitted ? '<button class="btn-delete" onclick="deleteRow(this)">×</button>' : ''}</td>
  `;
  tbody.appendChild(tr);
  recalcExpenseFooter(gridEl);
}

function updateNonBaseCategoryRef(sel) {
  const tr = sel.closest('tr');
  if (!tr) return;
  const map = window._nonBaselineMap || {};
  const val = map[sel.value];
  const cell = tr.querySelector('.col-nb-jan26');
  if (cell) cell.textContent = val ? fmtUSD(Math.round(val)) : '—';
}

function renderNonBaseExpenseGrid(containerId, baselineMap, newExpenseData) {
  window._nonBaselineMap = baselineMap;  // expose for dynamic row updates

  let refRows = '';
  for (const line of NONBASE_EXPENSE_LINES) {
    const baseline = baselineMap[line] || 0;
    if (baseline < 100) continue;
    refRows += `<tr data-nb-ref="${escHtml(line)}">
      <td class="col-line">${escHtml(line)}</td>
      <td class="col-region">${escHtml(window._fixedRegion || '')}</td>
      <td class="col-nb-jan26">${fmtUSD(Math.round(baseline))}</td>
      <td class="col-nb-detail" colspan="5" style="color:var(--yuno-gray);font-size:12px">Jan-26 reference</td>
      <td class="col-pl-output col-pl-first">—</td>
      <td class="col-pl-output">—</td>
      <td class="col-pl-output">—</td>
      <td class="col-pl-output">—</td>
      <td class="col-pl-output">—</td>
      <td class="col-priority"><span class="priority-base-tag">Ref</span></td>
      <td></td>
    </tr>`;
  }

  const div = document.createElement('div');
  div.className = 'pl-grid pl-grid-nonbase collapsed';
  div.innerHTML = `
    <div class="pl-grid-header" onclick="toggleSection(this.closest('.pl-grid'))">
      <span class="pl-grid-toggle">+</span>
      <span class="pl-grid-title">2.2 · Non-Base Expenses</span>
      <span class="pl-grid-tag">NON-BASE</span>
      <span class="pl-grid-currency">USD</span>
    </div>
    <table class="pl-table">
      <thead><tr>
        <th class="col-line">Category</th>
        <th>Region</th>
        <th class="col-nb-jan26">Jan-26</th>
        <th class="col-nb-detail">Detail / Purpose</th>
        <th class="col-nb-qty">Qty</th>
        <th class="col-nb-x"></th>
        <th class="col-nb-unit">Unit $</th>
        <th class="col-freq">Frequency</th>
        <th class="col-pl-output col-pl-first">Apr-26</th>
        <th class="col-pl-output">May-26</th>
        <th class="col-pl-output">Jun-26</th>
        <th class="col-pl-output">Total Q2</th>
        <th class="col-pl-output">Δ</th>
        <th class="col-priority">Priority</th>
        <th></th>
      </tr></thead>
      <tbody>${refRows}</tbody>
      <tfoot><tr class="grand-total-row">
        <td colspan="8" class="col-line" style="text-align:right;padding-right:8px">TOTAL</td>
        <td style="text-align:right">—</td>
        <td style="text-align:right">—</td>
        <td style="text-align:right">—</td>
        <td style="text-align:right">—</td>
        <td>—</td>
        <td></td><td></td>
      </tr></tfoot>
    </table>
    ${!_isSubmitted ? '<button class="btn-add" onclick="addNonBaseExpenseRow(this.closest(\'.pl-grid\'))">+ Add expense</button>' : ''}`;

  document.getElementById(containerId).appendChild(div);
  for (const ne of (newExpenseData || [])) addNonBaseExpenseRow(div, ne);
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

  if (tr.dataset.line) recalcExpenseFooter(gridEl);
  else recalcPLFooter(gridEl);
}

function applyFrequencyAmount(el) {
  const tr = el.closest('tr');
  if (!tr || !tr.dataset.newExpense) return;
  const freq = tr.querySelector('.exp-freq')?.value || 'monthly';
  const amountEl = tr.querySelector('.exp-amount');
  const isOneTime = freq === 'one-time';

  // Toggle Amount input vs editable month inputs
  if (amountEl) amountEl.closest('td').style.visibility = isOneTime ? 'hidden' : '';
  tr.querySelectorAll('.exp-month-input').forEach(inp => {
    inp.readOnly = !isOneTime;
    inp.classList.toggle('exp-month-editable', isOneTime);
    if (!isOneTime) { inp.value = ''; }
  });

  if (isOneTime) { applyOneTimeMonths(el); return; }

  const amount = parseFloat((amountEl?.value || '').replace(/,/g, '')) || 0;
  if (!amount) {
    tr.dataset.apr = 0; tr.dataset.may = 0; tr.dataset.jun = 0;
    tr.querySelectorAll('.exp-month-input').forEach(inp => inp.value = '');
    tr.querySelector('.pl-total-cell').textContent = '—';
    tr.querySelector('.pl-delta-cell').textContent = '—';
    recalcExpenseFooter(tr.closest('.pl-grid'));
    return;
  }
  const { apr, may, jun } = computeDeferred(amount, freq);
  tr.dataset.apr = Math.round(apr);
  tr.dataset.may = Math.round(may);
  tr.dataset.jun = Math.round(jun);
  const totQ2 = Math.round(apr) + Math.round(may) + Math.round(jun);
  const inputs = tr.querySelectorAll('.exp-month-input');
  if (inputs[0]) inputs[0].value = apr ? fmt.format(Math.round(apr)) : '';
  if (inputs[1]) inputs[1].value = may ? fmt.format(Math.round(may)) : '';
  if (inputs[2]) inputs[2].value = jun ? fmt.format(Math.round(jun)) : '';
  tr.querySelector('.pl-total-cell').textContent = totQ2 > 0 ? fmtUSD(totQ2) : '—';
  tr.querySelector('.pl-delta-cell').textContent = totQ2 > 0 ? '+' + fmtUSD(totQ2) : '—';
  tr.querySelector('.pl-delta-cell').className = 'col-delta pl-delta-cell col-pl-output ' + (totQ2 > 0 ? 'pos' : 'zero');
  recalcExpenseFooter(tr.closest('.pl-grid'));
}

function applyOneTimeMonths(el) {
  const tr = el.closest('tr');
  if (!tr || !tr.dataset.newExpense) return;
  const inputs = tr.querySelectorAll('.exp-month-input');
  const apr = parseFloat((inputs[0]?.value || '').replace(/,/g, '')) || 0;
  const may = parseFloat((inputs[1]?.value || '').replace(/,/g, '')) || 0;
  const jun = parseFloat((inputs[2]?.value || '').replace(/,/g, '')) || 0;
  tr.dataset.apr = Math.round(apr);
  tr.dataset.may = Math.round(may);
  tr.dataset.jun = Math.round(jun);
  const totQ2 = Math.round(apr) + Math.round(may) + Math.round(jun);
  tr.querySelector('.pl-total-cell').textContent = totQ2 > 0 ? fmtUSD(totQ2) : '—';
  tr.querySelector('.pl-delta-cell').textContent = totQ2 > 0 ? '+' + fmtUSD(totQ2) : '—';
  tr.querySelector('.pl-delta-cell').className = 'col-delta pl-delta-cell col-pl-output ' + (totQ2 > 0 ? 'pos' : 'zero');
  recalcExpenseFooter(tr.closest('.pl-grid'));
}

function applyNonBaseRow(el) {
  const tr = el.closest('tr');
  if (!tr || !tr.dataset.newExpense) return;
  const qty  = parseFloat((tr.querySelector('.nb-qty')?.value  || '').replace(/,/g, '')) || 0;
  const unit = parseFloat((tr.querySelector('.nb-unit')?.value || '').replace(/,/g, '')) || 0;
  const total = qty * unit;
  const amountInput = tr.querySelector('.exp-amount');
  if (amountInput) amountInput.value = total || '';
  applyFrequencyAmount(amountInput || el);
}

function recalcExpenseFooter(gridEl) {
  if (!gridEl) return;
  const subtotalRow = gridEl.querySelector('tr.subtotal-row');

  let totBase = 0, totGApr = 0, totGMay = 0, totGJun = 0;
  gridEl.querySelectorAll('tbody tr[data-line]').forEach(tr => {
    totBase += parseFloat(tr.querySelector('.col-baseline').textContent.replace(/[$,]/g, '')) || 0;
    totGApr += parseFloat((tr.querySelector('.pl-apr')?.value || '').replace(/,/g, '')) || 0;
    totGMay += parseFloat((tr.querySelector('.pl-may')?.value || '').replace(/,/g, '')) || 0;
    totGJun += parseFloat((tr.querySelector('.pl-jun')?.value || '').replace(/,/g, '')) || 0;
  });

  let totAddApr = 0, totAddMay = 0, totAddJun = 0;
  gridEl.querySelectorAll('tbody tr[data-new-expense]').forEach(tr => {
    totAddApr += parseInt(tr.dataset.apr || 0);
    totAddMay += parseInt(tr.dataset.may || 0);
    totAddJun += parseInt(tr.dataset.jun || 0);
  });

  // Subtotal row (base grid only — skip for non-base grid which has no fixed rows)
  if (subtotalRow) {
    const subQ2 = totGApr + totGMay + totGJun;
    const subDelta = subQ2 - totBase * 3;
    const sc = subtotalRow.querySelectorAll('td');
    sc[2].textContent = fmtUSD(totBase);
    sc[5].textContent = fmtUSD(totGApr); sc[6].textContent = fmtUSD(totGMay); sc[7].textContent = fmtUSD(totGJun);
    sc[8].textContent = fmtUSD(subQ2);
    sc[9].textContent = (subDelta >= 0 ? '+' : '') + fmtUSD(subDelta);
    sc[9].style.color = subDelta > 0 ? 'var(--red)' : 'var(--green)';
  }

  const gApr = totGApr + totAddApr, gMay = totGMay + totAddMay, gJun = totGJun + totAddJun;
  const gQ2 = gApr + gMay + gJun, gDelta = gQ2 - totBase * 3;
  const fc = gridEl.querySelectorAll('tfoot td');
  if (!fc.length) return;
  // Non-base tfoot has fewer columns (no baseline/freq/amount cols) — index offset 0
  const hasBaseline = !!gridEl.querySelector('tbody tr[data-line]') || !!subtotalRow;
  if (hasBaseline) {
    fc[2].textContent = fmtUSD(totBase);
    fc[5].textContent = fmtUSD(gApr); fc[6].textContent = fmtUSD(gMay); fc[7].textContent = fmtUSD(gJun);
    fc[8].textContent = fmtUSD(gQ2);
    fc[9].textContent = (gDelta >= 0 ? '+' : '') + fmtUSD(gDelta);
    fc[9].style.color = gDelta > 0 ? 'var(--red)' : 'var(--green)';
  } else {
    // Non-base grid: tfoot cols = P&L Line | Detail | Qty | × | Unit$ | Freq ┃ Apr | May | Jun | Q2 | Δ | Priority | ×
    // Indices:          0          1        2    3    4      5     6    7    8   9    10    11   12
    // Non-base tfoot: colspan=7 → first data cell is index 1 (after the colspan td)
    // Cols: [colspan=7 TOTAL] | Apr(1) | May(2) | Jun(3) | Q2(4) | Δ(5) | Priority(6) | ×(7)
    fc[1].textContent = fmtUSD(gApr); fc[2].textContent = fmtUSD(gMay); fc[3].textContent = fmtUSD(gJun);
    fc[4].textContent = fmtUSD(gQ2);
    fc[5].textContent = gQ2 > 0 ? '+' + fmtUSD(gQ2) : '—';
    fc[5].style.color = gQ2 > 0 ? 'var(--red)' : '';
  }
}

function recalcPLFooter(gridEl) {
  const subtotalRow = gridEl.querySelector('tr.subtotal-row');
  if (!subtotalRow) return;

  const isPayroll = !!gridEl.querySelector('tbody tr[data-group-key]');
  const fixedSel  = isPayroll ? 'tbody tr[data-group-key]' : 'tbody tr[data-line]';
  const addedSel  = isPayroll ? 'tbody tr[data-new-hire]'  : 'tbody tr[data-new-expense]';

  let totBase = 0, totGApr = 0, totGMay = 0, totGJun = 0;
  gridEl.querySelectorAll(fixedSel).forEach(tr => {
    totBase += parseFloat(tr.querySelector('.col-baseline').textContent.replace(/[$,]/g, '')) || 0;
    totGApr += parseFloat((tr.querySelector('.pl-apr').value || '').replace(/,/g, '')) || 0;
    totGMay += parseFloat((tr.querySelector('.pl-may').value || '').replace(/,/g, '')) || 0;
    totGJun += parseFloat((tr.querySelector('.pl-jun').value || '').replace(/,/g, '')) || 0;
  });

  let totAddApr = 0, totAddMay = 0, totAddJun = 0;
  gridEl.querySelectorAll(addedSel).forEach(tr => {
    totAddApr += parseFloat((tr.querySelector('.pl-apr').value || '').replace(/,/g, '')) || 0;
    totAddMay += parseFloat((tr.querySelector('.pl-may').value || '').replace(/,/g, '')) || 0;
    totAddJun += parseFloat((tr.querySelector('.pl-jun').value || '').replace(/,/g, '')) || 0;
  });

  // Update subtotal row (fixed lines only)
  const subQ2 = totGApr + totGMay + totGJun;
  const subDelta = subQ2 - totBase * 3;
  const sc = subtotalRow.querySelectorAll('td');
  sc[2].textContent = fmtUSD(totBase);
  sc[3].textContent = fmtUSD(totGApr); sc[4].textContent = fmtUSD(totGMay); sc[5].textContent = fmtUSD(totGJun);
  sc[6].textContent = fmtUSD(subQ2);
  sc[7].textContent = (subDelta >= 0 ? '+' : '') + fmtUSD(subDelta);
  sc[7].style.color = subDelta > 0 ? 'var(--red)' : 'var(--green)';

  // Update NEW TOTAL (fixed + added)
  const gApr = totGApr + totAddApr, gMay = totGMay + totAddMay, gJun = totGJun + totAddJun;
  const gQ2 = gApr + gMay + gJun, gDelta = gQ2 - totBase * 3;
  const fc = gridEl.querySelectorAll('tfoot td');
  fc[2].textContent = fmtUSD(totBase);
  fc[3].textContent = fmtUSD(gApr); fc[4].textContent = fmtUSD(gMay); fc[5].textContent = fmtUSD(gJun);
  fc[6].textContent = fmtUSD(gQ2);
  fc[7].textContent = (gDelta >= 0 ? '+' : '') + fmtUSD(gDelta);
  fc[7].style.color = gDelta > 0 ? 'var(--red)' : 'var(--green)';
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
  const tr = btn.closest('tr');
  const isExpenseAdded = !!tr.dataset.newExpense;
  const isPayroll = !!tr.dataset.newHire;
  const gridEl = tr.closest('.pl-grid');
  tr.remove();
  if (isExpenseAdded) recalcExpenseFooter(gridEl);
  else if (isPayroll) {
    const pg = document.getElementById('payroll-grid')?.querySelector('.pl-grid');
    if (pg) recalcPLFooter(pg);
  }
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

    // 2.1 Base expense — fixed rows
    document.querySelectorAll('#expenses-grid .pl-grid-base tbody tr[data-line]').forEach(tr => {
      const line = tr.dataset.line;
      const apr = parseFloat((tr.querySelector('.pl-apr')?.value || '').replace(/,/g, '')) || 0;
      const may = parseFloat((tr.querySelector('.pl-may')?.value || '').replace(/,/g, '')) || 0;
      const jun = parseFloat((tr.querySelector('.pl-jun')?.value || '').replace(/,/g, '')) || 0;
      const comment = (tr.querySelector('.pl-comment')?.value || '').trim().slice(0, 50);
      if (apr === 0 && may === 0 && jun === 0) return;
      opex.push({ pl_category: line, vendor: '', description: comment,
        region, frequency: 'monthly', total_amount: apr + may + jun, apr, may, jun, currency: 'USD', priority: 1 });
    });

    // 2.1 Base expense — add-rows
    document.querySelectorAll('#expenses-grid .pl-grid-base tbody tr[data-new-expense]').forEach(tr => {
      const line = tr.querySelector('.ne-category')?.value;
      if (!line) return;
      const vendor   = (tr.querySelector('.be-vendor')?.value || '').trim().slice(0, 80);
      const contract = tr.querySelector('.exp-freq')?.value || 'monthly';
      const billing  = tr.querySelector('.be-billing')?.value || 'monthly';
      const amount   = parseFloat((tr.querySelector('.exp-amount')?.value || '').replace(/,/g, '')) || 0;
      const apr      = parseInt(tr.dataset.apr || 0);
      const may      = parseInt(tr.dataset.may || 0);
      const jun      = parseInt(tr.dataset.jun || 0);
      const priority = parseInt(tr.querySelector('.priority-sel')?.value) || 1;
      if (apr === 0 && may === 0 && jun === 0) return;
      const payMonth = tr.querySelector('.be-pay-month')?.value || 'apr';
      const cashApr = billing === 'monthly' ? Math.round(amount) : (payMonth === 'apr' ? Math.round(amount) : 0);
      const cashMay = billing === 'monthly' ? Math.round(amount) : (payMonth === 'may' ? Math.round(amount) : 0);
      const cashJun = billing === 'monthly' ? Math.round(amount) : (payMonth === 'jun' ? Math.round(amount) : 0);
      const desc = `new_base:|bill:${billing}|pay_apr:${cashApr}|pay_may:${cashMay}|pay_jun:${cashJun}`;
      opex.push({ pl_category: line, vendor, description: desc,
        region, frequency: contract, total_amount: amount, apr, may, jun, currency: 'USD', priority });
    });

    // 2.2 Non-base expense — add-rows
    document.querySelectorAll('#expenses-grid .pl-grid-nonbase tbody tr[data-new-expense]').forEach(tr => {
      const line = tr.querySelector('.ne-category')?.value;
      if (!line) return;
      const detail   = (tr.querySelector('.nb-detail')?.value || '').trim().slice(0, 80);
      const qty      = parseFloat(tr.querySelector('.nb-qty')?.value || 0) || 0;
      const unit     = parseFloat((tr.querySelector('.nb-unit')?.value || '').replace(/,/g, '')) || 0;
      const freq     = tr.querySelector('.exp-freq')?.value || 'monthly';
      const apr      = parseInt(tr.dataset.apr || 0);
      const may      = parseInt(tr.dataset.may || 0);
      const jun      = parseInt(tr.dataset.jun || 0);
      const priority = parseInt(tr.querySelector('.priority-sel')?.value) || 1;
      if (apr === 0 && may === 0 && jun === 0) return;
      const totalAmount = (qty * unit) || (apr + may + jun);
      const desc = `new_expense:${detail}|qty:${qty}|unit:${unit}`;
      opex.push({ pl_category: line, vendor: '', description: desc,
        region, frequency: freq, total_amount: totalAmount, apr, may, jun, currency: 'USD', priority });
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
