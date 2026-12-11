// การ์ดตัวเลข กราฟแท่ง และแท่งแนวนอน สำหรับ Dashboard
import { $, esc } from '../core/dom.js';
import { pad2, fmtNum } from '../core/format.js';
import { table } from '../core/ui.js';

// การ์ดตัวเลข [{ label, value, icon, sub?, tone? }]
export const statTiles = tiles =>
  `<div class="stat-grid">${tiles
    .map(
      t => `
  <div class="stat-tile${t.tone ? ' ' + t.tone : ''}">
    <div class="stat-label"><i class="bi bi-${t.icon}"></i> ${t.label}</div>
    <div class="stat-value">${fmtNum(t.value)}</div>
    ${t.sub ? `<div class="stat-sub">${t.sub}</div>` : ''}
  </div>`
    )
    .join('')}</div>`;

// เดือนทั้งหมดในช่วง (YYYY-MM) — เดือนที่ไม่มีข้อมูลจะได้แสดงเป็น 0
export function monthsBetween(from, to) {
  const out = [];
  let [y, m] = from.slice(0, 7).split('-').map(Number);
  const end = to.slice(0, 7);
  while (`${y}-${pad2(m)}` <= end) {
    out.push(`${y}-${pad2(m)}`);
    if (++m > 12) {
      m = 1;
      y++;
    }
  }
  return out;
}

export const fmtMonth = ym =>
  new Date(ym + '-01T00:00:00').toLocaleDateString('th-TH', { month: 'short', year: '2-digit' });

export const fmtMonthLong = ym =>
  new Date(ym + '-01T00:00:00').toLocaleDateString('th-TH', { month: 'long', year: 'numeric' });

// ค่าบนแกน y: จำนวนเต็ม 0..top ประมาณ 4 ช่อง
export function niceTicks(max) {
  if (max <= 0) return [0, 1];
  const raw = max / 4;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(
    1,
    [1, 2, 5, 10].map(k => k * mag).find(s => s >= raw)
  );
  const ticks = [];
  for (let v = 0; v <= Math.ceil(max / step) * step; v += step) ticks.push(v);
  return ticks;
}

// กราฟแท่งแบบกลุ่ม (หลายชุดข้อมูลต่อหมวด) + legend + tooltip + ปุ่มดูเป็นตาราง
// series: [{ key, label }] (สีตามลำดับ series-1..3), rows: [{ label, longLabel, values: {key: n} }]
export function groupedBarChart({ title, sub = '', series, rows }) {
  const max = Math.max(0, ...rows.flatMap(r => series.map(s => r.values[s.key] || 0)));
  const ticks = niceTicks(max);
  const top = ticks[ticks.length - 1];
  const totals = Object.fromEntries(series.map(s => [s.key, rows.reduce((a, r) => a + (r.values[s.key] || 0), 0)]));
  const tipOf = r =>
    `<strong>${esc(r.longLabel || r.label)}</strong>` +
    series
      .map(
        (s, i) =>
          `<div class="viz-tip-row"><i class="viz-swatch s${i + 1}"></i>${esc(s.label)}<b>${fmtNum(r.values[s.key])}</b></div>`
      )
      .join('');

  return `<figure class="viz">
    <figcaption class="viz-head">
      <div><h3>${title}</h3>${sub ? `<p>${sub}</p>` : ''}</div>
      <button type="button" class="btn btn-sm btn-outline-secondary" data-viz-toggle><i class="bi bi-table"></i> <span>ดูเป็นตาราง</span></button>
    </figcaption>
    <ul class="viz-legend">${series.map((s, i) => `<li><i class="viz-swatch s${i + 1}"></i>${esc(s.label)} <b>${fmtNum(totals[s.key])}</b></li>`).join('')}</ul>
    <div class="viz-chart">
      <div class="viz-plot" style="--cols:${rows.length}">
        <div class="viz-grid">${[...ticks]
          .reverse()
          .map(v => `<div><span>${fmtNum(v)}</span></div>`)
          .join('')}</div>
        <div class="viz-cols">${rows
          .map(
            r => `
          <div class="viz-col" tabindex="0" data-tip="${esc(tipOf(r))}" aria-label="${esc(r.longLabel || r.label)}: ${series.map(s => `${esc(s.label)} ${r.values[s.key] || 0}`).join(', ')}">
            <div class="viz-bars">${series
              .map((s, i) => {
                const v = r.values[s.key] || 0;
                return `<div class="viz-bar s${i + 1}${v ? '' : ' zero'}" style="height:${(v / top) * 100}%"></div>`;
              })
              .join('')}</div>
            <div class="viz-x">${esc(r.label)}</div>
          </div>`
          )
          .join('')}
        </div>
      </div>
      <div class="viz-tip" hidden></div>
    </div>
    <div class="viz-table" hidden>${table(
      ['', ...series.map(s => `<span class="num">${esc(s.label)}</span>`)],
      rows.map(r => [
        esc(r.longLabel || r.label),
        ...series.map(s => `<span class="num">${fmtNum(r.values[s.key])}</span>`)
      ])
    )}</div>
  </figure>`;
}

// tooltip + ปุ่มสลับกราฟ/ตาราง ของทุกกราฟในหน้า
export function bindCharts(root) {
  root.querySelectorAll('.viz').forEach(fig => {
    const tip = $('.viz-tip', fig);
    const chart = $('.viz-chart', fig);
    const show = col => {
      tip.innerHTML = col.dataset.tip;
      tip.hidden = false;
      const c = chart.getBoundingClientRect(),
        b = col.getBoundingClientRect();
      const x = Math.min(Math.max(b.left - c.left + b.width / 2 - tip.offsetWidth / 2, 0), c.width - tip.offsetWidth);
      tip.style.left = x + 'px';
      tip.style.top = Math.max(b.top - c.top - tip.offsetHeight + 24, 0) + 'px';
    };
    const hide = () => {
      tip.hidden = true;
    };
    fig.querySelectorAll('.viz-col').forEach(col => {
      col.addEventListener('mouseenter', () => show(col));
      col.addEventListener('focus', () => show(col));
      col.addEventListener('mouseleave', hide);
      col.addEventListener('blur', hide);
    });
    $('[data-viz-toggle]', fig).addEventListener('click', e => {
      const asTable = $('.viz-table', fig).hidden;
      $('.viz-table', fig).hidden = !asTable;
      $('.viz-chart', fig).hidden = asTable;
      $('.viz-legend', fig).hidden = asTable;
      $('span', e.currentTarget).textContent = asTable ? 'ดูเป็นกราฟ' : 'ดูเป็นตาราง';
      $('i', e.currentTarget).className = asTable ? 'bi bi-bar-chart' : 'bi bi-table';
    });
  });
}

// แท่งแนวนอนสีเดียว (เปรียบเทียบจำนวน) [{ label, value, note? }]
export function barList(items) {
  const max = Math.max(1, ...items.map(i => i.value));
  return `<ul class="bar-list">${items
    .map(
      i => `
    <li><div class="bar-list-label"><span>${esc(i.label)}</span><b>${fmtNum(i.value)}</b></div>
      <div class="bar-list-track"><div style="width:${(i.value / max) * 100}%"></div></div>
      ${i.note ? `<div class="cell-sub">${i.note}</div>` : ''}</li>`
    )
    .join('')}</ul>`;
}
