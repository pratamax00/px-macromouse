const { app, BrowserWindow, ipcMain, Tray, Menu, nativeImage, dialog } = require('electron');
const path = require('path');
const fs = require('fs');
const { spawn } = require('child_process');

// Single instance lock
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
}

let mainWindow = null;
let tray = null;
let engineProc = null;
let engineStdoutBuffer = '';
let isQuitting = false;
let lastDeviceStatus = { connected: false, vidPid: 'VID_3151&PID_3020', model: 'MOFii M109 Wireless', devices: [] };

const CONFIG_PATH = path.join(app.getPath('userData'), 'config.json');

function createDefaultConfig() {
  return {
    enabled: true,
    autoSwitch: true,
    startMinimized: false,
    minimizeToTray: true,
    activeProfileId: 'default',
    defaultProfileId: 'default',
    profiles: [
      {
        id: 'default',
        name: 'Default (Desktop)',
        appExe: '',
        bindings: {
          left: { mode: 'default' },
          right: { mode: 'default' },
          middle: { mode: 'default' },
          x1: { mode: 'default' },
          x2: { mode: 'default' },
          scroll_up: { mode: 'default' },
          scroll_down: { mode: 'default' }
        }
      },
      {
        id: 'productivity',
        name: 'Productivity / Browser',
        appExe: 'chrome.exe, msedge.exe, code.exe',
        bindings: {
          left: { mode: 'default' },
          right: { mode: 'default' },
          middle: { mode: 'default' },
          x1: { mode: 'remap', keys: [17, 67], mouseTarget: '' }, // Ctrl + C
          x2: { mode: 'remap', keys: [17, 86], mouseTarget: '' }, // Ctrl + V
          scroll_up: { mode: 'default' },
          scroll_down: { mode: 'default' }
        }
      }
    ],
    macros: [
      {
        id: 'macro_double_click',
        name: 'Fast Double Click',
        steps: [
          { type: 'mouse_click', button: 'left' },
          { type: 'delay', ms: 35 },
          { type: 'mouse_click', button: 'left' }
        ]
      }
    ]
  };
}

let appConfig = createDefaultConfig();

function loadConfig() {
  try {
    if (fs.existsSync(CONFIG_PATH)) {
      const raw = fs.readFileSync(CONFIG_PATH, 'utf8');
      const parsed = JSON.parse(raw);
      if (parsed && Array.isArray(parsed.profiles) && parsed.profiles.length > 0) {
        appConfig = Object.assign(createDefaultConfig(), parsed);
        return;
      }
    }
  } catch (err) {
    console.error('Failed to load config:', err);
  }
  saveConfig();
}

function saveConfig() {
  try {
    fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
    fs.writeFileSync(CONFIG_PATH, JSON.stringify(appConfig, null, 2), 'utf8');
  } catch (err) {
    console.error('Failed to save config:', err);
  }
}

function getEnginePath() {
  if (app.isPackaged) {
    return path.join(process.resourcesPath, 'native', 'mouse-engine.exe');
  }
  return path.join(__dirname, '..', 'native', 'bin', 'mouse-engine.exe');
}

function sendToEngine(obj) {
  if (!engineProc || engineProc.killed || !engineProc.stdin.writable) return false;
  try {
    engineProc.stdin.write(JSON.stringify(obj) + '\n');
    return true;
  } catch (err) {
    console.error('Engine write error:', err);
    return false;
  }
}

function pushConfigToEngine() {
  sendToEngine({
    cmd: 'set_config',
    config: {
      enabled: appConfig.enabled,
      autoSwitch: appConfig.autoSwitch,
      activeProfileId: appConfig.activeProfileId,
      defaultProfileId: appConfig.defaultProfileId,
      profiles: appConfig.profiles,
      macros: appConfig.macros
    }
  });
}

