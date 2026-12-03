/**
 * Custom summary report: choose rows, columns and cell values, rename any header by tapping it,
 * then print / save as PDF. Works on the list as filtered on the main screen.
 */

import { DEFAULT_PIVOT_CONFIG, PIVOT_FIELDS, PIVOT_MEASURES, buildPivot, buildPivotHtml, formatCell, pivotTitle } from '../customReport.js';
import { CustomReportPrefs } from '../prefs.js';
import { move } from '../chipOrder.js';
import { clear, el } from './dom.js';
import { Icons } from './icons.js';
import { openBottomSheet } from './sheet.js';
import { printReport } from './pdfExport.js';
import { showToast } from './toast.js';

export function showCustomReportSheet({ works, statusOrder }) {
  const config = { ...DEFAULT_PIVOT_CONFIG, ...CustomReportPrefs.config };
  config.labels = { ...config.labels };
  config.order = { ...config.order };
  config.hidden = { ...config.hidden };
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
      text: `${works.length} works, as filtered on the main screen. Tap a header to rename it, drag its grip to move it, or × to hide it.`,
    }),
    caption,
    tableWrap,
  ]);

  /** Header text the user can retype; the new text is remembered for that value. */
  const editableText = ({ key, label }) =>
    el('span', {
      className: 'pivot-label',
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

  /** Saves `values` (the shown order of one axis) with the item at `from` moved to `to`. */
  function reorder(axis, values, from, to) {
    if (to < 0 || to >= values.length || from === to) return;
    config.order[config[axis]] = move(values, from, to);
    save();
    render();
  }

  /**
   * A grip that moves its row or column: drag it onto another header, or use the arrow keys.
   * Pointer events with `touch-action: none` on the grip, so it drags on touch without a long press.
   */
  function grip(axis, values, index) {
    const keys = axis === 'cols' ? ['ArrowLeft', 'ArrowRight'] : ['ArrowUp', 'ArrowDown'];
    const selector = axis === 'cols' ? '[data-col]' : '[data-row]';
    const indexOf = (node) => Number(axis === 'cols' ? node.dataset.col : node.dataset.row);
    let target = null;
    const mark = (node) => {
      tableWrap.querySelectorAll('.drop-target').forEach((n) => n.classList.remove('drop-target'));
      target = node;
      if (node) node.classList.add('drop-target');
    };
    const handle = el('button', {
      className: 'pivot-grip',
      html: Icons.dragHandle(),
      attrs: {
        type: 'button',
        'aria-label': `Move ${axis === 'cols' ? 'column' : 'row'}: drag, or use the arrow keys`,
        title: 'Drag to move',
        'data-grip': `${axis}:${index}`,
      },
      on: {
        pointerdown: (event) => {
          handle.setPointerCapture(event.pointerId);
          handle.closest('th').classList.add('dragging');
        },
        pointermove: (event) => {
          if (!handle.hasPointerCapture(event.pointerId)) return;
          const over = document.elementFromPoint(event.clientX, event.clientY)?.closest(selector);
          mark(over && tableWrap.contains(over) ? over : null);
        },
        pointerup: () => {
          const to = target ? indexOf(target) : index;
          mark(null);
          handle.closest('th').classList.remove('dragging');
          reorder(axis, values, index, to);
        },
        pointercancel: () => {
          mark(null);
          handle.closest('th').classList.remove('dragging');
        },
        keydown: (event) => {
          const step = event.key === keys[0] ? -1 : event.key === keys[1] ? 1 : 0;
          if (!step) return;
          event.preventDefault();
          reorder(axis, values, index, index + step);
          tableWrap.querySelector(`[data-grip="${axis}:${index + step}"]`)?.focus();
        },
      },
    });
    return handle;
  }

  /** Hides (or with `show`, restores) one value of a field. */
  function setHidden(field, value, show = false) {
    const rest = (config.hidden[field] || []).filter((v) => v !== value);
    config.hidden[field] = show ? rest : [...rest, value];
    save();
    render();
  }

  const hideButton = (field, item, what) =>
    el('button', {
      className: 'pivot-hide',
      html: Icons.close(),
      attrs: { type: 'button', 'aria-label': `Hide ${what} ${item.label}`, title: `Hide this ${what}` },
      on: { click: () => setHidden(field, item.value) },
    });

  function render() {
    const pivot = buildPivot(works, config, { statusOrder });
    caption.textContent = pivotTitle(config);
    const cell = (n) => el('td', { text: formatCell(n) });
    const totalHead = config.totals ? el('th', { text: 'Total' }) : null;
    const colValues = pivot.columns.map((c) => c.value);
    const rowValues = pivot.rows.map((r) => r.value);
    const canMoveCols = Boolean(config.cols) && colValues.length > 1;
    const canMoveRows = rowValues.length > 1;

    const table = el('table', { className: 'pivot-table' }, [
      el('thead', {}, el('tr', {}, [
        el('th', {}, editableText(pivot.corner)),
        ...pivot.columns.map((c, i) =>
          el('th', { dataset: { col: i } }, [
            canMoveCols ? grip('cols', colValues, i) : null,
            editableText(c),
            canMoveCols ? hideButton(config.cols, c, 'column') : null,
          ]),
        ),
        totalHead,
      ])),
      el('tbody', {}, [
        ...pivot.rows.map((row, i) =>
          el('tr', {}, [
            el('th', { className: 'row-head', dataset: { row: i } }, [
              canMoveRows ? grip('rows', rowValues, i) : null,
              editableText(row),
              canMoveRows ? hideButton(config.rows, row, 'row') : null,
            ]),
            ...row.values.map(cell),
            config.totals ? cell(row.total) : null,
          ]),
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
    if (pivot.hidden.length) {
      tableWrap.append(
        el('div', { className: 'pivot-hidden' }, [
          el('span', { className: 'text-field-label', text: 'Hidden (tap to show again):' }),
          ...pivot.hidden.map((h) =>
            el('button', {
              className: 'pivot-hidden-chip',
              text: `+ ${h.label}`,
              attrs: { type: 'button', 'aria-label': `Show ${h.label} again` },
              on: { click: () => setHidden(h.field, h.value, true) },
            }),
          ),
        ]),
      );
    }
  }

  const footer = el('div', { className: 'sheet-footer' }, [
    el('button', {
      className: 'text-btn',
      text: 'Reset layout',
      attrs: { type: 'button' },
      on: { click: () => { config.labels = {}; config.order = {}; config.hidden = {}; save(); render(); } },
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
