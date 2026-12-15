// PX MacroMouse — Renderer UI Controller

const BUTTON_META = [
  { id: 'left', label: 'Left Click' },
  { id: 'right', label: 'Right Click' },
  { id: 'middle', label: 'Middle Click' },
  { id: 'x2', label: 'Side Forward (X2)' },
  { id: 'x1', label: 'Side Back (X1)' },
  { id: 'scroll_up', label: 'Scroll Up' },
  { id: 'scroll_down', label: 'Scroll Down' }
];

const REMAP_PRESETS = [
  { label: 'Copy (Ctrl+C)', keys: [17, 67] },
  { label: 'Paste (Ctrl+V)', keys: [17, 86] },
  { label: 'Undo (Ctrl+Z)', keys: [17, 90] },
  { label: 'Alt+Tab', keys: [18, 9] },
  { label: 'Desktop (Win+D)', keys: [91, 68] },
  { label: 'Screenshot (Win+Shift+S)', keys: [91, 16, 83] },
  { label: 'Play/Pause', keys: [179] },
  { label: 'Vol +', keys: [175] },
  { label: 'Vol -', keys: [174] },
  { label: 'Mute', keys: [173] }
];

const VK_NAMES = {
  8: 'Backspace', 9: 'Tab', 13: 'Enter', 16: 'Shift', 17: 'Ctrl', 18: 'Alt',
  20: 'CapsLock', 27: 'Esc', 32: 'Space', 33: 'PgUp', 34: 'PgDn', 35: 'End',
  36: 'Home', 37: 'Left', 38: 'Up', 39: 'Right', 40: 'Down', 45: 'Ins', 46: 'Del',
  91: 'Win', 92: 'RWin', 160: 'LShift', 161: 'RShift', 162: 'LCtrl', 163: 'RCtrl',
  164: 'LAlt', 165: 'RAlt', 173: 'Mute', 174: 'VolDown', 175: 'VolUp',
  176: 'NextTrack', 177: 'PrevTrack', 179: 'PlayPause',
  186: ';', 187: '=', 188: ',', 189: '-', 190: '.', 191: '/', 192: '`',
  219: '[', 220: '\\', 221: ']', 222: "'"
};

function vkToLabel(vk) {
  if (VK_NAMES[vk]) return VK_NAMES[vk];
  if (vk >= 48 && vk <= 57) return String.fromCharCode(vk);
  if (vk >= 65 && vk <= 90) return String.fromCharCode(vk);
  if (vk >= 112 && vk <= 123) return 'F' + (vk - 111);
  return 'VK_' + vk;
}

function keysToLabel(keys) {
  if (!keys || keys.length === 0) return '';
  return keys.map(vkToLabel).join(' + ');
}

let state = {
  config: null,
  selectedButton: 'x2',
  selectedMode: 'default',
  capturedKeys: [],
  isCapturingKey: false,
  selectedMacroId: null,
  selectedProfileId: null,
  isRecordingMacro: false,
  capturingStepKey: false
};

const $ = (id) => document.getElementById(id);

function showToast(msg) {
  const el = $('toast');
  el.textContent = msg;
  el.classList.remove('hidden');
  clearTimeout(showToast._t);
  showToast._t = setTimeout(() => el.classList.add('hidden'), 2400);
}

function appendLog(msg) {
  const box = $('activityLog');
  if (!box) return;
  const time = new Date().toLocaleTimeString();
  const row = document.createElement('div');
  row.textContent = `[${time}] ${msg}`;
  box.appendChild(row);
  box.scrollTop = box.scrollHeight;
  while (box.children.length > 150) box.removeChild(box.firstChild);
}

function getActiveProfile() {
  if (!state.config || !state.config.profiles) return null;
  return state.config.profiles.find((p) => p.id === state.config.activeProfileId) || state.config.profiles[0];
}

async function persistConfig(toastMsg) {
  state.config = await window.pxApi.saveConfig(state.config);
  renderAll();
  if (toastMsg) showToast(toastMsg);
}

