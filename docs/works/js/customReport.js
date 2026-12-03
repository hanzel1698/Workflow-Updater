/**
 * Custom summary report: a pivot table over the works on screen — pick what goes down the rows,
 * across the columns, and what each cell holds (a count, or a sum of a numeric field).
 */

import { DESIGN_OFFICE, STATUS_SHORT_LABELS } from './config.js';
import { escapeHtml, todayFormatted } from './report.js';

/** Fields a row or column can be grouped by: key, menu label, value of a work. */
export const PIVOT_FIELDS = [
  { key: 'ase', label: 'Engineer (ASE)', value: (w) => w.ase },
  { key: 'status', label: 'Design status', value: (w) => w.statusCode },
  { key: 'district', label: 'District', value: (w) => w.district },
  { key: 'lac', label: 'LAC', value: (w) => w.lac },
  { key: 'se', label: 'SE', value: (w) => w.se },
  { key: 'asStatus', label: 'AS Status', value: (w) => w.asStatus },
  { key: 'arStatus', label: 'AR Status', value: (w) => w.arStatus },
  { key: 'srStatus', label: 'SR Status', value: (w) => w.srStatus },
  { key: 'clientDept', label: 'Client Department', value: (w) => w.clientDept },
  { key: 'floors', label: 'No. of Floors', value: (w) => w.floors },
];

/** What a cell holds. */
export const PIVOT_MEASURES = [
  { key: 'count', label: 'Count of works', value: () => 1 },
  { key: 'area', label: 'Sum of area (m²)', value: (w) => toNumber(w.area) },
  { key: 'floors', label: 'Sum of floors', value: (w) => toNumber(w.floors) },
];

/** The layout of the office's hand-made summary: engineers down, design statuses across, counts. */
export const DEFAULT_PIVOT_CONFIG = {
  title: `Building design works of ${DESIGN_OFFICE}`,
  rows: 'ase',
  cols: 'status',
  measure: 'count',
  totals: false,
  labels: {},
  /** Field key -> values in the order the user dragged them into. */
  order: {},
  /** Field key -> values left out of the table. */
  hidden: {},
};

const BLANK = '(blank)';
const fieldByKey = (key) => PIVOT_FIELDS.find((f) => f.key === key) || null;
const measureByKey = (key) => PIVOT_MEASURES.find((m) => m.key === key) || PIVOT_MEASURES[0];

function toNumber(text) {
  const n = Number.parseFloat(String(text).replace(/,/g, ''));
  return Number.isFinite(n) ? n : 0;
}

/** Default header text for one value of a field; status codes read as their short label. */
function valueLabel(fieldKey, value) {
  if (value === '') return BLANK;
  return fieldKey === 'status' ? STATUS_SHORT_LABELS[value] || value : value;
}

/**
 * Display order: the user's dragged order for this field when there is one, then (for values not in
 * it) status values in the user's chip order and everything else A–Z, blanks last.
 */
function orderedValues(values, fieldKey, statusOrder, saved) {
  const list = [...values];
  if (fieldKey === 'status' && statusOrder) {
    const rank = (v) => (statusOrder.indexOf(v) === -1 ? 99 : statusOrder.indexOf(v));
    list.sort((a, b) => rank(a) - rank(b));
  } else {
    list.sort((a, b) => (a === '' ? 1 : b === '' ? -1 : a.localeCompare(b, undefined, { numeric: true })));
  }
  if (!Array.isArray(saved)) return list;
  const fallback = [...list];
  const rank = (v) => (saved.includes(v) ? saved.indexOf(v) : saved.length + fallback.indexOf(v));
  return list.sort((a, b) => rank(a) - rank(b));
}

/**
 * Groups `works` into a table. `cols` may be '' for a single value column.
 * Header labels come from `config.labels` (keyed `field:value`) when the user renamed them.
 */
