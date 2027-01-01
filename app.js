import { availableMonths, initialConfig, initialModels, initialKPISettings, initialChatterWeekly, initialModelWeekly, modelPlansByMonth, kpiSettingsByMonth, unallocatedPayPalByMonth } from './data.js';
import { setupExcelConverter } from './converter.js';
import { initFinanceModule } from './finance.js';

// Application State
const state = {
  months: [...availableMonths],
  selectedMonthKey: '2026-12',
  config: [...initialConfig],
  models: [...initialModels],
  kpiSettings: [...initialKPISettings],
  chatterWeekly: [...initialChatterWeekly],
  modelWeekly: [...initialModelWeekly],
  selectedChatter: 'paul',
  selectedModelId: '39856'
};

// Date calculations per Month
function getDaysInfo(monthKey) {
  const monthObj = state.months.find(m => m.key === monthKey) || state.months[0];
  
  let daysPassed = monthObj.daysPassed || 5;
  let daysInMonth = monthObj.totalDays || 30;
  
  const monthNames = {
    '2026-12': 'Декабря',
    '2026-11': 'Ноября',
    '2026-10': 'Октября',
    '2026-09': 'Сентября',
    '2026-08': 'Августа',
    '2026-07': 'Июля'
  };
  const fullMonth = monthNames[monthObj.key] || '';
  let reportDateStr = monthObj.isCurrent ? `1–${daysPassed} ${fullMonth}` : monthObj.label;

  return { daysPassed, daysInMonth, reportDateStr, isCurrent: monthObj.isCurrent };
}

// Helpers
function formatCurrency(val) {
  return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: 2 }).format(val || 0);
}

function formatPercent(val) {
  return `${(val || 0).toFixed(2)}%`;
}

function formatNumber(val) {
  return new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 }).format(val || 0);
}

// Calculate Model Summaries for selected month
function getModelSummaries() {
  const { daysPassed, daysInMonth } = getDaysInfo(state.selectedMonthKey);
  const modelsForMonth = modelPlansByMonth[state.selectedMonthKey] || state.models;

  return modelsForMonth.map(m => {
    const weeklyRecords = state.modelWeekly.filter(mw => 
      mw.accountId === m.accountId && 
      (mw.monthKey === state.selectedMonthKey || !mw.monthKey)
    );

    const factRevenue = weeklyRecords.reduce((acc, r) => acc + (r.totalRevenue || 0), 0);
    const latestRec = weeklyRecords[weeklyRecords.length - 1] || {};
    
    const goalProgressPct = m.plan > 0 ? (latestRec.goalProgressPct ? latestRec.goalProgressPct : (factRevenue / m.plan) * 100) : 0;
    const runRate = latestRec.runRate !== undefined ? latestRec.runRate : (daysPassed > 0 ? (factRevenue / daysPassed) * daysInMonth : 0);
    const goalStatusPct = m.plan > 0 ? (latestRec.goalStatusPct !== undefined ? latestRec.goalStatusPct : (goalProgressPct - ((daysPassed / daysInMonth) * 100))) : 0;

    // Aggregate or cumulative CRM fields
    const newFans = latestRec.newFans !== undefined ? latestRec.newFans : weeklyRecords.reduce((acc, r) => acc + (r.newFans || 0), 0);
    const spenders = latestRec.spenders !== undefined ? latestRec.spenders : weeklyRecords.reduce((acc, r) => acc + (r.spenders || 0), 0);
    const newSpenders = latestRec.newSpenders !== undefined ? latestRec.newSpenders : weeklyRecords.reduce((acc, r) => acc + (r.newSpenders || 0), 0);
    const conversion = latestRec.conversion !== undefined ? latestRec.conversion : (newFans > 0 ? (newSpenders / newFans) * 100 : 0);
    const apc = latestRec.apc || 0;
    const apv = latestRec.apv || 0;
    const arppu = latestRec.arppu || 0;

    const cfg = state.config.find(c => c.id === m.accountId);
    const assignedChatters = cfg && cfg.chatters.length > 0 ? cfg.chatters.join(', ') : '—';

    return {
      id: m.id,
      name: m.name,
      plan: m.plan,
      totalBonusPool: m.totalBonusPool,
      teamBonusPool: m.teamBonusPool,
      kpiBonusPool: m.kpiBonusPool,
      teamPct: m.teamPct,
      totalRevenue: factRevenue,
      runRate,
      goalProgressPct,
      goalStatusPct,
      newFans,
      spenders,
      conversion,
      apc,
      apv,
      arppu,
      assignedChatters
    };
  });
}