function updateDeviceStatusUI(status) {
  const pill = $('devicePill');
  const pillText = $('devicePillText');
  const settingsEl = $('settingsDeviceStatus');
  if (status && status.connected) {
    pill.classList.remove('disconnected');
    pill.classList.add('connected');
    pillText.textContent = 'MOFii M109 Connected';
    settingsEl.textContent = 'Connected (USB 2.4GHz Active)';
    settingsEl.style.color = '#22c55e';
  } else {
    pill.classList.remove('connected');
    pill.classList.add('disconnected');
    pillText.textContent = 'M109 Not Detected';
    settingsEl.textContent = 'Not detected (Macro engine still works on any mouse)';
    settingsEl.style.color = '#f59e0b';
  }
}

function renderTitlebarAndSidebar() {
  if (!state.config) return;
  $('globalEnableToggle').checked = !!state.config.enabled;
  const lbl = $('engineStatusLabel');
  lbl.textContent = state.config.enabled ? 'ACTIVE' : 'PAUSED';
  lbl.className = 'engine-label ' + (state.config.enabled ? 'active' : 'paused');

  const sel = $('sidebarProfileSelect');
  sel.innerHTML = '';
  state.config.profiles.forEach((p) => {
    const opt = document.createElement('option');
    opt.value = p.id;
    opt.textContent = p.name;
    if (p.id === state.config.activeProfileId) opt.selected = true;
    sel.appendChild(opt);
  });
}

function renderButtonsView() {
  const prof = getActiveProfile();
  if (!prof) return;
  const bindings = prof.bindings || {};

  // Update SVG highlights
  ['left', 'right', 'middle', 'x1', 'x2'].forEach((id) => {
    const el = $('svg-' + id);
    if (!el) return;
    const b = bindings[id];
    const configured = b && b.mode && b.mode !== 'default';
    el.classList.toggle('selected', state.selectedButton === id);
    el.classList.toggle('configured', !!configured);
  });

  // Update pills
  const pills = $('buttonPills');
  pills.innerHTML = '';
  BUTTON_META.forEach((m) => {
    const b = bindings[m.id];
    const configured = b && b.mode && b.mode !== 'default';
    const btn = document.createElement('button');
    btn.className = 'btn-pill' + (state.selectedButton === m.id ? ' selected' : '') + (configured ? ' configured' : '');
    btn.textContent = m.label;
    btn.onclick = () => selectButton(m.id);
    pills.appendChild(btn);
  });

  // Populate Inspector for selected button
  const meta = BUTTON_META.find((b) => b.id === state.selectedButton) || BUTTON_META[0];
  $('inspectorBtnTitle').textContent = meta.label;
  $('leftWarning').classList.toggle('hidden', state.selectedButton !== 'left');

  const cur = bindings[state.selectedButton] || { mode: 'default' };
  const modeLabels = { default: 'Default', remap: 'Remapped', macro: 'Macro', rapid_fire: 'Rapid Fire' };
  $('inspectorBadge').textContent = modeLabels[cur.mode] || 'Default';

  // Macro dropdown
  const macroSel = $('bindingMacroSelect');
  macroSel.innerHTML = '';
  (state.config.macros || []).forEach((mac) => {
    const opt = document.createElement('option');
    opt.value = mac.id;
    opt.textContent = `${mac.name} (${(mac.steps || []).length} steps)`;
    if (cur.macroId === mac.id) opt.selected = true;
    macroSel.appendChild(opt);
  });
  if (macroSel.options.length === 0) {
    const opt = document.createElement('option');
    opt.value = '';
    opt.textContent = '-- Create a macro in Macro Studio first --';
    macroSel.appendChild(opt);
  }

  // Sync inspector fields
  setInspectorMode(cur.mode || 'default');
  state.capturedKeys = Array.isArray(cur.keys) ? [...cur.keys] : [];
  $('remapKeyDisplay').value = keysToLabel(state.capturedKeys);
  $('remapMouseTarget').value = cur.mode === 'remap' ? (cur.mouseTarget || '') : '';
  $('bindingRepeatMode').value = cur.repeatMode || 'once';
  $('rapidTargetSelect').value = cur.mode === 'rapid_fire' ? (cur.mouseTarget || 'left') : 'left';
  const iv = cur.intervalMs || 50;
  $('rapidIntervalSlider').value = iv;
  updateRapidIntervalLabel(iv);
  $('rapidModeSelect').value = cur.rapidMode || 'while_held';
}

