import path from 'path';
import { UlanziApi, Utils } from './ulanzi-api/index.js';
import { ProcessManager, DEFAULT_AHK_PATH } from './processManager.js';

const PLUGIN_UUID = 'com.ballban.ahkrunner.plugin';
const STATE_STOPPED = 0;
const STATE_RUNNING = 1;

const $UD = new UlanziApi();

/** @type {Map<string, object>} */
const settingsCache = new Map();
let globalDefaultAhkPath = DEFAULT_AHK_PATH;

function getDefaultTitle(settings = {}) {
  const scriptPath = typeof settings.scriptPath === 'string' ? settings.scriptPath.trim() : '';
  if (!scriptPath) return '';
  return path.basename(scriptPath, path.extname(scriptPath));
}

function syncKeyVisual(context) {
  if (!context) return;
  const settings = settingsCache.get(context) || {};
  const running = processManager.isRunning(context);
  const state = running ? STATE_RUNNING : STATE_STOPPED;
  const text = getDefaultTitle(settings);

  $UD.setStateIcon(context, state, text);
  $UD.sendToPropertyInspector(
    {
      type: 'status',
      running,
      defaultAhkPath: globalDefaultAhkPath,
    },
    context
  );
}

const processManager = new ProcessManager({
  onStateChange: (context) => {
    syncKeyVisual(context);
  },
  onError: (message, context) => {
    Utils.error(`[AHK-RUNNER] ${message}`);
    $UD.logMessage(`[AHK-RUNNER] ${message}`, 'error');
    $UD.toast(message);
    if (context) {
      $UD.showAlert(context);
    }
  },
  onLog: (message, level = 'info') => {
    Utils.log(`[AHK-RUNNER] ${message}`);
    $UD.logMessage(`[AHK-RUNNER] ${message}`, level);
  },
});

function updateSettings(jsn) {
  if (!jsn || !jsn.context) return;
  const context = jsn.context;
  const incoming = jsn.param && typeof jsn.param === 'object' ? jsn.param : null;
  if (incoming) {
    settingsCache.set(context, {
      ...(settingsCache.get(context) || {}),
      ...incoming,
    });
  } else if (!settingsCache.has(context)) {
    settingsCache.set(context, {});
  }
  syncKeyVisual(context);
}

function applyGlobalSettings(settings) {
  if (!settings || typeof settings !== 'object') return;
  if (typeof settings.defaultAhkPath === 'string') {
    const trimmed = settings.defaultAhkPath.trim();
    globalDefaultAhkPath = trimmed || DEFAULT_AHK_PATH;
    Utils.log(`[AHK-RUNNER] Global default AHK path: ${globalDefaultAhkPath}`);
  }
}

$UD.connect(PLUGIN_UUID);

$UD.onConnected(() => {
  Utils.log(`[AHK-RUNNER] Connected to Ulanzi Studio (${PLUGIN_UUID})`);
  $UD.getGlobalSettings();
});

$UD.onDidReceiveGlobalSettings((jsn) => {
  applyGlobalSettings(jsn?.settings);
});

$UD.onAdd((jsn) => {
  updateSettings(jsn);
});

$UD.onParamFromApp((jsn) => {
  updateSettings(jsn);
});

$UD.onParamFromPlugin((jsn) => {
  updateSettings(jsn);
});

$UD.onSetActive((jsn) => {
  if (jsn?.active && jsn.context) {
    syncKeyVisual(jsn.context);
  }
});

$UD.onSendToPlugin((jsn) => {
  const payload = jsn?.payload;
  if (!payload || typeof payload !== 'object') return;

  if (payload.type === 'requestStatus' && jsn.context) {
    syncKeyVisual(jsn.context);
  } else if (payload.type === 'globalSettingsUpdated') {
    applyGlobalSettings(payload);
  }
});

$UD.onRun((jsn) => {
  const context = jsn?.context;
  if (!context) return;

  if (jsn.param && typeof jsn.param === 'object' && Object.keys(jsn.param).length > 0) {
    settingsCache.set(context, {
      ...(settingsCache.get(context) || {}),
      ...jsn.param,
    });
  }

  const settings = settingsCache.get(context) || {};
  processManager.toggle(context, settings, globalDefaultAhkPath);
});

$UD.onClear((jsn) => {
  if (!Array.isArray(jsn?.param)) return;
  for (const item of jsn.param) {
    const context = item?.context;
    if (!context) continue;
    processManager.stop(context);
    settingsCache.delete(context);
  }
});

let shuttingDown = false;
function shutdown(reason) {
  if (shuttingDown) return;
  shuttingDown = true;
  Utils.log(`[AHK-RUNNER] Shutting down (${reason}); stopping all child processes.`);
  processManager.stopAll();
}

$UD.onClose(() => {
  shutdown('websocket closed');
});

process.on('SIGINT', () => {
  shutdown('SIGINT');
  process.exit(0);
});

process.on('SIGTERM', () => {
  shutdown('SIGTERM');
  process.exit(0);
});

process.on('exit', () => {
  processManager.stopAll();
});

process.on('uncaughtException', (err) => {
  Utils.error('[AHK-RUNNER] Uncaught exception:', err);
  shutdown('uncaughtException');
  process.exit(1);
});