// Calculate Chatter Breakdown for selected month
function getChatterBreakdown() {
  const { daysPassed, daysInMonth } = getDaysInfo(state.selectedMonthKey);
  const kpiSettingsForMonth = kpiSettingsByMonth[state.selectedMonthKey] || state.kpiSettings;

  return kpiSettingsForMonth.map(kpi => {
    const cfg = state.config.find(c => c.modelName === kpi.model);
    const accountId = cfg ? cfg.id : null;

    const records = state.chatterWeekly.filter(cw => 
      cw.chatter.trim().toLowerCase() === kpi.chatter.trim().toLowerCase() && 
      (!accountId || cw.accountId === accountId) &&
      cw.monthKey === state.selectedMonthKey
    );

    const factSales = records.reduce((acc, r) => acc + (r.totalSales || 0), 0);
    const completionPct = kpi.targetPlan > 0 ? (factSales / kpi.targetPlan) * 100 : 0;
    const runRate = daysPassed > 0 ? (factSales / daysPassed) * daysInMonth : 0;
    const forecast = runRate;
    const isGoalAchieved = factSales >= kpi.targetPlan;

    // Actual CRM metrics aggregated across all weeks
    const totalPPVSent = records.reduce((acc, r) => acc + (r.ppvSent || 0), 0);
    const totalPPVSold = records.reduce((acc, r) => acc + (r.ppvSold || 0), 0);
    const totalPPVSales = records.reduce((acc, r) => acc + (r.ppvSales || 0), 0);

    const openRate = totalPPVSent > 0 ? (totalPPVSold / totalPPVSent) * 100 : (
      records.length > 0 ? records.reduce((acc, r) => acc + (r.openRate || 0), 0) / records.length : 0
    );
    const avgPriceSent = records.length > 0 ? records.reduce((acc, r) => acc + (r.avgPriceSent || 0), 0) / records.length : 0;
    const avgPriceSold = totalPPVSold > 0 ? (totalPPVSales / totalPPVSold) : (
      records.length > 0 ? records.reduce((acc, r) => acc + (r.avgPriceSold || 0), 0) / records.length : 0
    );
    const trt = records.length > 0 ? records.reduce((acc, r) => acc + (r.trt || 0), 0) / records.length : 0;

    return {
      chatter: kpi.chatter,
      model: kpi.model,
      targetPlan: kpi.targetPlan,
      factSales,
      completionPct,
      runRate,
      forecast,
      isGoalAchieved,
      targetOpenRate: kpi.targetOpenRate,
      openRate,
      targetAvgPrice: kpi.targetAvgPrice,
      avgPriceSent,
      avgPriceSold,
      targetTRT: kpi.targetTRT,
      trt
    };
  });
}

// Render Month Selector & Header Badges
function renderHeaderInfo() {
  const { daysPassed, daysInMonth, reportDateStr } = getDaysInfo(state.selectedMonthKey);
  
  const selectMonth = document.getElementById('select-month-picker');
  if (selectMonth) {
    selectMonth.innerHTML = state.months.map(m => `
      <option value="${m.key}" ${m.key === state.selectedMonthKey ? 'selected' : ''}>${m.label}</option>
    `).join('');
  }

  document.getElementById('header-report-date').textContent = reportDateStr;
  const monthShortMap = { '2026-12': 'Дек', '2026-11': 'Нояб', '2026-10': 'Окт', '2026-09': 'Сент', '2026-08': 'Авг', '2026-07': 'Июль' };
  const monthFullMap = { '2026-12': 'Декабря', '2026-11': 'Ноября', '2026-10': 'Октября', '2026-09': 'Сентября', '2026-08': 'Августа', '2026-07': 'Июля' };
  const monthName = monthShortMap[state.selectedMonthKey] || 'Мес';
  const fullMonthName = monthFullMap[state.selectedMonthKey] || 'Месяца';

  document.getElementById('header-days-passed').textContent = `${daysPassed} дн. (1–${daysPassed} ${monthName})`;
  document.getElementById('header-days-in-month').textContent = `${daysInMonth} дн.`;

  const cardTitleEl = document.getElementById('dash-card-title-revenue');
  if (cardTitleEl) {
    if (state.selectedMonthKey === '2026-12') {
      cardTitleEl.textContent = daysPassed >= 31 ? `Итоговая Выручка (1–31 Дек с PP)` : `Общая Выручка (1–${daysPassed} Дек)`;
    } else if (state.selectedMonthKey === '2026-11') {
      cardTitleEl.textContent = daysPassed >= 30 ? `Итоговая Выручка (1–30 Ноя с PP)` : `Общая Выручка (1–${daysPassed} Ноя)`;
    } else if (state.selectedMonthKey === '2026-10') {
      cardTitleEl.textContent = `Итоговая Выручка (1–31 Окт)`;
    } else {
      cardTitleEl.textContent = `Общая Выручка (1–${daysPassed} ${fullMonthName})`;
    }
  }
  const cardSubtextEl = document.getElementById('dash-card-subtext-revenue');
  if (cardSubtextEl) {
    if (state.selectedMonthKey === '2026-12') {
      cardSubtextEl.innerHTML = daysPassed >= 31
        ? `Итоговая выручка за 31 дн. Декабря по всем анкетам <br><span style="color: var(--accent-purple); font-weight: 600;">(включая +$1,217.43 PayPal: $320 + $321.60 + $300.83 + $275 | План $17.05k — Выполнение 101.8%)</span>`
        : `Текущая выручка за ${daysPassed} дн. Декабря по всем анкетам (План $17.05k)`;
    } else if (state.selectedMonthKey === '2026-11') {
      cardSubtextEl.innerHTML = daysPassed >= 30
        ? `Итоговая выручка за 30 дн. Ноября по всем 5 моделям <br><span style="color: var(--accent-purple); font-weight: 600;">(включая +$860.49 PayPal: Sunnery $585.49 + 1lolly $275.00 | План $16.6k | Факт $16,597.65 — Выполнение 100.0%)</span>`
        : `Текущая выручка за ${daysPassed} дн. Ноября по всем 5 моделям (План $16.6k)`;
    } else if (state.selectedMonthKey === '2026-10') {
      cardSubtextEl.innerHTML = `Итоговая выручка за 31 дн. Октября по всем 5 моделям <br><span style="color: var(--accent-purple); font-weight: 600;">(включая +$1,234.24 PayPal: Sunnery $987.63 + Blush $155.00 + 1lolly $91.61)</span>`;
    } else if (state.selectedMonthKey === '2026-09') {
      cardSubtextEl.innerHTML = `Итоговая выручка за 30 дн. Сентября по всем моделям <br><span style="color: var(--accent-purple); font-weight: 600;">(включая +$2,515.13 PayPal: Lolly $1,813.13 + Eva $652.00 + 1lolly $50.00)</span>`;
    } else if (state.selectedMonthKey === '2026-08') {
      cardSubtextEl.innerHTML = `Фактическая сумма за 31 дн. Августа <br><span style="color: var(--accent-purple); font-weight: 600;">(включая +$1,748.72 Внешние источники: PayPal + $30 Крипта + $44.72 Карта УКР)</span>`;
    } else {
      cardSubtextEl.innerHTML = `Фактическая сумма за прошлый отчетный месяц`;
    }
  }
}