function selectButton(btnId) {
  state.selectedButton = btnId;
  state.isCapturingKey = false;
  $('btnCaptureKey').textContent = 'Capture Key';
  renderButtonsView();
}

function setInspectorMode(mode) {
  state.selectedMode = mode;
  document.querySelectorAll('.mode-tab').forEach((t) => {
    t.classList.toggle('active', t.dataset.mode === mode);
  });
  document.querySelectorAll('.mode-pane').forEach((p) => {
    p.classList.toggle('active', p.id === 'pane-' + mode);
  });
}

function updateRapidIntervalLabel(ms) {
  const cps = (1000 / Math.max(10, Number(ms))).toFixed(1);
  $('rapidIntervalLabel').textContent = `${ms} ms (${cps} CPS)`;
}

function renderMacrosView() {
  const macros = state.config.macros || [];
  if (!state.selectedMacroId && macros.length > 0) {
    state.selectedMacroId = macros[0].id;
  }

  const list = $('macroList');
  list.innerHTML = '';
  macros.forEach((m) => {
    const div = document.createElement('div');
    div.className = 'list-item' + (m.id === state.selectedMacroId ? ' active' : '');
    div.innerHTML = `<div><div>${escapeHtml(m.name)}</div><div class="list-item-sub">${(m.steps || []).length} steps</div></div>`;
    div.onclick = () => {
      state.selectedMacroId = m.id;
      renderMacrosView();
    };
    list.appendChild(div);
  });

  const cur = macros.find((m) => m.id === state.selectedMacroId);
  const stepList = $('macroStepList');
  stepList.innerHTML = '';

  if (!cur) {
    $('macroNameInput').value = '';
    stepList.innerHTML = '<p class="muted small">Create a new macro to begin.</p>';
    return;
  }

  $('macroNameInput').value = cur.name;
  (cur.steps || []).forEach((step, idx) => {
    const row = document.createElement('div');
    row.className = 'step-row';

    let detailHtml = '';
    if (step.type === 'delay') {
      detailHtml = `<input type="number" min="1" max="10000" value="${step.ms || 50}" class="step-mini-input" data-idx="${idx}" data-field="ms" /> ms`;
    } else if (step.type === 'text') {
      detailHtml = `<input type="text" value="${escapeHtml(step.text || '')}" class="step-mini-input" style="width:180px" data-idx="${idx}" data-field="text" />`;
    } else if (step.type.startsWith('key_')) {
      detailHtml = `<strong>${vkToLabel(step.vk)}</strong>`;
    } else if (step.type.startsWith('mouse_')) {
      detailHtml = `<strong>${(step.button || 'left').toUpperCase()}</strong>`;
    }

    row.innerHTML = `
      <div style="display:flex;align-items:center;gap:10px;">
        <span class="muted">#${idx + 1}</span>
        <span class="step-tag">${step.type}</span>
        <span>${detailHtml}</span>
      </div>
      <div class="step-controls">
        <button class="btn btn-sm btn-ghost" data-act="up" data-idx="${idx}">&#8593;</button>
        <button class="btn btn-sm btn-ghost" data-act="down" data-idx="${idx}">&#8595;</button>
        <button class="btn btn-sm btn-ghost" data-act="del" data-idx="${idx}">&#10005;</button>
      </div>
    `;
    stepList.appendChild(row);
  });

  stepList.querySelectorAll('input[data-field]').forEach((inp) => {
    inp.onchange = () => {
      const i = Number(inp.dataset.idx);
      const f = inp.dataset.field;
      cur.steps[i][f] = f === 'ms' ? Math.max(1, Number(inp.value) || 10) : inp.value;
    };
  });

  stepList.querySelectorAll('button[data-act]').forEach((btn) => {
    btn.onclick = () => {
      const i = Number(btn.dataset.idx);
      const act = btn.dataset.act;
      if (act === 'del') cur.steps.splice(i, 1);
      if (act === 'up' && i > 0) [cur.steps[i - 1], cur.steps[i]] = [cur.steps[i], cur.steps[i - 1]];
      if (act === 'down' && i < cur.steps.length - 1) [cur.steps[i + 1], cur.steps[i]] = [cur.steps[i], cur.steps[i + 1]];
      renderMacrosView();
    };
  });
}

