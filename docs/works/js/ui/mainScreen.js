/**
 * The works list: top bar, search, KPI status chips, filter/profile sheets, offline banner,
 * pull-to-refresh and the Export PDF action.
 * Ported from android/.../ui/main/MainScreen.kt.
 */

import { isAllProfile } from '../config.js';
import { formatSheetAsOf } from '../model.js';
import { countActiveDropdownFilters, hasAnyFilter } from '../state.js';
import { clear, el, iconButton } from './dom.js';
import { Icons } from './icons.js';
import { createFilterResultChip, createStatChipsRow } from './chips.js';
import { showFilterSheet } from './filterSheet.js';
import { profileDisplayName, showProfileSheet } from './profileSheet.js';
import { showExportPdfNameDialog } from './exportDialog.js';
import { showCustomReportSheet } from './customReportSheet.js';
import { openDialog } from './dialog.js';
import { jobNameFor, printReport } from './pdfExport.js';
import { showToast } from './toast.js';
import { workCard } from './workCard.js';
import { attachPullToRefresh } from './pullToRefresh.js';
import { createThemeToggle } from './theme.js';

export function createMainScreen({ viewModel, onWorkClick, onOpenBulk }) {
  let state = viewModel.getState();

  const subtitle = el('p', { className: 'app-bar-subtitle' });
  // When the list was last confirmed to match the sheet, so it is plain whether a fresh edit is in it.
  const sheetAsOf = el('p', { className: 'app-bar-subtitle sheet-as-of', hidden: true });
  const filterBadge = el('span', { className: 'filter-badge', hidden: true });

  const profileButton = iconButton(Icons.switchAccount(), {
    label: 'Switch engineer profile',
    onClick: () => showProfileSheet({
      state,
      onSelect: (profile) => viewModel.selectProfile(profile),
      onSetDefault: (profile) => {
        viewModel.setDefaultProfile(profile);
        showToast(`${profileDisplayName(profile)} set as default on app launch`);
      },
    }),
  });

  const refreshButton = iconButton(Icons.refresh(), {
    label: 'Refresh from the live sheet',
    className: 'refresh-btn',
    onClick: () => viewModel.refresh(),
  });

  const filterButton = iconButton(Icons.filterList(), {
    label: 'Filter works',
    onClick: () => showFilterSheet({ state, onApply: (filters) => viewModel.applyFilters(filters) }),
  });
  filterButton.append(filterBadge);

  // Wide screens only: a phone's bar is already full, and reaches the same screen from Export PDF.
  const bulkButton = onOpenBulk
    ? iconButton(Icons.uploadFile(), {
        label: 'PDFs for every engineer from an Excel file',
        className: 'wide-only',
        onClick: onOpenBulk,
      })
    : null;

  // Wide screens only, like the Excel button; phones reach it from Export PDF.
  const customReportButton = iconButton(Icons.tableChart(), {
    label: 'Custom summary report',
    className: 'wide-only',
    onClick: openCustomReport,
  });

  const appBar = el('header', { className: 'app-bar' }, [
    el('span', { className: 'brand-mark', html: Icons.apartment(), attrs: { 'aria-hidden': 'true' } }),
    el('div', { className: 'app-bar-titles' }, [
      el('h1', { className: 'app-bar-title', text: 'RDO KKD Works' }),
      subtitle,
      sheetAsOf,
    ]),
    el('div', { className: 'app-bar-actions' }, [
      createThemeToggle(),
      customReportButton,
      bulkButton,
      profileButton,
      refreshButton,
      filterButton,
    ]),
  ]);

  const searchInput = el('input', {
    className: 'search-input',
    attrs: {
      type: 'search',
      placeholder: 'Search work, LAC or remarks…',
      'aria-label': 'Search work, LAC or remarks',
      enterkeyhint: 'search',
    },
    on: { input: (event) => viewModel.onSearchQueryChange(event.target.value) },
  });

  const searchField = el('div', { className: 'search-field' }, [
    el('span', { className: 'search-icon', html: Icons.search() }),
    searchInput,
  ]);

  const chipsRow = createStatChipsRow({
    onChipClick: (code) => viewModel.onStatusChipSelected(code),
    onStatusOrderChange: (order) => viewModel.onStatusChipOrderChange(order),
    onClearAllFilters: () => viewModel.clearAllFilters(),
  });

  const filterResultChip = createFilterResultChip();
  const offlineBanner = el('div', { className: 'offline-banner', hidden: true });
  const list = el('div', { className: 'works-list' });
  const refreshIndicator = el('div', { className: 'refresh-indicator', hidden: true }, [el('span', { className: 'spinner' })]);
  const scrollArea = el('main', { className: 'scroll-area' }, [refreshIndicator, list]);

  const exportFab = el('button', {
    className: 'fab',
    attrs: { type: 'button' },
    on: { click: onExportClick },
  }, [el('span', { className: 'fab-icon', html: Icons.pictureAsPdf() }), el('span', { className: 'fab-label', text: 'Export PDF' })]);

  const root = el('div', { className: 'screen main-screen' }, [
    appBar,
    el('div', { className: 'main-controls' }, [searchField, chipsRow.root, filterResultChip.root, offlineBanner]),
    scrollArea,
    exportFab,
  ]);

  attachPullToRefresh(scrollArea, () => viewModel.refresh());
  attachFabScrollBehavior(scrollArea, exportFab);

  function onExportClick() {
    if (state.isExporting) return;
    if (state.filteredWorks.length === 0) {
      if (onOpenBulk && (state.isLoading || state.isRefreshing)) {
        showNoWorksYetDialog();
        return;
      }
      showToast('No works to export');
      return;
    }
    showExportPdfNameDialog({
      designation: state.activeProfile.id,
      onConfirm: (engineerName) => exportPdf(engineerName),
      onBulk: onOpenBulk,
      onCustom: openCustomReport,
    });
  }

  function openCustomReport() {
    if (state.filteredWorks.length === 0) {
      showToast('No works to summarise');
      return;
    }
    showCustomReportSheet({ works: state.filteredWorks, statusOrder: state.statusChipOrder });
  }

  /** The sheet is still loading: offer the Excel route rather than a dead end. */
  function showNoWorksYetDialog() {
    openDialog({
      title: 'Export PDF',
      body: el('p', {
        className: 'dialog-text',
        text:
          'The works are still loading from the sheet. You can wait, or make the reports now from an Excel ' +
          'copy of the sheet (File → Download → Microsoft Excel in Google Sheets).',
      }),
      actions: (close) => [
        el('button', { className: 'text-btn', text: 'Wait', attrs: { type: 'button' }, on: { click: close } }),
        el('button', {
          className: 'filled-btn',
          text: 'Use an Excel file',
          attrs: { type: 'button' },
          on: {
            click: () => {
              close();
              onOpenBulk();
            },
          },
        }),
      ],
    });
  }

  function exportPdf(engineerName) {
    viewModel.setExporting(true);
    const html = viewModel.buildReportBody(engineerName);
    printReport({
      html,
      jobName: jobNameFor(state.activeProfile.id, engineerName),
      onStarted: () => viewModel.setExporting(false),
      onError: (message) => {
        viewModel.setExporting(false);
        showToast(`Could not create PDF: ${message}`, { long: true });
      },
    });
  }

  function renderOfflineBanner() {
    if (!state.isOffline) {
      offlineBanner.hidden = true;
      return;
    }
    const syncedLabel = state.lastSyncedAtMillis
      ? `Last updated ${new Date(state.lastSyncedAtMillis).toLocaleString(undefined, {
          day: '2-digit',
          month: 'short',
          year: 'numeric',
          hour: 'numeric',
          minute: '2-digit',
        })}`
      : null;

    // Be explicit about which data is on screen. "Sample data" is five invented rows, not the
    // user's sheet — showing it as though it were saved data is worse than showing nothing.
    let headline;
    if (state.isSample) headline = 'Showing sample data, not your sheet.';
    else if (syncedLabel) headline = `Showing your last synced data — ${syncedLabel}.`;
    else headline = 'Showing saved data.';

    clear(offlineBanner);
    const lines = el('span', { className: 'offline-text' }, [el('span', { text: headline })]);
    if (state.errorMessage) lines.append(el('span', { className: 'offline-reason', text: state.errorMessage }));
    offlineBanner.append(
      el('span', { className: 'meta-icon', html: Icons.cloudOff() }),
      lines,
      el('button', {
        className: 'link-btn offline-retry',
        text: 'Retry',
        attrs: { type: 'button' },
        on: { click: () => viewModel.refresh() },
      }),
    );
    offlineBanner.hidden = false;
  }

  function renderList() {
    clear(list);

    if (state.isLoading) {
      list.append(
        el('div', { className: 'state-block' }, [
          el('span', { className: 'spinner large' }),
          // A first read of the sheet can take a minute and a half; reports need not wait for it.
          onOpenBulk
            ? el('button', {
                className: 'link-btn',
                text: 'Taking a while? Make the PDF reports from an Excel file',
                attrs: { type: 'button' },
                on: { click: onOpenBulk },
              })
            : null,
        ]),
      );
      return;
    }

    if (state.filteredWorks.length === 0) {
      const anyFilter = hasAnyFilter(state);
      const block = el('div', { className: 'state-block' }, [
        el('p', {
          className: 'empty-title',
          text: anyFilter ? 'No works match your filters' : 'No works found for this engineer',
        }),
      ]);
      if (anyFilter) {
        block.append(
          el('button', {
            className: 'link-btn',
            text: 'Tap to clear all filters',
            attrs: { type: 'button' },
            on: { click: () => viewModel.clearAllFilters() },
          }),
        );
      }
      list.append(block);
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const work of state.filteredWorks) fragment.append(workCard(work, onWorkClick));
    list.append(fragment);
  }

  function render(next) {
    state = next;

    subtitle.textContent = isAllProfile(state.activeProfile)
      ? `All engineers • ${state.filteredWorks.length} shown`
      : `Engineer ${state.activeProfile.id} • ${state.filteredWorks.length} shown`;

    sheetAsOf.hidden = !state.sheetAsOfMillis;
    if (state.sheetAsOfMillis) {
      const asOf = `Sheet as of ${formatSheetAsOf(state.sheetAsOfMillis)}`;
      sheetAsOf.textContent = state.isRefreshing ? `${asOf} • syncing…` : asOf;
    }

    if (searchInput.value !== state.searchQuery) searchInput.value = state.searchQuery;

    const activeCount = countActiveDropdownFilters(state.filters);
    filterBadge.textContent = String(activeCount);
    filterBadge.hidden = activeCount === 0;

    chipsRow.render({ ...state, hasAnyFilter: hasAnyFilter(state) });

    if (hasAnyFilter(state)) {
      filterResultChip.render(state.filteredWorks.length, state.allWorks.length);
      filterResultChip.root.hidden = false;
    } else {
      filterResultChip.root.hidden = true;
    }

    renderOfflineBanner();
    refreshIndicator.hidden = !state.isRefreshing;
    refreshButton.classList.toggle('spinning', state.isRefreshing);

    exportFab.classList.toggle('busy', state.isExporting);
    exportFab.querySelector('.fab-label').textContent = state.isExporting ? 'Preparing…' : 'Export PDF';
    exportFab.querySelector('.fab-icon').innerHTML = state.isExporting ? '<span class="spinner"></span>' : Icons.pictureAsPdf();

    renderList();
  }

  return { root, render };
}