// Render Main Dashboard Tab
function renderMainDashboard() {
  const models = getModelSummaries();
  const chatters = getChatterBreakdown();

  // Summary Metrics
  const grandPlan = models.reduce((acc, m) => acc + m.plan, 0);
  const unallocPP = (unallocatedPayPalByMonth && unallocatedPayPalByMonth[state.selectedMonthKey]) || 0;
  const grandFact = models.reduce((acc, m) => acc + m.totalRevenue, 0) + unallocPP;
  
  const { daysPassed, daysInMonth, isCurrent } = getDaysInfo(state.selectedMonthKey);
  const grandRunRate = daysPassed > 0 ? (grandFact / daysPassed) * daysInMonth : 0;

  document.getElementById('dash-grand-fact').textContent = formatCurrency(grandFact);
  document.getElementById('dash-grand-plan').textContent = formatCurrency(grandPlan);
  document.getElementById('dash-grand-pct').textContent = formatPercent((grandFact / grandPlan) * 100);
  document.getElementById('dash-grand-runrate').textContent = formatCurrency(grandRunRate);

  // Model Summary Cards Grid
  const modelCardsGrid = document.getElementById('model-cards-summary-grid');
  if (modelCardsGrid) {
    modelCardsGrid.innerHTML = models.map(m => `
      <div class="glass-card">
        <div class="card-header">
          <div style="font-family: var(--font-heading); font-size: 18px; font-weight: 700;">
            👑 ${m.name}
          </div>
          <span class="badge ${m.plan === 0 ? '' : (m.goalStatusPct >= 0 ? 'badge-on-schedule' : 'badge-behind')}">
            ${m.plan === 0 ? 'Запуск' : `${m.goalStatusPct >= 0 ? '🟢 На графике' : '🔴 Отстает'} (${m.goalStatusPct >= 0 ? '+' : ''}${m.goalStatusPct.toFixed(1)}%)`}
          </span>
        </div>
        
        <div class="card-value" style="font-size: 28px; margin: 12px 0 6px; color: var(--accent-green);">
          ${formatCurrency(m.totalRevenue)}
        </div>
        
        <div style="display: flex; justify-content: space-between; font-size: 13px; color: var(--text-muted); margin-bottom: 12px; align-items: center;">
          <span>План: <strong class="plan-pill-sm">${m.plan > 0 ? formatCurrency(m.plan) : 'Без плана'}</strong></span>
          <span>Прогноз: <strong style="color: var(--primary); font-family: var(--font-mono); font-size: 13px; font-weight: 600;">${formatCurrency(m.runRate)}</strong></span>
        </div>

        <!-- Progress Bar -->
        <div class="progress-bar-bg" style="height: 8px;">
          <div class="progress-bar-fill" style="width: ${m.plan > 0 ? Math.min(m.goalProgressPct, 100) : 0}%;"></div>
        </div>
        <div style="display: flex; justify-content: space-between; font-size: 11px; margin-top: 6px;">
          <span style="color: var(--text-muted);">Выполнение</span>
          <div style="font-weight: 600; color: var(--accent-amber);">${m.plan > 0 ? formatPercent(m.goalProgressPct) : '—'}</div>
        </div>

        <div style="margin-top: 14px; padding-top: 10px; border-top: 1px solid var(--border-color); display: flex; justify-content: space-between; font-size: 12px; color: var(--text-muted);">
          <span>New Fans: <strong style="color: var(--text-main);">${m.newFans}</strong></span>
          <span>Spenders: <strong style="color: var(--text-main);">${m.spenders}</strong></span>
          <span>ARPPU: <strong style="color: var(--primary);">$${m.arppu.toFixed(2)}</strong></span>
        </div>
      </div>
    `).join('');
  }

  // Model Summary Table
  const modelTableBody = document.getElementById('tbody-models-summary') || document.getElementById('model-summary-table-body');
  if (modelTableBody) {
    modelTableBody.innerHTML = models.map(m => `
      <tr>
        <td style="font-weight: 700; color: var(--text-main);">${m.name}</td>
        <td><span class="plan-pill">${m.plan > 0 ? formatCurrency(m.plan) : 'Без плана'}</span></td>
        <td style="font-family: var(--font-mono); font-weight: 700; color: var(--accent-green);">${formatCurrency(m.totalRevenue)}</td>
        <td style="font-family: var(--font-mono); font-weight: 600; color: var(--primary);">${formatCurrency(m.runRate)}</td>
        <td>
          ${m.plan > 0 ? `<span class="badge-status ${m.goalProgressPct >= 35 ? 'badge-green' : 'badge-amber'}">${formatPercent(m.goalProgressPct)}</span>` : `<span style="color: var(--text-muted);">—</span>`}
        </td>
        <td style="font-family: var(--font-mono); color: ${m.plan === 0 ? 'var(--text-muted)' : (m.goalStatusPct >= 0 ? 'var(--accent-green)' : 'var(--accent-rose)')};">
          ${m.plan > 0 ? `${m.goalStatusPct >= 0 ? '+' : ''}${m.goalStatusPct.toFixed(1)}%` : 'Запуск'}
        </td>
        <td>${m.newFans}</td>
        <td>${m.spenders}</td>
        <td>${formatPercent(m.conversion)}</td>
        <td style="font-family: var(--font-mono); font-weight: 600; color: var(--accent-purple);">${m.apc > 0 ? m.apc.toFixed(2) : '—'}</td>
        <td>$${m.apv.toFixed(2)}</td>
        <td style="font-size: 13px; color: var(--text-muted);">${m.assignedChatters}</td>
      </tr>
    `).join('');
  }

  // Chatter Performance Table (supports both per-model KPI mode and aggregated mode without account split)
  const aggregatedChatters = state.chatterWeekly.filter(cw => cw.monthKey === state.selectedMonthKey && cw.isAggregated);
  const chatterSection = document.getElementById('chatter-performance-section');
  const chatterThead = document.getElementById('thead-chatter-summary');
  const chatterSubtitle = document.getElementById('chatter-section-subtitle');
  const chatterTableBody = document.getElementById('tbody-chatter-summary') || document.getElementById('chatter-perf-table-body');

  if (chatterSection) {
    chatterSection.style.display = (chatters.length > 0 || aggregatedChatters.length > 0) ? '' : 'none';
  }

  if (chatterTableBody && aggregatedChatters.length > 0 && chatters.length === 0) {
    if (chatterSubtitle) {
      chatterSubtitle.textContent = 'Сводные метрики по всем анкетам (без разделения по страницам)';
    }
    if (chatterThead) {
      chatterThead.innerHTML = `
        <tr>
          <th>Чаттер</th>
          <th>Анкет</th>
          <th>Часы (Clocked)</th>
          <th>Продажи ($)</th>
          <th>Impact</th>
          <th>$/час</th>
          <th>Run Rate</th>
          <th>TRT</th>
          <th>PPV (Отпр / Купл)</th>
          <th>Open Rate</th>
          <th>Avg PPV</th>
          <th>Покупатели</th>
        </tr>
      `;
    }

    const totalSalesAll = aggregatedChatters.reduce((s, r) => s + (r.totalSales || 0), 0);
    const totalHoursAll = aggregatedChatters.reduce((s, r) => s + (r.clockedHours || 0), 0);
    const totalPPVSentAll = aggregatedChatters.reduce((s, r) => s + (r.ppvSent || 0), 0);
    const totalPPVSoldAll = aggregatedChatters.reduce((s, r) => s + (r.ppvSold || 0), 0);
    const totalPPVSalesAll = aggregatedChatters.reduce((s, r) => s + (r.ppvSales || 0), 0);
    const totalSpendersAll = aggregatedChatters.reduce((s, r) => s + (r.spenders || 0), 0);
    const totalRunRateAll = daysPassed > 0 ? (totalSalesAll / daysPassed) * daysInMonth : 0;
    const avgOpenRateAll = totalPPVSentAll > 0 ? (totalPPVSoldAll / totalPPVSentAll) * 100 : 0;
    const avgPPVAll = totalPPVSoldAll > 0 ? (totalPPVSalesAll / totalPPVSoldAll) : 0;
    const totalHrsInt = Math.floor(totalHoursAll);
    const totalMinsInt = Math.round((totalHoursAll - totalHrsInt) * 60);

    const rowsHtml = aggregatedChatters.map(r => {
      const perHour = r.clockedHours > 0 ? (r.totalSales / r.clockedHours) : 0;
      const runRate = daysPassed > 0 ? (r.totalSales / daysPassed) * daysInMonth : 0;
      const trtColor = r.trt <= 180 ? 'var(--accent-green)' : (r.trt <= 260 ? 'var(--text-main)' : 'var(--accent-rose)');
      const orClass = r.openRate >= 35 ? 'badge-green' : 'badge-amber';

      return `
        <tr>
          <td style="font-weight: 700; color: var(--text-main);">${r.chatter}</td>
          <td style="font-family: var(--font-mono); color: var(--text-muted);">${r.accountsCount}</td>
          <td style="font-family: var(--font-mono); color: var(--text-muted);">${r.clockedTime}</td>
          <td style="font-family: var(--font-mono); font-weight: 700; color: var(--accent-green);">${formatCurrency(r.totalSales)}</td>
          <td><span class="plan-pill-sm">${r.impact.toFixed(1)}%</span></td>
          <td style="font-family: var(--font-mono); font-weight: 600;">$${perHour.toFixed(2)}/ч</td>
          <td style="font-family: var(--font-mono); color: var(--primary); font-weight: 600;">${formatCurrency(runRate)}</td>
          <td style="font-family: var(--font-mono); font-weight: 600; color: ${trtColor};">${r.trtStr || `${Math.round(r.trt)}s`}</td>
          <td style="font-family: var(--font-mono);">${r.ppvSent} / <strong>${r.ppvSold}</strong></td>
          <td><span class="badge-status ${orClass}">${r.openRate.toFixed(1)}%</span></td>
          <td style="font-family: var(--font-mono); font-weight: 600;">$${r.avgPriceSold.toFixed(2)}</td>
          <td style="font-family: var(--font-mono);">${r.spenders} <span style="font-size: 11px; color: var(--text-muted);">(${r.newSpenders} нов.)</span></td>
        </tr>
      `;
    }).join('');

    const totalRowHtml = `
      <tr style="border-top: 2px solid var(--border-color); font-weight: 700;">
        <td style="color: var(--text-main);">ИТОГО (5 чаттеров)</td>
        <td style="font-family: var(--font-mono); color: var(--text-muted);">—</td>
        <td style="font-family: var(--font-mono); color: var(--text-main);">${totalHrsInt}h ${totalMinsInt}m</td>
        <td style="font-family: var(--font-mono); color: var(--accent-green);">${formatCurrency(totalSalesAll)}</td>
        <td><span class="plan-pill-sm">100.0%</span></td>
        <td style="font-family: var(--font-mono);">$${(totalHoursAll > 0 ? totalSalesAll / totalHoursAll : 0).toFixed(2)}/ч</td>
        <td style="font-family: var(--font-mono); color: var(--primary);">${formatCurrency(totalRunRateAll)}</td>
        <td style="font-family: var(--font-mono); color: var(--text-muted);">—</td>
        <td style="font-family: var(--font-mono);">${totalPPVSentAll} / <strong>${totalPPVSoldAll}</strong></td>
        <td><span class="badge-status badge-green">${avgOpenRateAll.toFixed(1)}%</span></td>
        <td style="font-family: var(--font-mono);">$${avgPPVAll.toFixed(2)}</td>
        <td style="font-family: var(--font-mono);">${totalSpendersAll}</td>
      </tr>
    `;

    chatterTableBody.innerHTML = rowsHtml + totalRowHtml;
  } else if (chatterTableBody) {
    if (chatterSubtitle) {
      chatterSubtitle.textContent = 'Личные продажи к плану';
    }
    if (chatterThead) {
      chatterThead.innerHTML = `
        <tr>
          <th>Чаттер</th>
          <th>Модель</th>
          <th>План ($)</th>
          <th>Факт ($)</th>
          <th>Выполнение</th>
          <th>Run Rate</th>
          <th>TRT (с)</th>
          <th>Open Rate</th>
          <th>Avg Price</th>
          <th>Статус</th>
        </tr>
      `;
    }
    chatterTableBody.innerHTML = chatters.map(c => {
      let statusMarkup = '';
      if (c.completionPct >= 98 || c.isGoalAchieved) {
        statusMarkup = `<span class="badge-status badge-green">🟢 Выполнен</span>`;
      } else if (isCurrent) {
        statusMarkup = `<span class="badge-status badge-amber">🟡 В процессе</span>`;
      } else if (c.completionPct >= 80) {
        statusMarkup = `<span class="badge-status badge-amber">🟠 Очень близко</span>`;
      } else {
        statusMarkup = `<span class="badge-status" style="background: rgba(244, 63, 94, 0.15); border: 1px solid rgba(244, 63, 94, 0.3); color: #f43f5e; padding: 4px 10px; border-radius: 999px; font-size: 12px; font-weight: 600;">🔴 Не выполнен</span>`;
      }

      return `
      <tr>
        <td style="font-weight: 700; color: var(--text-main);">${c.chatter}</td>
        <td><span style="background: rgba(192, 132, 252, 0.15); border: 1px solid rgba(192, 132, 252, 0.3); color: var(--accent-purple); padding: 3px 10px; border-radius: 999px; font-size: 12px; font-weight: 600;">${c.model}</span></td>
        <td><span class="plan-pill-sm">${formatCurrency(c.targetPlan)}</span></td>
        <td style="font-family: var(--font-mono); font-weight: 700; color: var(--accent-green);">${formatCurrency(c.factSales)}</td>
        <td>
          <span class="badge-status ${c.completionPct >= 80 ? 'badge-green' : 'badge-amber'}">
            ${formatPercent(c.completionPct)}
          </span>
        </td>
        <td style="font-family: var(--font-mono); color: var(--primary); font-weight: 600;">${c.forecast > 0 ? formatCurrency(c.forecast) : '—'}</td>
        <td style="font-family: var(--font-mono);">${c.trt > 0 ? `${Math.round(c.trt)}s` : '—'} (Цель ${c.targetTRT}s)</td>
        <td>${c.openRate > 0 ? formatPercent(c.openRate) : '—'} (Цель ${formatPercent(c.targetOpenRate)})</td>
        <td>${c.avgPriceSold > 0 ? `$${c.avgPriceSold.toFixed(2)}` : '—'} (Цель $${c.targetAvgPrice})</td>
        <td>${statusMarkup}</td>
      </tr>
      `;
    }).join('');
  }
}