function renderProfilesView() {
  $('autoSwitchToggle').checked = !!state.config.autoSwitch;
  const profiles = state.config.profiles || [];
  if (!state.selectedProfileId && profiles.length > 0) {
    state.selectedProfileId = state.config.activeProfileId || profiles[0].id;
  }

  const list = $('profileList');
  list.innerHTML = '';
  profiles.forEach((p) => {
    const isActive = p.id === state.config.activeProfileId;
    const isDefault = p.id === state.config.defaultProfileId;
    const tags = [isActive ? 'ACTIVE' : '', isDefault ? 'DEFAULT' : ''].filter(Boolean).join(' • ');
    const div = document.createElement('div');
    div.className = 'list-item' + (p.id === state.selectedProfileId ? ' active' : '');
    div.innerHTML = `
      <div>
        <div>${escapeHtml(p.name)}</div>
        <div class="list-item-sub">${escapeHtml(p.appExe || 'No linked app')} ${tags ? '— ' + tags : ''}</div>
      </div>
    `;
    div.onclick = () => {
      state.selectedProfileId = p.id;
      renderProfilesView();
    };
    list.appendChild(div);
  });

  const cur = profiles.find((p) => p.id === state.selectedProfileId);
  if (cur) {
    $('profileNameInput').value = cur.name || '';
    $('profileExeInput').value = cur.appExe || '';
  }
}

function renderSettingsView() {
  $('minimizeToTrayToggle').checked = !!state.config.minimizeToTray;
  $('startMinimizedToggle').checked = !!state.config.startMinimized;
}

function renderAll() {
  renderTitlebarAndSidebar();
  renderButtonsView();
  renderMacrosView();
  renderProfilesView();
  renderSettingsView();
}

