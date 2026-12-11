/**
 * StashBook Business Analytics Grouped Vertical Bar Chart Engine v3.0
 * Grouped vertical bar charts representing Sales, Purchases, and Expenses.
 * Features compact Indian Rupee (₹1K, ₹10K, ₹1L, ₹1Cr) / global currency formatting,
 * responsive SVG rendering, zero-state display, interactive tooltips, and accessible legends.
 */

class ChartEngine {
  constructor() {
    this.timeframe = '30D';
    this.initResizeListener();
  }

  initResizeListener() {
    if (typeof window !== 'undefined') {
      let resizeTimer;
      window.addEventListener('resize', () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => this.render(), 150);
      });
    }
  }

  setTimeframe(tf) {
    this.timeframe = tf;
    document.querySelectorAll('.chart-tf-btn').forEach(btn => {
      btn.classList.toggle('active', btn.dataset.tf === tf);
    });
    this.render();
  }

  formatCompactCurrency(val, currency = 'USD') {
    const num = Number(val) || 0;
    const abs = Math.abs(num);
    const sign = num < 0 ? '-' : '';

    let symbol = '$';
    const isINR = currency === 'INR';
    if (window.stashState && window.stashState.state?.company?.currencySymbol) {
      symbol = window.stashState.state.company.currencySymbol;
    } else if (isINR) {
      symbol = '₹';
    }

    if (isINR) {
      if (abs >= 10000000) return `${sign}${symbol}${(abs / 10000000).toFixed(1)}Cr`;
      if (abs >= 100000) return `${sign}${symbol}${(abs / 100000).toFixed(1)}L`;
      if (abs >= 1000) return `${sign}${symbol}${(abs / 1000).toFixed(1)}K`;
      return `${sign}${symbol}${Math.round(abs)}`;
    }

    if (abs >= 1000000) return `${sign}${symbol}${(abs / 1000000).toFixed(1)}M`;
    if (abs >= 1000) return `${sign}${symbol}${(abs / 1000).toFixed(1)}K`;
    return `${sign}${symbol}${Math.round(abs)}`;
  }

  async render() {
    const container = document.getElementById('analytics-chart-container');
    if (!container) return;

    let data;
    try {
      if (window.apiClient && window.apiClient.getChartData) {
        const res = await window.apiClient.getChartData(this.timeframe);
        data = res.chartData || res.data || res;
      }
    } catch (err) {
      console.warn('[StashBook Charts] Fallback to state:', err.message);
    }

    if (!data || !Array.isArray(data) || data.length === 0) {
      if (window.stashState && window.stashState.getChartData) {
        data = window.stashState.getChartData(this.timeframe);
      }
    }

    if (!Array.isArray(data)) data = [];

    const currency = window.stashState?.state?.company?.currency || 'USD';
    const fmt = val => (window.stashState && window.stashState.formatCurrency ? window.stashState.formatCurrency(val, currency) : `$${val}`);

    const hasData = data.some(d => (d.revenue || 0) > 0 || (d.purchases || 0) > 0 || (d.expenses || 0) > 0);

    if (!hasData) {
      container.innerHTML = `
        <div style="display:flex;flex-direction:column;align-items:center;justify-content:center;height:240px;color:var(--sb-text-muted);padding:24px;text-align:center;">
          <div style="font-size:44px;margin-bottom:12px;opacity:0.8;">📊</div>
          <div style="font-weight:700;font-size:16px;color:var(--sb-text-main);letter-spacing:-0.2px;">No Transactions in Selected Period</div>
          <div style="font-size:13px;margin-top:6px;max-width:360px;line-height:1.5;">
            Create invoices, record vendor bills, or log operational expenses to visualize your sales, purchases, and expenses.
          </div>
        </div>`;
      return;
    }

    // Responsive dimensions
    const isMobile = window.innerWidth <= 600;
    const isTablet = window.innerWidth <= 900;
    const width = container.clientWidth || 800;
    const height = isMobile ? 220 : 260;
    const pad = {
      top: 24,
      right: isMobile ? 12 : 24,
      bottom: 40,
      left: isMobile ? 48 : 64
    };

    const innerW = width - pad.left - pad.right;
    const innerH = height - pad.top - pad.bottom;

    // Find peak value across Sales, Purchases, and Expenses
    const maxVal = Math.max(
      ...data.map(d => Math.max(Number(d.revenue || 0), Number(d.purchases || 0), Number(d.expenses || 0))),
      100
    ) * 1.15;

    // Scale helper
    const getY = val => height - pad.bottom - (Math.max(val, 0) / maxVal) * innerH;
    const baseY = height - pad.bottom;

    const groupCount = data.length;
    const groupWidth = innerW / (groupCount || 1);
    const barSpacing = isMobile ? 2 : 3;
    const barW = Math.min(Math.max((groupWidth - (isMobile ? 10 : 20)) / 3 - barSpacing, 4), 22);

    // Generate Y-axis grid ticks (4 intervals)
    const tickCount = 4;
    const yTicks = [];
    for (let i = 0; i <= tickCount; i++) {
      const val = (maxVal * i) / tickCount;
      yTicks.push({
        val,
        y: getY(val),
        label: this.formatCompactCurrency(val, currency)
      });
    }

    // SVG grouped bars: Sales (Green), Purchases (Indigo), Expenses (Red)
    const barsSvg = data.map((d, i) => {
      const groupCenterX = pad.left + (i + 0.5) * groupWidth;
      const sales = Math.max(Number(d.revenue || 0), 0);
      const purchases = Math.max(Number(d.purchases || 0), 0);
      const expenses = Math.max(Number(d.expenses || 0), 0);

      // Sales Bar (Emerald #10B981)
      const salesH = Math.abs(getY(sales) - baseY);
      const salesY = baseY - salesH;
      const salesX = groupCenterX - barW * 1.5 - barSpacing;

      // Purchases Bar (Indigo #6366F1)
      const purcH = Math.abs(getY(purchases) - baseY);
      const purcY = baseY - purcH;
      const purcX = groupCenterX - barW * 0.5;

      // Expenses Bar (Rose/Red #EF4444)
      const expH = Math.abs(getY(expenses) - baseY);
      const expY = baseY - expH;
      const expX = groupCenterX + barW * 0.5 + barSpacing;

      // Responsive X-axis label reduction
      const showLabel = !isMobile || (i % 2 === 0) || (i === data.length - 1);

      return `
        <g class="chart-group" data-label="${d.label || ''}"
           data-sales="${sales}" data-purch="${purchases}" data-exp="${expenses}" tabindex="0"
           aria-label="${d.label || ''}: Sales ${fmt(sales)}, Purchases ${fmt(purchases)}, Expenses ${fmt(expenses)}">

          <!-- Sales Bar -->
          <rect x="${salesX}" y="${salesY}" width="${barW}" height="${Math.max(salesH, 1)}"
                rx="3" fill="#10B981" class="chart-bar-rect chart-bar-sales">
            <title>Sales: ${fmt(sales)}</title>
          </rect>

          <!-- Purchases Bar -->
          <rect x="${purcX}" y="${purcY}" width="${barW}" height="${Math.max(purcH, 1)}"
                rx="3" fill="#6366F1" class="chart-bar-rect chart-bar-purchases">
            <title>Purchases: ${fmt(purchases)}</title>
          </rect>

          <!-- Expenses Bar -->
          <rect x="${expX}" y="${expY}" width="${barW}" height="${Math.max(expH, 1)}"
                rx="3" fill="#EF4444" class="chart-bar-rect chart-bar-expenses">
            <title>Expenses: ${fmt(expenses)}</title>
          </rect>

          <!-- Transparent Hit Target for Touch / Hover -->
          <rect x="${groupCenterX - groupWidth / 2}" y="${pad.top}" width="${groupWidth}" height="${innerH}"
                fill="transparent" class="chart-hit-area" style="cursor:pointer;"/>

          <!-- X Axis Label -->
          ${showLabel ? `
            <text x="${groupCenterX}" y="${height - 12}" font-size="${isMobile ? 9.5 : 11}"
                  font-weight="600" fill="#64748B" text-anchor="middle">
              ${d.label || ''}
            </text>
          ` : ''}
        </g>
      `;
    }).join('');

    container.innerHTML = `
      <div style="position:relative;width:100%;" role="region" aria-label="Business Performance Grouped Vertical Bar Chart">
        <svg class="chart-svg" viewBox="0 0 ${width} ${height}" preserveAspectRatio="none" style="width:100%;height:${height}px;overflow:visible;">
          <!-- Horizontal Grid Lines & Y-Labels -->
          ${yTicks.map(t => `
            <line x1="${pad.left}" y1="${t.y}" x2="${width - pad.right}" y2="${t.y}" stroke="rgba(148,163,184,0.18)" stroke-dasharray="3,3"/>
            <text x="${pad.left - 8}" y="${t.y + 4}" font-size="${isMobile ? 9 : 10.5}" font-weight="600" fill="#94A3B8" text-anchor="end">
              ${t.label}
            </text>
          `).join('')}

          <!-- Zero Baseline -->
          <line x1="${pad.left}" y1="${baseY}" x2="${width - pad.right}" y2="${baseY}" stroke="#94A3B8" stroke-width="1.5" opacity="0.8"/>

          <!-- Grouped Bars -->
          ${barsSvg}
        </svg>

        <!-- Interactive Tooltip Box -->
        <div id="chart-tooltip-box" class="chart-tooltip" style="position:absolute;pointer-events:none;opacity:0;transition:opacity 0.15s ease, transform 0.15s ease;z-index:20;background:rgba(15,23,42,0.95);backdrop-filter:blur(8px);border:1px solid rgba(255,255,255,0.15);border-radius:8px;padding:8px 12px;font-size:12px;color:white;box-shadow:0 8px 24px rgba(0,0,0,0.3);"></div>

        <!-- Accessible Legend: Sales, Purchases, Expenses -->
        <div class="chart-legend" style="display:flex;justify-content:center;align-items:center;gap:20px;margin-top:10px;flex-wrap:wrap;font-size:12.5px;font-weight:600;color:var(--sb-text-muted);">
          <span class="legend-item" style="display:inline-flex;align-items:center;gap:6px;">
            <span class="legend-dot" style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#10B981;"></span>
            Total Sales
          </span>
          <span class="legend-item" style="display:inline-flex;align-items:center;gap:6px;">
            <span class="legend-dot" style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#6366F1;"></span>
            Total Purchases
          </span>
          <span class="legend-item" style="display:inline-flex;align-items:center;gap:6px;">
            <span class="legend-dot" style="display:inline-block;width:10px;height:10px;border-radius:2px;background:#EF4444;"></span>
            Operating Expenses
          </span>
        </div>
      </div>
    `;

    // Bind Tooltip interactions
    const tooltip = container.querySelector('#chart-tooltip-box');
    container.querySelectorAll('.chart-group').forEach(group => {
      const showTip = () => {
        const label = group.dataset.label;
        const sales = Number(group.dataset.sales || 0);
        const purch = Number(group.dataset.purch || 0);
        const exp = Number(group.dataset.exp || 0);

        tooltip.innerHTML = `
          <div style="font-weight:700;margin-bottom:6px;border-bottom:1px solid rgba(255,255,255,0.15);padding-bottom:3px;">${label}</div>
          <div style="color:#34D399;margin-bottom:3px;display:flex;justify-content:space-between;gap:12px;">
            <span>● Sales:</span> <strong>${fmt(sales)}</strong>
          </div>
          <div style="color:#818CF8;margin-bottom:3px;display:flex;justify-content:space-between;gap:12px;">
            <span>● Purchases:</span> <strong>${fmt(purch)}</strong>
          </div>
          <div style="color:#F87171;display:flex;justify-content:space-between;gap:12px;">
            <span>● Expenses:</span> <strong>${fmt(exp)}</strong>
          </div>
        `;

        const rect = group.getBoundingClientRect();
        const cr = container.getBoundingClientRect();
        const leftPos = Math.max(Math.min(rect.left - cr.left + rect.width / 2 - 70, cr.width - 170), 10);
        const topPos = Math.max(rect.top - cr.top - 85, 0);

        tooltip.style.left = `${leftPos}px`;
        tooltip.style.top = `${topPos}px`;
        tooltip.style.opacity = '1';
      };

      const hideTip = () => {
        tooltip.style.opacity = '0';
      };

      group.addEventListener('mouseenter', showTip);
      group.addEventListener('mouseleave', hideTip);
      group.addEventListener('focus', showTip);
      group.addEventListener('blur', hideTip);
      group.addEventListener('touchstart', showTip, { passive: true });
    });
  }
}

window.chartEngine = new ChartEngine();