// Render Chatter Weekly Dynamics
function renderChatterWeeklyDynamics() {
  const select = document.getElementById('select-chatter') || document.getElementById('select-chatter-weekly');
  if (!select) return;

  const monthKpis = kpiSettingsByMonth[state.selectedMonthKey] || [];
  const monthChatters = state.chatterWeekly.filter(w => w.monthKey === state.selectedMonthKey).map(w => w.chatter);
  const uniqueChatters = Array.from(new Set([...monthKpis.map(k => k.chatter), ...monthChatters]));
  select.innerHTML = uniqueChatters.map(c => `
    <option value="${c}" ${c === state.selectedChatter ? 'selected' : ''}>${c}</option>
  `).join('');

  const currentChatter = select.value || state.selectedChatter;
  const records = state.chatterWeekly.filter(w => 
    w.chatter.trim().toLowerCase() === currentChatter.trim().toLowerCase() &&
    (w.monthKey === state.selectedMonthKey || !w.monthKey)
  );

  const tbody = document.getElementById('tbody-chatter-weekly') || document.getElementById('chatter-weekly-table-body');
  if (!tbody) return;

  const getVal = (wName, key, isSum = true) => {
    const matching = records.filter(r => r.week === wName);
    if (matching.length === 0) return 0;
    if (isSum) {
      return matching.reduce((a, r) => a + (r[key] || 0), 0);
    } else {
      const vals = matching.map(r => r[key] || 0).filter(v => v > 0);
      return vals.length > 0 ? vals.reduce((a, b) => a + b, 0) / vals.length : 0;
    }
  };

  const getSum = (key) => records.reduce((a,r) => a + (r[key] || 0), 0);
  const getAvg = (key) => {
    const vals = records.map(r => r[key] || 0).filter(v => v > 0);
    return vals.length > 0 ? vals.reduce((a,b) => a+b, 0) / vals.length : 0;
  };

  const metricsConfig = [
    { label: 'Total Sales ($)', key: 'totalSales', isCurrency: true, isSum: true },
    { label: 'PPV Sales ($)', key: 'ppvSales', isCurrency: true, isSum: true },
    { label: 'Tips ($)', key: 'tips', isCurrency: true, isSum: true },
    { label: 'Total Messages Sent', key: 'messages', isNum: true, isSum: true },
    { label: 'Free Media Sent', key: 'freeMedia', isNum: true, isSum: true },
    { label: 'PPV Messages Sent', key: 'ppvSent', isNum: true, isSum: true },
    { label: 'PPV Messages Sold', key: 'ppvSold', isNum: true, isSum: true },
    { label: 'Total Chats Handled', key: 'chats', isNum: true, isSum: true },
    { label: 'Words Sent', key: 'words', isNum: true, isSum: true },
    { label: 'Avg Response Time (sec)', key: 'trt', isNum: true, isSum: false },
    { label: 'Avg PPV Purchase ($)', key: 'avgPPV', isCurrency: true, isSum: false },
    { label: 'PPV Open Rate (%)', key: 'openRate', isPct: true, isSum: false },
    { label: 'Avg Price Sent ($)', key: 'avgPriceSent', isCurrency: true, isSum: false },
    { label: 'Avg Price Sold ($)', key: 'avgPriceSold', isCurrency: true, isSum: false }
  ];

  tbody.innerHTML = metricsConfig.map(m => {
    const w1 = getVal('Week 1', m.key, m.isSum);
    const w2 = getVal('Week 2', m.key, m.isSum);
    const w3 = getVal('Week 3', m.key, m.isSum);
    const w4 = getVal('Week 4', m.key, m.isSum);
    const totAvg = m.isSum ? getSum(m.key) : getAvg(m.key);

    const fmt = (v) => {
      if (m.isCurrency) return formatCurrency(v);
      if (m.isPct) return formatPercent(v);
      return formatNumber(v);
    };

    return `
      <tr>
        <td style="font-weight: 600; color: var(--text-main);">${m.label}</td>
        <td style="font-family: var(--font-mono);">${fmt(w1)}</td>
        <td style="font-family: var(--font-mono);">${w2 ? fmt(w2) : '—'}</td>
        <td style="font-family: var(--font-mono);">${w3 ? fmt(w3) : '—'}</td>
        <td style="font-family: var(--font-mono);">${w4 ? fmt(w4) : '—'}</td>
        <td style="font-family: var(--font-mono); font-weight: 700; color: var(--primary);">${fmt(totAvg)}</td>
      </tr>
    `;
  }).join('');
}