function emitToRenderer(channel, payload) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function startEngine() {
  const exePath = getEnginePath();
  if (!fs.existsSync(exePath)) {
    emitToRenderer('engine:event', {
      event: 'error',
      message: `Native engine not found at: ${exePath}. Run npm run build:engine first.`
    });
    return;
  }

  engineProc = spawn(exePath, [], {
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true
  });

  engineProc.stdout.on('data', (chunk) => {
    engineStdoutBuffer += chunk.toString('utf8');
    let idx;
    while ((idx = engineStdoutBuffer.indexOf('\n')) !== -1) {
      const line = engineStdoutBuffer.slice(0, idx).trim();
      engineStdoutBuffer = engineStdoutBuffer.slice(idx + 1);
      if (!line) continue;
      try {
        const msg = JSON.parse(line);
        handleEngineEvent(msg);
      } catch (e) {
        console.error('Invalid engine JSON:', line);
      }
    }
  });

  engineProc.stderr.on('data', (chunk) => {
    const text = chunk.toString('utf8').trim();
    if (text) {
      emitToRenderer('engine:event', { event: 'error', message: text });
    }
  });

  engineProc.on('exit', (code) => {
    engineProc = null;
    if (!isQuitting) {
      emitToRenderer('engine:event', { event: 'exited', code });
      // Auto-restart after 1.5s if unexpected crash
      setTimeout(() => {
        if (!isQuitting && !engineProc) startEngine();
      }, 1500);
    }
  });
}

function handleEngineEvent(msg) {
  if (msg.event === 'ready') {
    pushConfigToEngine();
  } else if (msg.event === 'device_status') {
    lastDeviceStatus = msg;
  } else if (msg.event === 'enabled_changed') {
    appConfig.enabled = !!msg.enabled;
    saveConfig();
    rebuildTrayMenu();
  } else if (msg.event === 'profile_switched') {
    if (msg.profileId && appConfig.activeProfileId !== msg.profileId) {
      appConfig.activeProfileId = msg.profileId;
      saveConfig();
      rebuildTrayMenu();
    }
  }
  emitToRenderer('engine:event', msg);
}

function stopEngine() {
  if (engineProc && !engineProc.killed) {
    try {
      sendToEngine({ cmd: 'quit' });
      setTimeout(() => {
        if (engineProc && !engineProc.killed) {
          engineProc.kill();
        }
      }, 400);
    } catch {}
  }
}

