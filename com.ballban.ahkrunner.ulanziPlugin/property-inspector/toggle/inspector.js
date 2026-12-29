const DEFAULT_AHK_PATH = 'C:\\Program Files\\AutoHotkey\\v2\\AutoHotkey64.exe';

let actionSettings = {};
let globalSettings = { defaultAhkPath: DEFAULT_AHK_PATH };
let form = null;
let defaultAhkInput = null;
let currentFileFieldId = null;
let isRunning = false;

const origLocalizeUI = $UD.localizeUI.bind($UD);
$UD.localizeUI = async () => {
  await origLocalizeUI();
  applyTitleLocalizations();
  renderStatus(isRunning);
};

$UD.connect('com.ballban.ahkrunner.plugin.toggle');

$UD.onConnected(() => {
  form = document.querySelector('#property-inspector');
  defaultAhkInput = document.querySelector('#defaultAhkPath');

  const wrapper = document.querySelector('.udpi-wrapper');
  if (wrapper) {
    wrapper.classList.remove('hidden');
  }

  defaultAhkInput.value = globalSettings.defaultAhkPath || DEFAULT_AHK_PATH;

  form.addEventListener(
    'input',
    Utils.debounce(() => {
      saveActionSettings();
    }, 150)
  );

  defaultAhkInput.addEventListener(
    'input',
    Utils.debounce(() => {
      saveGlobalSettings();
    }, 150)
  );

  $UD.getGlobalSettings();
  $UD.sendToPlugin({ type: 'requestStatus' });
  renderStatus(isRunning);
});

$UD.onAdd((jsonObj) => {
  if (jsonObj && jsonObj.param) {
    applyActionSettings(jsonObj.param);
  }
});

$UD.onParamFromApp((jsonObj) => {
  if (jsonObj && jsonObj.param) {
    applyActionSettings(jsonObj.param);
  }
});

$UD.onDidReceiveGlobalSettings((jsonObj) => {
  const settings = jsonObj && jsonObj.settings;
  if (settings && typeof settings === 'object') {
    const nextPath =
      typeof settings.defaultAhkPath === 'string' && settings.defaultAhkPath.trim()
        ? settings.defaultAhkPath.trim()
        : DEFAULT_AHK_PATH;
    globalSettings = { ...globalSettings, ...settings, defaultAhkPath: nextPath };
    if (defaultAhkInput && document.activeElement !== defaultAhkInput) {
      defaultAhkInput.value = nextPath;
    }
  }
});

$UD.onSendToPropertyInspector((jsonObj) => {
  const payload = jsonObj && jsonObj.payload;
  if (!payload || typeof payload !== 'object') return;

  if (typeof payload.running === 'boolean') {
    renderStatus(payload.running);
  }
  if (
    typeof payload.defaultAhkPath === 'string' &&
    payload.defaultAhkPath.trim() &&
    defaultAhkInput &&
    document.activeElement !== defaultAhkInput
  ) {
    globalSettings.defaultAhkPath = payload.defaultAhkPath.trim();
    defaultAhkInput.value = globalSettings.defaultAhkPath;
  }
});

$UD.onSelectdialog((param) => {
  if (!param || !currentFileFieldId) return;
  const selectedPath = typeof param.path === 'string' ? param.path : '';
  if (!selectedPath) {
    Utils.warn('[AHK-RUNNER] selectdialog returned no path:', JSON.stringify(param));
    return;
  }

  const input = document.getElementById(currentFileFieldId);
  if (!input) return;

  input.value = selectedPath;

  if (currentFileFieldId === 'defaultAhkPath') {
    saveGlobalSettings();
  } else {
    saveActionSettings();
  }
});

function showFileDialog(id, filter) {
  currentFileFieldId = id;
  $UD.selectFileDialog(filter);
}

function applyActionSettings(params) {
  actionSettings = { ...params };
  if (form) {
    Utils.setFormValue(actionSettings, form);
  }
}

function applyTitleLocalizations() {
  document.querySelectorAll('[data-title-localize]').forEach((el) => {
    const key = el.getAttribute('data-title-localize');
    if (key) {
      el.title = $UD.t(key);
    }
  });
}

function saveActionSettings() {
  if (!form) return;
  const value = Utils.getFormValue(form);
  actionSettings = {
    scriptPath: (value.scriptPath || '').trim(),
    args: value.args || '',
    ahkPath: (value.ahkPath || '').trim(),
  };
  $UD.sendParamFromPlugin(actionSettings);
}

function saveGlobalSettings() {
  if (!defaultAhkInput) return;
  const trimmed = defaultAhkInput.value.trim();
  globalSettings = {
    ...globalSettings,
    defaultAhkPath: trimmed || DEFAULT_AHK_PATH,
  };
  $UD.setGlobalSettings(globalSettings);
  $UD.sendToPlugin({
    type: 'globalSettingsUpdated',
    defaultAhkPath: globalSettings.defaultAhkPath,
  });
}

function renderStatus(running) {
  isRunning = Boolean(running);
  const badge = document.getElementById('status-badge');
  const text = document.getElementById('status-text');
  if (!badge || !text) return;

  badge.classList.toggle('running', isRunning);
  const key = isRunning ? 'Running' : 'Stopped';
  text.setAttribute('data-localize', key);
  if ($UD.localization) {
    text.textContent = $UD.t(key);
  } else if ($UD.language && $UD.language.startsWith('en')) {
    text.textContent = key;
  } else {
    text.textContent = isRunning ? '运行中' : '已停止';
  }
}