// Render Model Weekly Dynamics
function renderModelWeeklyDynamics() {
  const select = document.getElementById('select-model') || document.getElementById('select-model-weekly');
  if (!select) return;

  select.innerHTML = state.models.map(m => `
    <option value="${m.accountId}" ${m.accountId === state.selectedModelId ? 'selected' : ''}>${m.name}</option>
  `).join('');

  const currentAccId = select.value || state.selectedModelId;
  const records = state.modelWeekly.filter(w => 
    w.accountId === currentAccId && 
    (w.monthKey === state.selectedMonthKey || !w.monthKey)
  );

  const tbody = document.getElementById('tbody-model-weekly') || document.getElementById('model-weekly-table-body');
  if (!tbody) return;

  const getVal = (wName, key) => {
    const rec = records.find(r => r.week === wName);
    return rec ? (rec[key] || 0) : 0;
  };

  const getSum = (key) => records.reduce((a,r) => a + (r[key] || 0), 0);
  const getAvg = (key) => {
    const vals = records.map(r => r[key] || 0).filter(v => v > 0);
    return vals.length > 0 ? vals.reduce((a,b) => a+b, 0) / vals.length : 0;
  };

  const metricsConfig = [
    { label: 'Total Net Revenue ($)', key: 'totalRevenue', isCurrency: true, isSum: true },
    { label: 'Revenue Goal ($)', key: 'plan', isCurrency: true, isSum: false },
    { label: 'Goal Progress (%)', key: 'goalProgressPct', isPct: true, isSum: false },
    { label: 'Monthly Run Rate ($)', key: 'runRate', isCurrency: true, isSum: false },
    { label: 'New Fans Count', key: 'newFans', isNum: true, isSum: true },
    { label: 'PPV Net Revenue ($)', key: 'ppvRev', isCurrency: true, isSum: true },
    { label: 'Tips Net Revenue ($)', key: 'tipsRev', isCurrency: true, isSum: true },
    { label: 'Transactions Count', key: 'transactions', isNum: true, isSum: true },
    { label: 'APC (Actions Per Chatter)', key: 'apc', isNum: true, isSum: false },
    { label: 'APV (Avg Purchase Value)', key: 'apv', isCurrency: true, isSum: false },
    { label: 'ARPPU ($)', key: 'arppu', isCurrency: true, isSum: false }
  ];

  tbody.innerHTML = metricsConfig.map(m => {
    const w1 = getVal('Week 1', m.key);
    const w2 = getVal('Week 2', m.key);
    const w3 = getVal('Week 3', m.key);
    const w4 = getVal('Week 4', m.key);
    const totAvg = m.isSum ? getSum(m.key) : getAvg(m.key);

    const fmt = (v) => {
      if (m.isCurrency) return formatCurrency(v);
      if (m.isPct) return formatPercent(v);
      return formatNumber(v);
    };

    return `
      <tr>
        <td style="font-weight: 600; color: var(--text-main);">${m.label}</td>
        <td style="font-family: var(--font-mono);">${m.key === 'plan' && w1 ? `<span class="plan-pill-sm">${fmt(w1)}</span>` : fmt(w1)}</td>
        <td style="font-family: var(--font-mono);">${w2 ? (m.key === 'plan' ? `<span class="plan-pill-sm">${fmt(w2)}</span>` : fmt(w2)) : '—'}</td>
        <td style="font-family: var(--font-mono);">${w3 ? (m.key === 'plan' ? `<span class="plan-pill-sm">${fmt(w3)}</span>` : fmt(w3)) : '—'}</td>
        <td style="font-family: var(--font-mono);">${w4 ? (m.key === 'plan' ? `<span class="plan-pill-sm">${fmt(w4)}</span>` : fmt(w4)) : '—'}</td>
        <td style="font-family: var(--font-mono); font-weight: 700; color: var(--primary);">${m.key === 'plan' ? `<span class="plan-pill">${fmt(totAvg)}</span>` : fmt(totAvg)}</td>
      </tr>
    `;
  }).join('');
}