function escapeHtml(str) {
  return String(str || '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

// Wire Events
function bindEvents() {
  // Window controls
  $('btnMin').onclick = () => window.pxApi.minimize();
  $('btnMax').onclick = () => window.pxApi.maximize();
  $('btnClose').onclick = () => window.pxApi.close();

  // Navigation
  document.querySelectorAll('.nav-item').forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll('.nav-item').forEach((b) => b.classList.remove('active'));
      document.querySelectorAll('.view').forEach((v) => v.classList.remove('active'));
      btn.classList.add('active');
      $('view-' + btn.dataset.view).classList.add('active');
    };
  });

  // Global Enable Toggle
  $('globalEnableToggle').onchange = async (e) => {
    const enabled = await window.pxApi.setEnabled(e.target.checked);
    state.config.enabled = enabled;
    renderTitlebarAndSidebar();
    appendLog(`Macro engine ${enabled ? 'RESUMED' : 'PAUSED'}`);
  };

  // Sidebar profile switch
  $('sidebarProfileSelect').onchange = async (e) => {
    await window.pxApi.setProfile(e.target.value);
    state.config.activeProfileId = e.target.value;
    renderAll();
    appendLog(`Switched profile to ${getActiveProfile().name}`);
  };

  // Mouse SVG zones
  document.querySelectorAll('.mouse-zone').forEach((el) => {
    el.onclick = () => selectButton(el.dataset.btn);
  });

  // Mode tabs
  document.querySelectorAll('.mode-tab').forEach((t) => {
    t.onclick = () => setInspectorMode(t.dataset.mode);
  });

  // Presets
  const chips = $('presetChips');
  REMAP_PRESETS.forEach((p) => {
    const c = document.createElement('button');
    c.className = 'chip';
    c.textContent = p.label;
    c.onclick = () => {
      state.capturedKeys = [...p.keys];
      $('remapKeyDisplay').value = keysToLabel(state.capturedKeys);
      $('remapMouseTarget').value = '';
    };
    chips.appendChild(c);
  });

  // Key capture
  $('btnCaptureKey').onclick = () => {
    state.isCapturingKey = !state.isCapturingKey;
    $('btnCaptureKey').textContent = state.isCapturingKey ? 'Press keys now...' : 'Capture Key';
    if (state.isCapturingKey) $('remapKeyDisplay').value = 'Listening...';
  };

  $('btnClearKey').onclick = () => {
    state.capturedKeys = [];
    $('remapKeyDisplay').value = '';
  };

  window.addEventListener('keydown', (e) => {
    if (state.isCapturingKey) {
      e.preventDefault();
      const keys = [];
      if (e.ctrlKey && e.keyCode !== 17) keys.push(17);
      if (e.shiftKey && e.keyCode !== 16) keys.push(16);
      if (e.altKey && e.keyCode !== 18) keys.push(18);
      if (e.metaKey && e.keyCode !== 91) keys.push(91);
      if (!keys.includes(e.keyCode)) keys.push(e.keyCode);
      state.capturedKeys = keys;
      $('remapKeyDisplay').value = keysToLabel(keys);
      $('remapMouseTarget').value = '';
      if (![16, 17, 18, 91].includes(e.keyCode)) {
        state.isCapturingKey = false;
        $('btnCaptureKey').textContent = 'Capture Key';
      }
      return;
    }

    if (state.capturingStepKey) {
      e.preventDefault();
      const cur = (state.config.macros || []).find((m) => m.id === state.selectedMacroId);
      if (cur) {
        cur.steps.push({ type: 'key_tap', vk: e.keyCode });
        renderMacrosView();
      }
      state.capturingStepKey = false;
      $('btnAddKeyStep').textContent = '+ Key Tap';
    }
  });

  $('rapidIntervalSlider').oninput = (e) => updateRapidIntervalLabel(e.target.value);

  // Save Button Binding
  $('btnSaveBinding').onclick = async () => {
    const prof = getActiveProfile();
    if (!prof) return;
    if (!prof.bindings) prof.bindings = {};

    const mode = state.selectedMode;
    let binding = { mode };
    if (mode === 'remap') {
      binding.mouseTarget = $('remapMouseTarget').value || '';
      binding.keys = binding.mouseTarget ? [] : [...state.capturedKeys];
      if (!binding.mouseTarget && binding.keys.length === 0) {
        showToast('Capture a key or select a mouse button first.');
        return;
      }
    } else if (mode === 'macro') {
      binding.macroId = $('bindingMacroSelect').value;
      binding.repeatMode = $('bindingRepeatMode').value;
      if (!binding.macroId) {
        showToast('Please select a macro first.');
        return;
      }
    } else if (mode === 'rapid_fire') {
      binding.mouseTarget = $('rapidTargetSelect').value;
      binding.intervalMs = Number($('rapidIntervalSlider').value) || 50;
      binding.rapidMode = $('rapidModeSelect').value;
    }

    prof.bindings[state.selectedButton] = binding;
    await persistConfig('Button binding applied!');
  };

  $('btnResetProfileBindings').onclick = async () => {
    const prof = getActiveProfile();
    if (!prof) return;
    prof.bindings = {};
    BUTTON_META.forEach((b) => { prof.bindings[b.id] = { mode: 'default' }; });
    await persistConfig('All buttons reset to default.');
  };

  // Macro Studio Events
  $('btnNewMacro').onclick = async () => {
    const id = 'macro_' + Date.now();
    state.config.macros.push({ id, name: 'New Macro', steps: [] });
    state.selectedMacroId = id;
    await persistConfig('New macro created.');
  };

  $('btnSaveMacro').onclick = async () => {
    const cur = state.config.macros.find((m) => m.id === state.selectedMacroId);
    if (!cur) return;
    cur.name = $('macroNameInput').value.trim() || 'Untitled Macro';
    await persistConfig('Macro saved!');
  };

  $('btnDeleteMacro').onclick = async () => {
    if (!state.selectedMacroId) return;
    state.config.macros = state.config.macros.filter((m) => m.id !== state.selectedMacroId);
    state.selectedMacroId = state.config.macros[0] ? state.config.macros[0].id : null;
    await persistConfig('Macro deleted.');
  };

  $('btnRecordMacro').onclick = async () => {
    const cur = state.config.macros.find((m) => m.id === state.selectedMacroId);
    if (!cur) {
      showToast('Create or select a macro first.');
      return;
    }
    if (!state.isRecordingMacro) {
      state.isRecordingMacro = true;
      $('btnRecordMacro').textContent = '■ Stop Recording';
      $('recordingBanner').classList.remove('hidden');
      await window.pxApi.startRecord();
    } else {
      state.isRecordingMacro = false;
      $('btnRecordMacro').textContent = '● Record Live';
      $('recordingBanner').classList.add('hidden');
      await window.pxApi.stopRecord();
      await persistConfig('Recorded steps saved!');
    }
  };

  $('btnAddKeyStep').onclick = () => {
    state.capturingStepKey = !state.capturingStepKey;
    $('btnAddKeyStep').textContent = state.capturingStepKey ? 'Press any key...' : '+ Key Tap';
  };

  $('btnAddMouseStep').onclick = () => {
    const cur = state.config.macros.find((m) => m.id === state.selectedMacroId);
    if (!cur) return;
    cur.steps.push({ type: 'mouse_click', button: 'left' });
    renderMacrosView();
  };

  $('btnAddDelayStep').onclick = () => {
    const cur = state.config.macros.find((m) => m.id === state.selectedMacroId);
    if (!cur) return;
    cur.steps.push({ type: 'delay', ms: 50 });
    renderMacrosView();
  };

  $('btnAddTextStep').onclick = () => {
    const cur = state.config.macros.find((m) => m.id === state.selectedMacroId);
    if (!cur) return;
    cur.steps.push({ type: 'text', text: 'Hello' });
    renderMacrosView();
  };

  $('btnClearSteps').onclick = () => {
    const cur = state.config.macros.find((m) => m.id === state.selectedMacroId);
    if (!cur) return;
    cur.steps = [];
    renderMacrosView();
  };

  // Profiles Events
  $('autoSwitchToggle').onchange = async (e) => {
    state.config.autoSwitch = e.target.checked;
    await persistConfig(`Auto-switch ${e.target.checked ? 'enabled' : 'disabled'}`);
  };

  $('btnNewProfile').onclick = async () => {
    const id = 'prof_' + Date.now();
    state.config.profiles.push({
      id,
      name: 'New Profile',
      appExe: '',
      bindings: {}
    });
    state.selectedProfileId = id;
    await persistConfig('New profile created.');
  };

  $('btnSaveProfile').onclick = async () => {
    const cur = state.config.profiles.find((p) => p.id === state.selectedProfileId);
    if (!cur) return;
    cur.name = $('profileNameInput').value.trim() || 'Untitled Profile';
    cur.appExe = $('profileExeInput').value.trim();
    await persistConfig('Profile saved!');
  };

  $('btnActivateProfile').onclick = async () => {
    if (!state.selectedProfileId) return;
    state.config.activeProfileId = state.selectedProfileId;
    await window.pxApi.setProfile(state.selectedProfileId);
    renderAll();
    showToast('Profile activated!');
  };

  $('btnSetDefaultProfile').onclick = async () => {
    if (!state.selectedProfileId) return;
    state.config.defaultProfileId = state.selectedProfileId;
    await persistConfig('Fallback default profile updated.');
  };

  $('btnDeleteProfile').onclick = async () => {
    if (state.config.profiles.length <= 1) {
      showToast('At least one profile is required.');
      return;
    }
    state.config.profiles = state.config.profiles.filter((p) => p.id !== state.selectedProfileId);
    if (state.config.activeProfileId === state.selectedProfileId) {
      state.config.activeProfileId = state.config.profiles[0].id;
    }
    if (state.config.defaultProfileId === state.selectedProfileId) {
      state.config.defaultProfileId = state.config.profiles[0].id;
    }
    state.selectedProfileId = state.config.profiles[0].id;
    await persistConfig('Profile deleted.');
  };

  $('btnRefreshProcesses').onclick = () => window.pxApi.listProcesses();
  $('btnAddProcessExe').onclick = () => {
    const val = $('runningProcessSelect').value;
    if (!val) return;
    const inp = $('profileExeInput');
    const existing = inp.value.split(',').map((s) => s.trim()).filter(Boolean);
    if (!existing.includes(val)) existing.push(val);
    inp.value = existing.join(', ');
  };

  $('btnExportConfig').onclick = async () => {
    const res = await window.pxApi.exportConfig();
    if (res && res.ok) showToast('Config exported!');
  };

  $('btnImportConfig').onclick = async () => {
    const res = await window.pxApi.importConfig();
    if (res && res.ok) {
      state.config = res.config;
      renderAll();
      showToast('Config imported!');
    } else if (res && res.error) {
      showToast('Import failed: ' + res.error);
    }
  };

  // Settings Events
  $('btnRescanDevice').onclick = () => {
    window.pxApi.scanDevice();
    showToast('Scanning USB devices...');
  };

  $('autoStartToggle').onchange = async (e) => {
    await window.pxApi.setAutoStart(e.target.checked);
    showToast(`Start with Windows ${e.target.checked ? 'enabled' : 'disabled'}`);
  };

  $('minimizeToTrayToggle').onchange = async (e) => {
    state.config.minimizeToTray = e.target.checked;
    await persistConfig('Setting saved.');
  };

  $('startMinimizedToggle').onchange = async (e) => {
    state.config.startMinimized = e.target.checked;
    await persistConfig('Setting saved.');
  };

  $('btnClearLog').onclick = () => { $('activityLog').innerHTML = ''; };
}

