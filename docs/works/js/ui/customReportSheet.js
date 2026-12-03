/**
 * Custom summary report: choose rows, columns and cell values, rename any header by tapping it,
 * then print / save as PDF. Works on the list as filtered on the main screen.
 */

import { DEFAULT_PIVOT_CONFIG, PIVOT_FIELDS, PIVOT_MEASURES, buildPivot, buildPivotHtml, formatCell, pivotTitle } from '../customReport.js';
import { CustomReportPrefs } from '../prefs.js';
import { clear, el } from './dom.js';
import { openBottomSheet } from './sheet.js';
import { printReport } from './pdfExport.js';
import { showToast } from './toast.js';

export function showCustomReportSheet({ works, statusOrder }) {
  const config = { ...DEFAULT_PIVOT_CONFIG, ...CustomReportPrefs.config };
  config.labels = { ...config.labels };
  const save = () => {
    CustomReportPrefs.config = config;
  };

  const select = (id, labelText, options, key) => {
    const node = el(
      'select',
      { className: 'text-input', attrs: { id }, on: { change: () => { config[key] = node.value; save(); render(); } } },
      options.map(([value, text]) => el('option', { text, attrs: { value } })),
    );
    node.value = config[key];
    return el('div', { className: 'pivot-field' }, [
      el('label', { className: 'text-field-label', text: labelText, attrs: { for: id } }),
      node,
    ]);
  };
  const fieldOptions = PIVOT_FIELDS.map((f) => [f.key, f.label]);

  const titleInput = el('input', {
    className: 'text-input',
    attrs: { id: 'pivot-title', type: 'text', value: config.title },
    on: { input: () => { config.title = titleInput.value; save(); render(); } },
  });

  const totalsBox = el('input', {
    attrs: { type: 'checkbox', id: 'pivot-totals' },
    checked: Boolean(config.totals),
    on: { change: () => { config.totals = totalsBox.checked; save(); render(); } },
  });

  const caption = el('p', { className: 'pivot-caption' });
  const tableWrap = el('div', { className: 'pivot-preview' });

  const body = el('div', { className: 'pivot-body' }, [
    el('label', { className: 'text-field-label', text: 'Title (the date is added when printed)', attrs: { for: 'pivot-title' } }),
    titleInput,
    el('div', { className: 'pivot-fields' }, [
      select('pivot-rows', 'Rows', fieldOptions, 'rows'),
      select('pivot-cols', 'Columns', [['', '(none)'], ...fieldOptions], 'cols'),
      select('pivot-measure', 'Cells', PIVOT_MEASURES.map((m) => [m.key, m.label]), 'measure'),
    ]),
    el('label', { className: 'pivot-check' }, [totalsBox, ' Show totals']),
    el('p', {
      className: 'dialog-text',
      text: `${works.length} works, as filtered on the main screen. Tap any header to rename it.`,
    }),
    caption,
    tableWrap,
  ]);

  /** A header cell the user can retype; the new text is remembered for that value. */
  const editable = (tag, { key, label }, className = '') =>
    el(tag, {
      className,
      text: label,
      attrs: { contenteditable: 'true', spellcheck: 'false', title: 'Tap to rename' },
      on: {
        blur: (event) => {
          const text = event.target.textContent.trim();
          if (text === label) return;
          if (text === '') delete config.labels[key];
          else config.labels[key] = text;
          save();
          // Re-render only to restore a cleared header; otherwise focus may be moving to the next one.
          if (text === '') render();
        },
        keydown: (event) => {
          if (event.key === 'Enter') {
            event.preventDefault();
            event.target.blur();
          }
        },
      },
    });

  function render() {
    const pivot = buildPivot(works, config, { statusOrder });
    caption.textContent = pivotTitle(config);
    const cell = (n) => el('td', { text: formatCell(n) });
    const totalHead = config.totals ? el('th', { text: 'Total' }) : null;

    const table = el('table', { className: 'pivot-table' }, [
      el('thead', {}, el('tr', {}, [editable('th', pivot.corner), ...pivot.columns.map((c) => editable('th', c)), totalHead])),
      el('tbody', {}, [
        ...pivot.rows.map((row) =>
          el('tr', {}, [editable('th', row, 'row-head'), ...row.values.map(cell), config.totals ? cell(row.total) : null]),
        ),
        config.totals
          ? el('tr', { className: 'pivot-total' }, [
              el('th', { className: 'row-head', text: 'Total' }),
              ...pivot.columnTotals.map(cell),
              cell(pivot.grandTotal),
            ])
          : null,
      ]),
    ]);
    clear(tableWrap);
    tableWrap.append(pivot.rows.length ? table : el('p', { className: 'dialog-text', text: 'No works to summarise.' }));
  }

  const footer = el('div', { className: 'sheet-footer' }, [
    el('button', {
      className: 'text-btn',
      text: 'Reset headers',
      attrs: { type: 'button' },
      on: { click: () => { config.labels = {}; save(); render(); } },
    }),
    el('button', {
      className: 'filled-btn',
      text: 'Print / Save PDF',
      attrs: { type: 'button' },
      on: {
        click: () => {
          const pivot = buildPivot(works, config, { statusOrder });
          if (pivot.rows.length === 0) {
            showToast('No works to summarise');
            return;
          }
          sheet.close();
          printReport({
            html: buildPivotHtml(pivot, config),
            jobName: pivotTitle(config).replace(/[\\/:*?"<>|]/g, '-'),
            onStarted: () => {},
            onError: (message) => showToast(`Could not create PDF: ${message}`, { long: true }),
          });
        },
      },
    }),
  ]);

  render();
  const sheet = openBottomSheet({ title: 'Custom summary report', body, footer });
  return sheet;
}
