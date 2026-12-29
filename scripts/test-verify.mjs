import assert from 'assert';
import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { createRequire } from 'module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const pluginDir = path.join(repoRoot, 'com.ballban.ahkrunner.ulanziPlugin');
const require = createRequire(path.join(pluginDir, 'package.json'));
const { WebSocketServer } = require('ws');

const PLUGIN_UUID = 'com.ballban.ahkrunner.plugin';
const ACTION_UUID = 'com.ballban.ahkrunner.plugin.toggle';
const DEFAULT_AHK = 'C:\\Program Files\\AutoHotkey\\v2\\AutoHotkey64.exe';

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function isPidAlive(pid) {
  if (!pid || !Number.isInteger(pid)) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === 'EPERM';
  }
}

async function waitForFile(filePath, timeoutMs = 4000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    if (fs.existsSync(filePath)) {
      const content = fs.readFileSync(filePath, 'utf8').trim();
      if (content) return content;
    }
    await wait(50);
  }
  throw new Error(`Timed out waiting for file: ${filePath}`);
}

async function waitForEvent(events, predicate, label, timeoutMs = 5000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    const found = events.find(predicate);
    if (found) return found;
    await wait(40);
  }
  throw new Error(`Timed out waiting for event: ${label}`);
}

function parseState(msg) {
  if (msg.cmd !== 'state') return null;
  const item = msg.param?.statelist?.[0];
  if (!item) return null;
  return {
    key: item.key,
    actionid: item.actionid,
    uuid: item.uuid,
    state: item.state,
    text: item.textData,
    showtext: item.showtext,
  };
}

