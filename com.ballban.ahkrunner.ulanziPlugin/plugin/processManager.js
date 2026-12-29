import { spawn, execFile, spawnSync } from 'child_process';
import fs from 'fs';
import path from 'path';
import { parseArgs } from './argsParser.js';

export const DEFAULT_AHK_PATH = 'C:\\Program Files\\AutoHotkey\\v2\\AutoHotkey64.exe';
const TASKKILL_FALLBACK_DELAY_MS = 500;

function isExistingFile(filePath) {
  try {
    return fs.statSync(filePath).isFile();
  } catch {
    return false;
  }
}

function runTaskkillAsync(pid, onDone) {
  execFile('taskkill', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, (err) => {
    if (onDone) onDone(err);
  });
}

function runTaskkillSync(pid) {
  try {
    spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], {
      windowsHide: true,
      stdio: 'ignore',
    });
  } catch {
    // Process may already be gone.
  }
}

export class ProcessManager {
  /**
   * @param {object} options
   * @param {(context: string, isRunning: boolean) => void} options.onStateChange
   * @param {(message: string, context?: string) => void} options.onError
   * @param {(message: string, level?: string) => void} [options.onLog]
   */
  constructor({ onStateChange, onError, onLog }) {
    /** @type {Map<string, { child: import('child_process').ChildProcess, pid: number|undefined, token: number, stopping: boolean, fallbackTimer: NodeJS.Timeout|null }>} */
    this.processes = new Map();
    this.nextToken = 1;
    this.onStateChange = onStateChange;
    this.onError = onError;
    this.onLog = onLog || (() => {});
  }

  /**
   * @param {string} context
   * @returns {boolean}
   */
  isRunning(context) {
    return this.processes.has(context);
  }

  /**
   * @param {string} context
   * @param {object} settings
   * @param {string} globalDefaultAhkPath
   */
  toggle(context, settings = {}, globalDefaultAhkPath = '') {
    if (this.processes.has(context)) {
      this.stop(context);
      return;
    }
    this.start(context, settings, globalDefaultAhkPath);
  }

  /**
   * Resolve effective AutoHotkey executable path.
   * Priority: per-key ahkPath -> global defaultAhkPath -> built-in default.
   * @param {object} settings
   * @param {string} globalDefaultAhkPath
   * @returns {string}
   */
  resolveAhkPath(settings = {}, globalDefaultAhkPath = '') {
    const keyPath = typeof settings.ahkPath === 'string' ? settings.ahkPath.trim() : '';
    if (keyPath) return keyPath;

    const globalPath = typeof globalDefaultAhkPath === 'string' ? globalDefaultAhkPath.trim() : '';
    if (globalPath) return globalPath;

    return DEFAULT_AHK_PATH;
  }

  /**
   * @param {string} context
   * @param {object} settings
   * @param {string} globalDefaultAhkPath
   * @returns {boolean}
   */
  start(context, settings = {}, globalDefaultAhkPath = '') {
    if (this.processes.has(context)) {
      return false;
    }

    const scriptPath = typeof settings.scriptPath === 'string' ? settings.scriptPath.trim() : '';
    if (!scriptPath) {
      this.onError('请先在右侧面板配置 .ahk 脚本路径', context);
      this.onStateChange(context, false);
      return false;
    }

    if (!isExistingFile(scriptPath)) {
      this.onError(`脚本文件不存在: ${scriptPath}`, context);
      this.onStateChange(context, false);
      return false;
    }

    const ahkPath = this.resolveAhkPath(settings, globalDefaultAhkPath);
    if (!isExistingFile(ahkPath)) {
      this.onError(`AutoHotkey 可执行文件不存在: ${ahkPath}`, context);
      this.onStateChange(context, false);
      return false;
    }

    const extraArgs = parseArgs(settings.args || '');
    const spawnArgs = [scriptPath, ...extraArgs];
    const token = this.nextToken++;

    let child;
    try {
      child = spawn(ahkPath, spawnArgs, {
        windowsHide: true,
        stdio: 'ignore',
        cwd: path.dirname(scriptPath),
      });
    } catch (err) {
      this.onError(`启动失败: ${err.message}`, context);
      this.onStateChange(context, false);
      return false;
    }

    const entry = {
      child,
      pid: child.pid,
      token,
      stopping: false,
      fallbackTimer: null,
    };

    this.processes.set(context, entry);
    this.onLog(`Started AHK process (pid=${child.pid}) for ${context}: ${ahkPath} ${spawnArgs.join(' ')}`, 'info');
    this.onStateChange(context, true);

    const cleanupIfCurrent = (reason) => {
      const current = this.processes.get(context);
      if (!current || current.token !== token) {
        return false;
      }
      if (current.fallbackTimer) {
        clearTimeout(current.fallbackTimer);
        current.fallbackTimer = null;
      }
      this.processes.delete(context);
      this.onLog(`AHK process exited (pid=${entry.pid}, ${reason}) for ${context}`, 'info');
      this.onStateChange(context, false);
      return true;
    };

    child.once('error', (err) => {
      const cleaned = cleanupIfCurrent(`error: ${err.message}`);
      if (cleaned) {
        this.onError(`启动或运行脚本失败: ${err.message}`, context);
      }
    });

    child.once('exit', (code, signal) => {
      cleanupIfCurrent(`code=${code}, signal=${signal}`);
    });

    return true;
  }

  /**
   * Stop the child process associated with the given key context.
   * Calls child.kill() first and falls back to taskkill /PID <pid> /T /F if needed.
   * @param {string} context
   */
  stop(context) {
    const entry = this.processes.get(context);
    if (!entry || entry.stopping) {
      return;
    }

    entry.stopping = true;
    const { child, pid, token } = entry;
    this.onLog(`Stopping AHK process (pid=${pid}) for ${context}`, 'info');

    let killSucceeded = false;
    try {
      killSucceeded = child.kill();
    } catch (err) {
      this.onLog(`child.kill() failed (pid=${pid}): ${err.message}`, 'warn');
    }

    if (!pid || process.platform !== 'win32') {
      return;
    }

    if (!killSucceeded) {
      runTaskkillAsync(pid);
      return;
    }

    entry.fallbackTimer = setTimeout(() => {
      const current = this.processes.get(context);
      if (!current || current.token !== token) {
        return;
      }
      if (child.exitCode === null && child.signalCode === null) {
        this.onLog(`Process pid=${pid} still alive after kill(); invoking taskkill fallback`, 'warn');
        runTaskkillAsync(pid);
      }
    }, TASKKILL_FALLBACK_DELAY_MS);

    if (typeof entry.fallbackTimer.unref === 'function') {
      entry.fallbackTimer.unref();
    }
  }

  /**
   * Synchronously stop all tracked child processes during plugin shutdown.
   */
  stopAll() {
    for (const [context, entry] of this.processes.entries()) {
      if (entry.fallbackTimer) {
        clearTimeout(entry.fallbackTimer);
        entry.fallbackTimer = null;
      }
      const { child, pid } = entry;
      if (child.exitCode !== null || child.signalCode !== null) {
        this.processes.delete(context);
        continue;
      }
      this.onLog(`Shutdown: terminating AHK process (pid=${pid}) for ${context}`, 'info');
      let killed = false;
      try {
        killed = child.kill();
      } catch {
        killed = false;
      }
      if ((!killed || (child.exitCode === null && child.signalCode === null)) && pid && process.platform === 'win32') {
        runTaskkillSync(pid);
      }
      this.processes.delete(context);
    }
  }
}