// Engine Event Listener
window.pxApi.onEngineEvent((msg) => {
  if (!msg || !msg.event) return;
  switch (msg.event) {
    case 'ready':
      appendLog(`Native hook engine ready (PID ${msg.pid})`);
      break;
    case 'device_status':
      updateDeviceStatusUI(msg);
      appendLog(`Device scan: ${msg.connected ? 'MOFii M109 detected (VID_3151&PID_3020)' : 'MOFii M109 not detected'}`);
      break;
    case 'enabled_changed':
      if (state.config) state.config.enabled = !!msg.enabled;
      renderTitlebarAndSidebar();
      appendLog(`Engine ${msg.enabled ? 'ACTIVE' : 'PAUSED'}${msg.reason === 'hotkey' ? ' (via Ctrl+Alt+P)' : ''}`);
      break;
    case 'profile_switched':
      if (state.config && msg.profileId) {
        state.config.activeProfileId = msg.profileId;
        renderAll();
        const prof = getActiveProfile();
        appendLog(`Profile switched -> ${prof ? prof.name : msg.profileId}${msg.processName ? ' (' + msg.processName + ')' : ''}`);
      }
      break;
    case 'process_list': {
      const sel = $('runningProcessSelect');
      sel.innerHTML = '<option value="">-- Select running app --</option>';
      (msg.processes || []).forEach((proc) => {
        const opt = document.createElement('option');
        opt.value = proc;
        opt.textContent = proc;
        sel.appendChild(opt);
      });
      break;
    }
    case 'recorded_input': {
      if (!state.isRecordingMacro) break;
      const cur = (state.config.macros || []).find((m) => m.id === state.selectedMacroId);
      if (!cur) break;
      if (cur.steps.length > 0 && msg.delayMs > 5) {
        cur.steps.push({ type: 'delay', ms: Math.min(msg.delayMs, 5000) });
      }
      if (msg.stepType === 'key_down' || msg.stepType === 'key_up') {
        cur.steps.push({ type: msg.stepType, vk: msg.vk });
      } else if (msg.stepType === 'mouse_down' || msg.stepType === 'mouse_up') {
        cur.steps.push({ type: msg.stepType, button: msg.button });
      }
      renderMacrosView();
      break;
    }
    case 'error':
      appendLog(`ERROR: ${msg.message}`);
      showToast(msg.message);
      break;
  }
});

window.pxApi.onConfigUpdated((cfg) => {
  state.config = cfg;
  renderAll();
});

async function init() {
  bindEvents();
  const data = await window.pxApi.getConfig();
  state.config = data.config;
  $('autoStartToggle').checked = !!data.autoStart;
  updateDeviceStatusUI(data.deviceStatus);
  renderAll();
  appendLog('PX MacroMouse UI initialized.');
}

init();
