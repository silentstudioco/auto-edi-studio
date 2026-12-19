/**
 * 100% Client-Side Browser Controller for auto-edi-studio.
 * Parses ANSI X12 and UN/EDIFACT files locally in a Web Worker.
 * Renders all parsed fields via textContent (no innerHTML XSS vectors, no inline styles).
 */

import {
  SAMPLE_EDI,
  LINE_ITEMS_COLUMNS,
  PARTNER_PRESETS,
  validatePartnerPresetJson,
  DEFAULT_LICENSE_CONFIG,
  verifyProLicenseKey
} from '../../packages/edi-core/index.mjs';

const STORAGE_PRO_KEY = DEFAULT_LICENSE_CONFIG.storageKey;
const STORAGE_CUSTOM_PRESET_KEY = 'auto_edi_studio_custom_preset_v1';

const I18N = {
  en: {
    dropPrompt: 'Drop ANSI X12 / UN/EDIFACT files (.edi, .x12, .edifact, .txt) or PRO batch (.zip)',
    selectBtn: 'Select EDI file(s)',
    trySample: 'Try a sample instantly:',
    downloadXlsx: 'Download Excel (.xlsx)',
    downloadCsv: 'Download CSV (Line Items)',
    downloadJson: 'Download JSON',
    proBtn: 'Batch PRO License',
    proActiveSolo: 'PRO UNLOCKED',
    proActiveTeam: 'TEAM PRO (5 SEATS)',
    processing: 'Parsing locally in Web Worker (zero network upload)...',
    ok: 'Parse complete. Review mapped fields and raw/unmapped segments below.',
    err: 'Parsing failed.'
  }
};

function safeGetStorage(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}
function safeSetStorage(key, val) {
  try { localStorage.setItem(key, val); } catch { /* ignore */ }
}
function safeRemoveStorage(key) {
  try { localStorage.removeItem(key); } catch { /* ignore */ }
}
function clearNode(elNode) { while (elNode && elNode.firstChild) elNode.removeChild(elNode.firstChild); }
function el(tag, text = '', className = '') {
  const node = document.createElement(tag);
  if (text !== null && text !== undefined && text !== '') node.textContent = String(text);
  if (className) node.className = className;
  return node;
}