async function run() {
  if (!fs.existsSync(DEFAULT_AHK)) {
    throw new Error(`AutoHotkey v2 executable not found at: ${DEFAULT_AHK}`);
  }

  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'ulanzi-ahk-verify-'));
  const longMarker = path.join(tmpDir, 'long_marker.txt');
  const exitMarker = path.join(tmpDir, 'exit_marker.txt');
  const clearMarker = path.join(tmpDir, 'clear_marker.txt');
  const longScript = path.join(repoRoot, 'test-scripts', 'long_running.ahk');
  const autoExitScript = path.join(repoRoot, 'test-scripts', 'auto_exit.ahk');
  const missingScript = path.join(tmpDir, 'does_not_exist.ahk');
  const missingAhk = path.join(tmpDir, 'NoSuchAutoHotkey64.exe');

  const received = [];
  let pluginWs = null;
  let connectedResolve;
  const connectedPromise = new Promise((resolve) => {
    connectedResolve = resolve;
  });

  const wss = new WebSocketServer({ host: '127.0.0.1', port: 0 });
  await new Promise((resolve) => wss.once('listening', resolve));
  const { port } = wss.address();

  wss.on('connection', (ws) => {
    pluginWs = ws;
    ws.on('message', (raw) => {
      const msg = JSON.parse(raw.toString());
      // Ignore echo acks that carry code === 0 for normal commands except connected
      if (msg.cmd === 'connected' && msg.uuid === PLUGIN_UUID) {
        connectedResolve();
        return;
      }
      if (typeof msg.code !== 'undefined') return;
      received.push(msg);
    });
  });

  const pluginProc = spawn(
    process.execPath,
    [path.join(pluginDir, 'plugin', 'app.js'), '127.0.0.1', String(port), 'zh_CN'],
    {
      cwd: pluginDir,
      stdio: ['ignore', 'pipe', 'pipe'],
    }
  );

  pluginProc.stderr.on('data', (chunk) => {
    const text = chunk.toString().trim();
    if (text && !text.includes('[ULANZIDECK] send:')) {
      console.error(`[plugin stderr] ${text}`);
    }
  });

  const sendToPlugin = (obj) => {
    pluginWs.send(JSON.stringify(obj));
  };

  try {
    await Promise.race([
      connectedPromise,
      wait(5000).then(() => {
        throw new Error('Plugin failed to connect to mock Ulanzi Studio WebSocket server');
      }),
    ]);

    // Respond to getGlobalSettings like Ulanzi Studio does
    await waitForEvent(received, (m) => m.cmd === 'getGlobalSettings', 'getGlobalSettings');
    sendToPlugin({
      cmd: 'didReceiveGlobalSettings',
      uuid: PLUGIN_UUID,
      key: '',
      actionid: '',
      settings: { defaultAhkPath: DEFAULT_AHK },
    });

    // Scenario 1: Start long-running script
    console.log('Scenario 1: Start long_running.ahk...');
    const k1 = { uuid: ACTION_UUID, key: 'key_0', actionid: 'act_long' };
    received.length = 0;
    sendToPlugin({
      cmd: 'add',
      ...k1,
      param: {
        scriptPath: longScript,
        args: `"${longMarker}"`,
        ahkPath: '',
      },
    });

    const initState = await waitForEvent(
      received,
      (m) => {
        const s = parseState(m);
        return s && s.key === 'key_0' && s.state === 0 && s.text === 'long_running';
      },
      'initial stopped state for key_0'
    );
    assert(initState, 'Initial state should be stopped with text long_running');

    received.length = 0;
    sendToPlugin({ cmd: 'run', ...k1 });

    await waitForEvent(
      received,
      (m) => {
        const s = parseState(m);
        return s && s.key === 'key_0' && s.state === 1 && s.text === 'long_running' && s.showtext === true;
      },
      'running state for key_0'
    );

    const markerText = await waitForFile(longMarker);
    const pidMatch = markerText.match(/PID=(\d+)/);
    assert(pidMatch, `Expected PID in marker file, got: ${markerText}`);
    const longPid = Number(pidMatch[1]);
    assert(isPidAlive(longPid), `Expected AHK process ${longPid} to be alive`);
    console.log(`  PASS: key_0 transitioned to RUNNING (pid=${longPid}, text="long_running")`);

    // Scenario 2: Click again to terminate
    console.log('Scenario 2: Click again to stop long_running.ahk...');
    received.length = 0;
    sendToPlugin({ cmd: 'run', ...k1 });

    await waitForEvent(
      received,
      (m) => {
        const s = parseState(m);
        return s && s.key === 'key_0' && s.state === 0 && s.text === 'long_running';
      },
      'stopped state after second click on key_0'
    );
    await wait(250);
    assert(!isPidAlive(longPid), `Expected AHK process ${longPid} to be terminated`);
    console.log(`  PASS: key_0 terminated pid=${longPid} and returned to STOPPED (text="long_running")`);

    // Scenario 3: Auto-exit script with extra arguments
    console.log('Scenario 3: Start auto_exit.ahk with args and wait for auto recovery...');
    const k2 = { uuid: ACTION_UUID, key: 'key_1', actionid: 'act_exit' };
    received.length = 0;
    sendToPlugin({
      cmd: 'add',
      ...k2,
      param: {
        scriptPath: autoExitScript,
        args: `500 "${exitMarker}" "hello world"`,
        ahkPath: '',
      },
    });
    await waitForEvent(
      received,
      (m) => parseState(m)?.key === 'key_1' && parseState(m)?.state === 0 && parseState(m)?.text === 'auto_exit',
      'initial stopped state for key_1'
    );

    received.length = 0;
    sendToPlugin({ cmd: 'run', ...k2 });
    await waitForEvent(
      received,
      (m) => {
        const s = parseState(m);
        return s && s.key === 'key_1' && s.state === 1 && s.text === 'auto_exit';
      },
      'running state for key_1'
    );

    const exitArgs = await waitForFile(exitMarker);
    assert.strictEqual(
      exitArgs,
      `500|${exitMarker}|hello world`,
      `Unexpected args passed to AHK: ${exitArgs}`
    );

    await waitForEvent(
      received,
      (m) => {
        const s = parseState(m);
        return s && s.key === 'key_1' && s.state === 0 && s.text === 'auto_exit';
      },
      'auto-reset stopped state for key_1',
      4000
    );
    console.log(`  PASS: key_1 passed quoted args ("hello world") and auto-recovered to STOPPED`);

    // Scenario 4: Missing/invalid paths trigger toast + showAlert + remain stopped
    console.log('Scenario 4: Verify error toasts for missing script path, empty path, and invalid AHK path...');
    const k3 = { uuid: ACTION_UUID, key: 'key_2', actionid: 'act_err' };

    // 4a: missing script file
    received.length = 0;
    sendToPlugin({
      cmd: 'add',
      ...k3,
      param: { scriptPath: missingScript, ahkPath: '' },
    });
    sendToPlugin({ cmd: 'run', ...k3 });
    const toastMissing = await waitForEvent(
      received,
      (m) => m.cmd === 'toast' && m.msg.includes('脚本文件不存在'),
      'toast for missing script'
    );
    await waitForEvent(
      received,
      (m) => m.cmd === 'showAlert' && m.key === 'key_2',
      'showAlert for missing script'
    );
    assert(!received.some((m) => parseState(m)?.key === 'key_2' && parseState(m)?.state === 1));
    console.log(`  PASS (4a): Missing script toast="${toastMissing.msg}"`);

    // 4b: empty script path
    received.length = 0;
    sendToPlugin({
      cmd: 'paramfromapp',
      ...k3,
      param: { scriptPath: '', ahkPath: '' },
    });
    await waitForEvent(
      received,
      (m) => {
        const s = parseState(m);
        return s && s.key === 'key_2' && s.state === 0 && s.text === '' && s.showtext === false;
      },
      'empty text when scriptPath is empty'
    );
    sendToPlugin({ cmd: 'run', ...k3 });
    const toastEmpty = await waitForEvent(
      received,
      (m) => m.cmd === 'toast' && m.msg.includes('脚本路径'),
      'toast for empty script path'
    );
    console.log(`  PASS (4b): Empty script path toast="${toastEmpty.msg}"`);

    // 4c: per-key override pointing to missing AHK executable
    received.length = 0;
    sendToPlugin({
      cmd: 'paramfromapp',
      ...k3,
      param: { scriptPath: longScript, ahkPath: missingAhk },
    });
    sendToPlugin({ cmd: 'run', ...k3 });
    const toastAhk = await waitForEvent(
      received,
      (m) => m.cmd === 'toast' && m.msg.includes('AutoHotkey 可执行文件不存在'),
      'toast for missing AHK executable'
    );
    assert(!received.some((m) => parseState(m)?.key === 'key_2' && parseState(m)?.state === 1));
    console.log(`  PASS (4c): Missing AHK override toast="${toastAhk.msg}"`);

    // Bonus Scenario 5: onClear terminates running child process
    console.log('Scenario 5 (bonus): Verify onClear terminates running script...');
    const k4 = { uuid: ACTION_UUID, key: 'key_3', actionid: 'act_clear' };
    received.length = 0;
    sendToPlugin({
      cmd: 'add',
      ...k4,
      param: { scriptPath: longScript, args: `"${clearMarker}"` },
    });
    sendToPlugin({ cmd: 'run', ...k4 });
    const clearText = await waitForFile(clearMarker);
    const clearPid = Number(clearText.match(/PID=(\d+)/)[1]);
    assert(isPidAlive(clearPid), `Expected process ${clearPid} to be alive before clear`);

    sendToPlugin({ cmd: 'clear', param: [k4] });
    await wait(500);
    assert(!isPidAlive(clearPid), `Expected process ${clearPid} to be killed on clear`);
    console.log(`  PASS: onClear terminated pid=${clearPid}`);

    console.log('\nALL VERIFICATION SCENARIOS PASSED!');
  } finally {
    if (pluginProc.exitCode === null) {
      pluginProc.kill();
      await wait(300);
    }
    wss.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
}

run().catch((err) => {
  console.error('\nVERIFICATION FAILED:', err);
  process.exit(1);
});