/**
 * Slides the Export button away while the list is scrolled down, and brings it back on the way up.
 *
 * A phone has no width to give the button a lane of its own, so it floats over the works;
 * stepping aside while you read is how it stops covering the card you are on. It stays in the tab
 * order while hidden and reappears on focus, so it is never lost to a keyboard. Unlike the
 * dashboard, the works list scrolls inside `.scroll-area` rather than the window.
 */
function attachFabScrollBehavior(scrollArea, fab) {
  const HIDE_BELOW_PX = 120; // stay put while the top of the list is still in view
  const DEADZONE_PX = 8; // ignore trackpad jitter and rubber-band bounce

  let lastY = scrollArea.scrollTop;
  let queued = false;

  function apply() {
    queued = false;
    const y = Math.max(scrollArea.scrollTop, 0);
    const delta = y - lastY;
    if (Math.abs(delta) < DEADZONE_PX) return;
    lastY = y;
    // Never pull it out from under a keyboard user who is on it.
    const hide = delta > 0 && y > HIDE_BELOW_PX && document.activeElement !== fab;
    fab.classList.toggle('fab-hidden', hide);
  }

  scrollArea.addEventListener(
    'scroll',
    () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(apply);
    },
    { passive: true },
  );

  fab.addEventListener('focus', () => fab.classList.remove('fab-hidden'));
}
