import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {userInfo, homedir} from 'node:os';
import {operations} from '../operations.mjs';
import {NativeChatError} from './rpc.mjs';
const run = promisify(execFile);
export const desktopUnit = 'codex-chatgpt-desktop.service';

/** One native desktop per existing Unix member, managed by that user's bus. */
export async function ensureDesktopRuntime({execute = run, user = userInfo(), home = homedir()} = {}) {
  if (user.uid === 0 || home !== user.homedir) throw new NativeChatError('wrong_native_home', 'Native member identity unavailable.');
  const env = {
    ...process.env, XDG_RUNTIME_DIR: '/run/user/' + user.uid,
    DBUS_SESSION_BUS_ADDRESS: 'unix:path=/run/user/' + user.uid + '/bus'
  };
  try {
    await execute('/usr/bin/systemctl', ['--user', 'start', desktopUnit], {
      env, timeout: operations.nativeReadTimeoutMs, maxBuffer: 16384
    });
  } catch {
    throw new NativeChatError('desktop_runtime_unavailable', 'The owner-local Atlas desktop service is unavailable.');
  }
}