// Download CSV
function downloadCSV() {
  const chatters = getChatterBreakdown();
  let csv = `Month,Chatter,Model,Plan ($),Fact ($),Completion %,Open Rate,Avg Price,TRT,Run Rate\n`;

  chatters.forEach(c => {
    csv += `"${state.selectedMonthKey}","${c.chatter}","${c.model}",${c.targetPlan},${c.factSales},${c.completionPct.toFixed(2)},${c.openRate.toFixed(2)},${c.avgPriceSold.toFixed(2)},${c.trt.toFixed(1)},${c.forecast.toFixed(2)}\n`;
  });

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.setAttribute('href', url);
  link.setAttribute('download', `chatter_crm_raw_export_1_12_august.csv`);
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

// Navigation Tabs
function setupNavigation() {
  const tabs = document.querySelectorAll('.tab-btn[data-tab]');
  const toggleArchiveBtn = document.getElementById('btn-toggle-archive');
  const archiveMenu = document.getElementById('archive-dropdown-menu');

  tabs.forEach(tab => {
    tab.addEventListener('click', () => {
      tabs.forEach(t => t.classList.remove('active'));
      document.querySelectorAll('.tab-content').forEach(c => c.classList.remove('active'));

      tab.classList.add('active');
      const targetId = tab.dataset.tab;
      const targetContent = document.getElementById(targetId);
      if (targetContent) {
        targetContent.classList.add('active');
      }

      // If clicked inside archive menu, close archive menu
      if (archiveMenu) {
        archiveMenu.style.display = 'none';
      }

      // If an archived tab was selected, update toggle button text
      if (toggleArchiveBtn) {
        if (tab.classList.contains('archive-dropdown-item')) {
          toggleArchiveBtn.style.borderColor = 'var(--primary)';
          toggleArchiveBtn.style.color = 'var(--text-main)';
          toggleArchiveBtn.style.background = 'rgba(56, 189, 248, 0.1)';
        } else {
          toggleArchiveBtn.style.borderColor = 'rgba(255, 255, 255, 0.12)';
          toggleArchiveBtn.style.color = 'var(--text-muted)';
          toggleArchiveBtn.style.background = 'rgba(255, 255, 255, 0.04)';
        }
      }
    });
  });

  if (toggleArchiveBtn && archiveMenu) {
    toggleArchiveBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      archiveMenu.style.display = archiveMenu.style.display === 'block' ? 'none' : 'block';
    });

    document.addEventListener('click', (e) => {
      if (!archiveMenu.contains(e.target) && e.target !== toggleArchiveBtn) {
        archiveMenu.style.display = 'none';
      }
    });
  }
}

// Event Listeners
function setupEvents() {
  document.getElementById('select-month-picker')?.addEventListener('change', (e) => {
    state.selectedMonthKey = e.target.value;
    renderHeaderInfo();
    renderMainDashboard();
    renderChatterWeeklyDynamics();
    renderModelWeeklyDynamics();
  });

  const selectChatter = document.getElementById('select-chatter') || document.getElementById('select-chatter-weekly');
  selectChatter?.addEventListener('change', (e) => {
    state.selectedChatter = e.target.value;
    renderChatterWeeklyDynamics();
  });

  const selectModel = document.getElementById('select-model') || document.getElementById('select-model-weekly');
  selectModel?.addEventListener('change', (e) => {
    state.selectedModelId = e.target.value;
    renderModelWeeklyDynamics();
  });

  document.getElementById('btn-export-csv')?.addEventListener('click', downloadCSV);
}

// Initialize Application
document.addEventListener('DOMContentLoaded', () => {
  renderHeaderInfo();
  renderMainDashboard();
  renderChatterWeeklyDynamics();
  renderModelWeeklyDynamics();
  setupNavigation();
  setupEvents();
  setupExcelConverter();
  initFinanceModule();
});