function triggerBlobDownload(bytesOrText, mimeType, fileName) {
  const blob = new Blob([bytesOrText], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

export function initApp() {
  const lang = I18N.en;
  let isPro = false;
  let licenseEdition = 'PRO_LIFETIME';
  let verifiedLicenseKey = '';
  let selectedPresetId = 'standard';
  let customPreset = null;
  let lastInputs = null;
  let lastResult = null;
  let workerReqSeq = 1;

  const storedCustomJson = safeGetStorage(STORAGE_CUSTOM_PRESET_KEY);
  if (storedCustomJson) {
    try {
      customPreset = validatePartnerPresetJson(storedCustomJson);
    } catch {
      safeRemoveStorage(STORAGE_CUSTOM_PRESET_KEY);
    }
  }

  const worker = new Worker(new URL('../worker/edi-worker.mjs', import.meta.url), { type: 'module' });
  const pending = new Map();
  worker.addEventListener('message', (event) => {
    const { requestId, ok, result, error } = event.data || {};
    const resolver = pending.get(requestId);
    if (!resolver) return;
    pending.delete(requestId);
    if (ok) resolver.resolve(result);
    else {
      const e = new Error(error?.message || 'Worker error');
      e.code = error?.code || 'WORKER_ERROR';
      resolver.reject(e);
    }
  });

  function runWorkerBatch(payload) {
    const requestId = workerReqSeq++;
    return new Promise((resolve, reject) => {
      pending.set(requestId, { resolve, reject });
      worker.postMessage({ requestId, action: 'CONVERT_BATCH', payload });
    });
  }

  const proPill = document.getElementById('pro-pill');
  const proToggleBtn = document.getElementById('btn-pro-toggle');
  const proDrawer = document.getElementById('pro-drawer');
  const proForm = document.getElementById('pro-form');
  const proKeyInput = document.getElementById('pro-key-input');
  const proStatusText = document.getElementById('pro-status-text');
  const dropzone = document.getElementById('dropzone');
  const dropPromptEl = document.getElementById('drop-prompt');
  const fileInput = document.getElementById('file-input');
  const btnSelectFiles = document.getElementById('btn-select-files');
  const trySampleLabel = document.getElementById('try-sample-label');
  const presetSelect = document.getElementById('preset-select');
  const btnCustomizePreset = document.getElementById('btn-customize-preset');
  const btnImportPreset = document.getElementById('btn-import-preset');
  const presetFileInput = document.getElementById('preset-file-input');
  const btnExportPreset = document.getElementById('btn-export-preset');
  const presetEditor = document.getElementById('preset-editor');
  const customPresetNameInput = document.getElementById('custom-preset-name');
  const presetColumnsList = document.getElementById('preset-columns-list');
  const btnSavePreset = document.getElementById('btn-save-preset');
  const btnResetPreset = document.getElementById('btn-reset-preset');
  const btnDownloadXlsx = document.getElementById('btn-download-xlsx');
  const btnDownloadCsv = document.getElementById('btn-download-csv');
  const btnDownloadJson = document.getElementById('btn-download-json');
  const statusBanner = document.getElementById('status-banner');
  const resultsSection = document.getElementById('results-section');
  const summaryCards = document.getElementById('summary-cards');
  const upsellBanner = document.getElementById('upsell-banner');
  const btnUpsellUnlock = document.getElementById('btn-upsell-unlock');
  const headersTbody = document.getElementById('headers-tbody');
  const linesTbody = document.getElementById('lines-tbody');
  const unmappedTbody = document.getElementById('unmapped-tbody');
  const issuesBlock = document.getElementById('issues-block');
  const issuesList = document.getElementById('issues-list');

  function getEffectivePresetPayload() {
    if (selectedPresetId === 'custom') {
      return customPreset || {
        name: (customPresetNameInput?.value || 'Custom Partner Preset').trim(),
        lineColumns: LINE_ITEMS_COLUMNS.map((c) => ({ key: c.key, header: c.header }))
      };
    }
    return selectedPresetId || 'standard';
  }

  function updateUpsellVisibility() {
    if (!upsellBanner) return;
    upsellBanner.classList.toggle('visible', Boolean(lastResult) && !isPro);
  }

  function applyProUi() {
    if (proPill) {
      proPill.classList.toggle('visible', isPro);
      proPill.textContent = licenseEdition === 'TEAM_5_SEATS' ? lang.proActiveTeam : lang.proActiveSolo;
    }
    if (proToggleBtn) {
      proToggleBtn.textContent = isPro
        ? (licenseEdition === 'TEAM_5_SEATS' ? lang.proActiveTeam : lang.proActiveSolo)
        : lang.proBtn;
    }
    updateUpsellVisibility();
  }

  function openProDrawerWithFocus() {
    if (!proDrawer) return;
    proDrawer.classList.add('visible');
    proDrawer.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
    if (proKeyInput) proKeyInput.focus();
  }

  function setStatus(message, kind = 'ok') {
    if (!statusBanner) return;
    if (!message) {
      statusBanner.className = 'status-banner';
      statusBanner.textContent = '';
      return;
    }
    statusBanner.className = `status-banner visible ${kind}`;
    statusBanner.textContent = message;
  }

  function renderPresetEditorFields() {
    if (!presetColumnsList) return;
    clearNode(presetColumnsList);
    const activeMap = new Map();
    const seedCols = customPreset?.lineColumns || PARTNER_PRESETS[selectedPresetId]?.lineColumns || LINE_ITEMS_COLUMNS;
    for (const c of seedCols) activeMap.set(c.key, c.header);

    if (customPresetNameInput && customPreset?.name) {
      customPresetNameInput.value = customPreset.name;
    }

    for (const baseCol of LINE_ITEMS_COLUMNS) {
      const row = el('div', '', 'preset-col-row');
      const checkLabel = el('label', '', 'preset-col-check');
      const checkbox = document.createElement('input');
      checkbox.type = 'checkbox';
      checkbox.dataset.colKey = baseCol.key;
      const isLocked = baseCol.key === 'sourceSegment';
      checkbox.checked = isLocked || activeMap.has(baseCol.key);
      checkbox.disabled = isLocked;
      checkLabel.appendChild(checkbox);
      checkLabel.appendChild(el('span', `${baseCol.key}${isLocked ? ' (locked)' : ''}`));

      const headerInput = document.createElement('input');
      headerInput.type = 'text';
      headerInput.maxLength = 64;
      headerInput.className = 'preset-col-input';
      headerInput.dataset.colHeaderFor = baseCol.key;
      headerInput.value = activeMap.get(baseCol.key) || baseCol.header;

      row.appendChild(checkLabel);
      row.appendChild(headerInput);
      presetColumnsList.appendChild(row);
    }
  }

  function buildCustomPresetFromEditor() {
    const chosen = [];
    if (presetColumnsList) {
      const checkboxes = presetColumnsList.querySelectorAll('input[type="checkbox"][data-col-key]');
      checkboxes.forEach((cb) => {
        const key = cb.dataset.colKey;
        if (!cb.checked && key !== 'sourceSegment') return;
        const headerInput = presetColumnsList.querySelector(`input[data-col-header-for="${key}"]`);
        chosen.push({
          key,
          header: headerInput ? headerInput.value : key
        });
      });
    }
    return validatePartnerPresetJson({
      name: customPresetNameInput ? customPresetNameInput.value : 'Custom Partner Preset',
      lineColumns: chosen
    });
  }

  function renderSummary(result) {
    clearNode(summaryCards);
    const cards = [
      { label: 'Files', value: String(result.fileCount || 0) },
      { label: 'Documents', value: String(result.documentCount || 0) },
      { label: 'Segments (Total)', value: String(result.totalSegments || 0) },
      { label: 'Unmapped Segments', value: String(result.totalUnmapped || 0) },
      { label: 'Validation Issues', value: String(result.totalValidationIssues || 0) }
    ];
    for (const c of cards) {
      const card = el('div', '', 'summary-card');
      card.appendChild(el('div', c.label, 'summary-label'));
      card.appendChild(el('div', c.value, 'summary-value'));
      summaryCards.appendChild(card);
    }
  }

  function renderTable(tbody, rows, columns) {
    clearNode(tbody);
    for (const row of rows) {
      const tr = document.createElement('tr');
      for (const col of columns) {
        const td = document.createElement('td');
        const v = row[col];
        td.textContent = v === null || v === undefined ? '' : String(v);
        tr.appendChild(td);
      }
      tbody.appendChild(tr);
    }
  }

  function renderIssues(result) {
    if (!issuesBlock || !issuesList) return;
    clearNode(issuesList);
    const issues = [];
    for (const pr of result.parseResults || []) {
      for (const doc of pr.documents || []) {
        for (const issue of doc.validationIssues || []) {
          issues.push(`[${pr.sourceFile}] ${doc.messageType} ${doc.header?.documentId || ''} - ${issue.code}: ${issue.message}`);
        }
      }
    }
    if (issues.length === 0) {
      issuesBlock.classList.remove('visible');
      return;
    }
    issuesBlock.classList.add('visible');
    for (const msg of issues.slice(0, 100)) {
      issuesList.appendChild(el('li', msg));
    }
  }

  function renderResult(result) {
    lastResult = result;
    renderSummary(result);
    renderTable(headersTbody, result.preview?.headers || [], [
      'sourceFile', 'dialect', 'messageType', 'documentId', 'documentDate', 'currency', 'lineCountActual', 'monetaryTotalComputed', 'unmappedSegmentCount'
    ]);
    renderTable(linesTbody, result.preview?.lines || [], [
      'sourceFile', 'documentId', 'lineNo', 'productId', 'description', 'quantity', 'unitPrice', 'lineAmount', 'sourceSegment'
    ]);
    renderTable(unmappedTbody, result.preview?.unmapped || [], [
      'sourceFile', 'documentId', 'sourceSegment', 'tag', 'reason', 'raw'
    ]);
    renderIssues(result);
    resultsSection.classList.add('visible');
    updateUpsellVisibility();
    btnDownloadXlsx.disabled = false;
    btnDownloadCsv.disabled = false;
    if (btnDownloadJson) btnDownloadJson.disabled = false;

    const presetSuffix = result.appliedPreset && result.appliedPreset !== 'standard'
      ? ` Preset: ${result.appliedPresetName}.`
      : '';
    if ((result.totalValidationIssues || 0) > 0 || (result.totalUnmapped || 0) > 0) {
      setStatus(`Parse complete.${presetSuffix} ${result.totalUnmapped || 0} unmapped segment(s) preserved, ${result.totalValidationIssues || 0} validation issue(s).`, 'warn');
    } else {
      setStatus(`${lang.ok}${presetSuffix}`, 'ok');
    }
  }

  async function convertInputs(inputs) {
    if (!inputs || inputs.length === 0) return;
    setStatus(lang.processing, 'ok');
    btnDownloadXlsx.disabled = true;
    btnDownloadCsv.disabled = true;
    if (btnDownloadJson) btnDownloadJson.disabled = true;
    try {
      const files = [];
      for (const item of inputs) {
        const bytes = item.bytes instanceof Uint8Array ? item.bytes : new TextEncoder().encode(String(item.content || ''));
        files.push({ name: item.name, bytes });
      }
      lastInputs = inputs;
      const result = await runWorkerBatch({
        files,
        isPro,
        licenseKey: verifiedLicenseKey,
        preset: getEffectivePresetPayload()
      });
      renderResult(result);
    } catch (err) {
      console.error(err);
      if (err?.code === 'PRO_REQUIRED_BATCH' || err?.code === 'PRO_REQUIRED_ZIP' || err?.code === 'PRO_REQUIRED_PRESET') {
        openProDrawerWithFocus();
        setStatus(`${err.message} Unlock Batch PRO above (EUR 39 Solo / EUR 99 Team 5-Seat one-time) to continue.`, 'warn');
      } else {
        setStatus(`${lang.err} ${err.message || String(err)}`, 'error');
      }
    }
  }

  async function handleFiles(fileList) {
    const arr = Array.from(fileList || []);
    if (arr.length === 0) return;
    const inputs = [];
    for (const f of arr) {
      const buf = await f.arrayBuffer();
      inputs.push({ name: f.name, bytes: new Uint8Array(buf) });
    }
    await convertInputs(inputs);
  }

  dropPromptEl.textContent = lang.dropPrompt;
  btnSelectFiles.textContent = lang.selectBtn;
  trySampleLabel.textContent = lang.trySample;
  btnDownloadXlsx.textContent = lang.downloadXlsx;
  btnDownloadCsv.textContent = lang.downloadCsv;
  if (btnDownloadJson) btnDownloadJson.textContent = lang.downloadJson;
  applyProUi();
  renderPresetEditorFields();

  const storedKey = safeGetStorage(STORAGE_PRO_KEY);
  if (storedKey) {
    verifyProLicenseKey(storedKey).then((res) => {
      if (res.valid) {
        isPro = true;
        licenseEdition = res.edition || 'PRO_LIFETIME';
        verifiedLicenseKey = storedKey;
        applyProUi();
      } else {
        safeRemoveStorage(STORAGE_PRO_KEY);
      }
    }).catch(() => {
      safeRemoveStorage(STORAGE_PRO_KEY);
    });
  }

  proToggleBtn.addEventListener('click', () => {
    proDrawer.classList.toggle('visible');
  });

  if (btnUpsellUnlock) {
    btnUpsellUnlock.addEventListener('click', () => {
      openProDrawerWithFocus();
    });
  }

  proForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const key = proKeyInput.value.trim();
    proStatusText.textContent = 'Verifying...';
    try {
      const res = await verifyProLicenseKey(key);
      if (res.valid) {
        isPro = true;
        licenseEdition = res.edition || 'PRO_LIFETIME';
        verifiedLicenseKey = key;
        safeSetStorage(STORAGE_PRO_KEY, key);
        proStatusText.textContent = `License verified (${res.editionLabel || res.edition}). PRO unlocked offline.`;
        proStatusText.className = 'disclaimer ok';
        applyProUi();
        if (lastInputs && lastInputs.length > 0) {
          convertInputs(lastInputs);
        }
      } else {
        proStatusText.textContent = `License invalid: ${res.reason || 'unknown reason'}`;
        proStatusText.className = 'disclaimer error';
      }
    } catch (err) {
      proStatusText.textContent = `Verification error: ${err.message || String(err)}`;
      proStatusText.className = 'disclaimer error';
    }
  });

  if (presetSelect) {
    presetSelect.addEventListener('change', () => {
      const candidate = presetSelect.value || 'standard';
      if (candidate !== 'standard' && !isPro) {
        presetSelect.value = 'standard';
        selectedPresetId = 'standard';
        openProDrawerWithFocus();
        setStatus('Partner Column Mapping Presets require Batch PRO (EUR 39 Solo / EUR 99 Team one-time).', 'warn');
        return;
      }
      selectedPresetId = candidate;
      if (candidate === 'custom' && presetEditor) {
        renderPresetEditorFields();
        presetEditor.classList.add('visible');
      }
      if (lastInputs && lastInputs.length > 0) {
        convertInputs(lastInputs);
      }
    });
  }

  if (btnCustomizePreset && presetEditor) {
    btnCustomizePreset.addEventListener('click', () => {
      if (!isPro) {
        openProDrawerWithFocus();
        setStatus('Custom Partner Column Mapping requires a PRO license key.', 'warn');
        return;
      }
      renderPresetEditorFields();
      presetEditor.classList.toggle('visible');
    });
  }

  if (btnSavePreset) {
    btnSavePreset.addEventListener('click', () => {
      if (!isPro) {
        openProDrawerWithFocus();
        return;
      }
      try {
        customPreset = buildCustomPresetFromEditor();
        safeSetStorage(STORAGE_CUSTOM_PRESET_KEY, JSON.stringify(customPreset));
        selectedPresetId = 'custom';
        if (presetSelect) presetSelect.value = 'custom';
        if (presetEditor) presetEditor.classList.remove('visible');
        if (lastInputs && lastInputs.length > 0) {
          convertInputs(lastInputs);
        } else {
          setStatus(`Saved custom preset "${customPreset.name}".`, 'ok');
        }
      } catch (err) {
        setStatus(`Invalid preset: ${err.message}`, 'error');
      }
    });
  }

  if (btnResetPreset) {
    btnResetPreset.addEventListener('click', () => {
      selectedPresetId = 'standard';
      if (presetSelect) presetSelect.value = 'standard';
      if (presetEditor) presetEditor.classList.remove('visible');
      if (lastInputs && lastInputs.length > 0) {
        convertInputs(lastInputs);
      }
    });
  }

  if (btnImportPreset && presetFileInput) {
    btnImportPreset.addEventListener('click', () => {
      if (!isPro) {
        openProDrawerWithFocus();
        setStatus('Importing Partner Preset JSON profiles requires a PRO license key.', 'warn');
        return;
      }
      presetFileInput.click();
    });
    presetFileInput.addEventListener('change', async () => {
      const file = presetFileInput.files?.[0];
      presetFileInput.value = '';
      if (!file) return;
      try {
        const text = await file.text();
        customPreset = validatePartnerPresetJson(text);
        safeSetStorage(STORAGE_CUSTOM_PRESET_KEY, JSON.stringify(customPreset));
        selectedPresetId = 'custom';
        if (presetSelect) presetSelect.value = 'custom';
        renderPresetEditorFields();
        if (lastInputs && lastInputs.length > 0) {
          await convertInputs(lastInputs);
        } else {
          setStatus(`Imported preset "${customPreset.name}".`, 'ok');
        }
      } catch (err) {
        setStatus(`Preset import failed: ${err.message}`, 'error');
      }
    });
  }

  if (btnExportPreset) {
    btnExportPreset.addEventListener('click', () => {
      const active = selectedPresetId === 'custom' && customPreset
        ? customPreset
        : (PARTNER_PRESETS[selectedPresetId] || PARTNER_PRESETS.standard);
      const payload = JSON.stringify({
        schemaVersion: '1.0',
        name: active.name,
        lineColumns: active.lineColumns,
        headerColumns: active.headerColumns
      }, null, 2) + '\n';
      triggerBlobDownload(payload, 'application/json;charset=utf-8', `edi-preset-${selectedPresetId}.json`);
    });
  }

  btnSelectFiles.addEventListener('click', () => fileInput.click());
  fileInput.addEventListener('change', () => handleFiles(fileInput.files));

  dropzone.addEventListener('dragover', (e) => { e.preventDefault(); dropzone.classList.add('dragover'); });
  dropzone.addEventListener('dragleave', () => dropzone.classList.remove('dragover'));
  dropzone.addEventListener('drop', (e) => {
    e.preventDefault();
    dropzone.classList.remove('dragover');
    handleFiles(e.dataTransfer?.files || []);
  });

  document.querySelectorAll('[data-sample]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.getAttribute('data-sample');
      const sample = SAMPLE_EDI[id];
      if (!sample) return;
      await convertInputs([{ name: sample.fileName, content: sample.content }]);
    });
  });

  btnDownloadXlsx.addEventListener('click', () => {
    if (!lastResult?.xlsxBytes) return;
    const suffix = selectedPresetId !== 'standard' ? `-${selectedPresetId}` : '';
    triggerBlobDownload(lastResult.xlsxBytes, 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', `edi-export${suffix}.xlsx`);
  });
  btnDownloadCsv.addEventListener('click', () => {
    if (!lastResult?.csvText) return;
    const suffix = selectedPresetId !== 'standard' ? `-${selectedPresetId}` : '';
    triggerBlobDownload(lastResult.csvText, 'text/csv;charset=utf-8', `edi-line-items${suffix}.csv`);
  });
  if (btnDownloadJson) {
    btnDownloadJson.addEventListener('click', () => {
      if (!lastResult?.jsonText) return;
      triggerBlobDownload(lastResult.jsonText, 'application/json;charset=utf-8', 'edi-export.json');
    });
  }

  const params = new URLSearchParams(window.location.search);
  const sampleId = params.get('sample') || document.body.getAttribute('data-default-sample');
  if (sampleId && SAMPLE_EDI[sampleId]) {
    const sample = SAMPLE_EDI[sampleId];
    convertInputs([{ name: sample.fileName, content: sample.content }]);
  }
}

if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', initApp);
  } else {
    initApp();
  }
}