function createWindow() {
  const iconPath = path.join(__dirname, '..', 'assets', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1120,
    height: 740,
    minWidth: 960,
    minHeight: 640,
    frame: false,
    backgroundColor: '#0b0e14',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    show: !appConfig.startMinimized,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  mainWindow.loadFile(path.join(__dirname, '..', 'renderer', 'index.html'));

  mainWindow.on('close', (e) => {
    if (!isQuitting && appConfig.minimizeToTray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
}

function createTray() {
  const iconPath = path.join(__dirname, '..', 'assets', 'icon.png');
  const icon = fs.existsSync(iconPath)
    ? nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 })
    : nativeImage.createEmpty();

  tray = new Tray(icon);
  tray.setToolTip('PX MacroMouse — MOFii M109');
  tray.on('double-click', () => {
    if (mainWindow) {
      mainWindow.show();
      mainWindow.focus();
    }
  });
  rebuildTrayMenu();
}

function rebuildTrayMenu() {
  if (!tray) return;
  const loginSettings = app.getLoginItemSettings();
  const profileItems = appConfig.profiles.map((p) => ({
    label: p.name,
    type: 'radio',
    checked: p.id === appConfig.activeProfileId,
    click: () => {
      appConfig.activeProfileId = p.id;
      saveConfig();
      sendToEngine({ cmd: 'set_profile', profileId: p.id });
      emitToRenderer('config:updated', appConfig);
      rebuildTrayMenu();
    }
  }));

  const menu = Menu.buildFromTemplate([
    {
      label: 'Open PX MacroMouse',
      click: () => {
        if (mainWindow) {
          mainWindow.show();
          mainWindow.focus();
        }
      }
    },
    { type: 'separator' },
    {
      label: appConfig.enabled ? 'Engine: Active (Pause)' : 'Engine: Paused (Resume)',
      click: () => {
        appConfig.enabled = !appConfig.enabled;
        saveConfig();
        sendToEngine({ cmd: 'set_enabled', enabled: appConfig.enabled });
        emitToRenderer('config:updated', appConfig);
        rebuildTrayMenu();
      }
    },
    {
      label: 'Active Profile',
      submenu: profileItems
    },
    { type: 'separator' },
    {
      label: 'Start with Windows',
      type: 'checkbox',
      checked: !!loginSettings.openAtLogin,
      click: (item) => {
        app.setLoginItemSettings({ openAtLogin: item.checked });
      }
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true;
        stopEngine();
        app.quit();
      }
    }
  ]);
  tray.setContextMenu(menu);
}

// IPC Handlers
ipcMain.handle('config:get', () => ({
  config: appConfig,
  deviceStatus: lastDeviceStatus,
  autoStart: !!app.getLoginItemSettings().openAtLogin
}));

ipcMain.handle('config:save', (_e, newConfig) => {
  appConfig = Object.assign(appConfig, newConfig);
  saveConfig();
  pushConfigToEngine();
  rebuildTrayMenu();
  return appConfig;
});

ipcMain.handle('engine:setEnabled', (_e, enabled) => {
  appConfig.enabled = !!enabled;
  saveConfig();
  sendToEngine({ cmd: 'set_enabled', enabled: appConfig.enabled });
  rebuildTrayMenu();
  return appConfig.enabled;
});

ipcMain.handle('engine:setProfile', (_e, profileId) => {
  appConfig.activeProfileId = profileId;
  saveConfig();
  sendToEngine({ cmd: 'set_profile', profileId });
  rebuildTrayMenu();
  return profileId;
});

ipcMain.handle('engine:startRecord', () => sendToEngine({ cmd: 'start_record' }));
ipcMain.handle('engine:stopRecord', () => sendToEngine({ cmd: 'stop_record' }));
ipcMain.handle('engine:scanDevice', () => sendToEngine({ cmd: 'scan_device' }));
ipcMain.handle('engine:listProcesses', () => sendToEngine({ cmd: 'list_processes' }));

ipcMain.handle('app:setAutoStart', (_e, enabled) => {
  app.setLoginItemSettings({ openAtLogin: !!enabled });
  rebuildTrayMenu();
  return !!app.getLoginItemSettings().openAtLogin;
});

ipcMain.handle('config:export', async () => {
  const { canceled, filePath } = await dialog.showSaveDialog(mainWindow, {
    title: 'Export PX MacroMouse Config',
    defaultPath: 'px-macromouse-config.json',
    filters: [{ name: 'JSON', extensions: ['json'] }]
  });
  if (canceled || !filePath) return { ok: false };
  fs.writeFileSync(filePath, JSON.stringify(appConfig, null, 2), 'utf8');
  return { ok: true, filePath };
});

ipcMain.handle('config:import', async () => {
  const { canceled, filePaths } = await dialog.showOpenDialog(mainWindow, {
    title: 'Import PX MacroMouse Config',
    filters: [{ name: 'JSON', extensions: ['json'] }],
    properties: ['openFile']
  });
  if (canceled || !filePaths || !filePaths[0]) return { ok: false };
  try {
    const parsed = JSON.parse(fs.readFileSync(filePaths[0], 'utf8'));
    if (!parsed || !Array.isArray(parsed.profiles)) return { ok: false, error: 'Invalid config format' };
    appConfig = Object.assign(createDefaultConfig(), parsed);
    saveConfig();
    pushConfigToEngine();
    rebuildTrayMenu();
    return { ok: true, config: appConfig };
  } catch (err) {
    return { ok: false, error: err.message };
  }
});

// Window Controls
ipcMain.on('window:minimize', () => mainWindow && mainWindow.minimize());
ipcMain.on('window:maximize', () => {
  if (!mainWindow) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});
ipcMain.on('window:close', () => {
  if (!mainWindow) return;
  if (appConfig.minimizeToTray) {
    mainWindow.hide();
  } else {
    isQuitting = true;
    stopEngine();
    app.quit();
  }
});

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.show();
    mainWindow.focus();
  }
});

app.whenReady().then(() => {
  loadConfig();
  createWindow();
  createTray();
  startEngine();
});

app.on('before-quit', () => {
  isQuitting = true;
  stopEngine();
});