export function buildPivot(works, config, { statusOrder } = {}) {
  const rowField = fieldByKey(config.rows) || PIVOT_FIELDS[0];
  const colField = fieldByKey(config.cols);
  const measure = measureByKey(config.measure);
  const labels = config.labels || {};
  const order = config.order || {};
  const hidden = config.hidden || {};
  const isHidden = (field, value) => Boolean(field) && (hidden[field.key] || []).includes(value);
  const label = (key, fallback) => (labels[key] ?? '').trim() || fallback;

  const cells = new Map(); // `${row}\u0000${col}` -> number
  const rowSet = new Set();
  const colSet = new Set();
  for (const work of works) {
    const r = rowField.value(work).trim();
    const c = colField ? colField.value(work).trim() : '';
    rowSet.add(r);
    colSet.add(c);
    const key = `${r}\u0000${c}`;
    cells.set(key, (cells.get(key) || 0) + measure.value(work));
  }

  const allRows = orderedValues(rowSet, rowField.key, statusOrder, order[rowField.key]);
  const allCols = colField ? orderedValues(colSet, colField.key, statusOrder, order[colField.key]) : [''];
  const rowValues = allRows.filter((r) => !isHidden(rowField, r));
  const colValues = allCols.filter((c) => !isHidden(colField, c));
  const at = (r, c) => cells.get(`${r}\u0000${c}`) || 0;
  const columnTotals = colValues.map((c) => sum(rowValues.map((r) => at(r, c))));
  const hiddenItem = (field, value) => {
    const key = `${field.key}:${value}`;
    return { key, field: field.key, value, label: label(key, valueLabel(field.key, value)) };
  };

  return {
    corner: { key: `corner:${rowField.key}`, label: label(`corner:${rowField.key}`, rowField.label) },
    columns: colValues.map((c) => {
      const key = colField ? `${colField.key}:${c}` : `measure:${measure.key}`;
      return { key, value: c, label: label(key, colField ? valueLabel(colField.key, c) : measure.label) };
    }),
    rows: rowValues.map((r) => {
      const key = `${rowField.key}:${r}`;
      const values = colValues.map((c) => at(r, c));
      return { key, value: r, label: label(key, valueLabel(rowField.key, r)), values, total: sum(values) };
    }),
    columnTotals,
    // Totals cover only what is shown, so a hidden row or column drops out of them too.
    grandTotal: sum(columnTotals),
    hidden: [
      ...allRows.filter((r) => isHidden(rowField, r)).map((r) => hiddenItem(rowField, r)),
      ...allCols.filter((c) => isHidden(colField, c)).map((c) => hiddenItem(colField, c)),
    ],
  };
}

const sum = (values) => values.reduce((a, b) => a + b, 0);

/** Zero prints as "-", as on the office's hand-made summary; sums keep at most two decimals. */
export function formatCell(n) {
  return n === 0 ? '-' : String(Math.round(n * 100) / 100);
}

export function pivotTitle(config, date = todayFormatted()) {
  return `${(config.title || '').trim() || DEFAULT_PIVOT_CONFIG.title} as on ${date}`;
}

/** Print markup: a bordered table under a centred title, in `.report-root` like the other reports. */
export function buildPivotHtml(pivot, config, date) {
  const totals = Boolean(config.totals);
  const th = (text) => `<th>${escapeHtml(text)}</th>`;
  const td = (text, cls = 'center') => `<td class="${cls}">${escapeHtml(text)}</td>`;

  const head = [th(pivot.corner.label), ...pivot.columns.map((c) => th(c.label)), totals ? th('Total') : ''].join('');
  const body = pivot.rows
    .map((row) => `<tr>${td(row.label)}${row.values.map((v) => td(formatCell(v))).join('')}${totals ? td(formatCell(row.total)) : ''}</tr>`)
    .join('');
  const foot = totals
    ? `<tr class="pivot-total">${td('Total')}${pivot.columnTotals.map((v) => td(formatCell(v))).join('')}${td(formatCell(pivot.grandTotal))}</tr>`
    : '';

  return `<style>
.report-root.pivot-report th { text-align: center; text-transform: none; font-size: 11pt; padding: 8px; }
.report-root.pivot-report td { font-size: 11pt; padding: 8px; vertical-align: middle; }
.report-root.pivot-report .pivot-total td { font-weight: 700; }
.report-root.pivot-report caption { font-weight: 700; font-size: 12pt; padding-bottom: 6px; }
</style>
<div class="report-root pivot-report"><table>
<caption>${escapeHtml(pivotTitle(config, date))}</caption>
<thead><tr>${head}</tr></thead><tbody>${body}${foot}</tbody></table></div>`;
}
