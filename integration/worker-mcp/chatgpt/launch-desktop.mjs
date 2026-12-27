#!/usr/bin/env node
import {spawn} from 'node:child_process';
import {mkdir, stat} from 'node:fs/promises';
import {join} from 'node:path';
import {userInfo, homedir} from 'node:os';
import {ownedSocket} from './rpc.mjs';

const user = userInfo();
if (user.uid === 0 || homedir() !== user.homedir) throw Error('Run as the existing native member.');
const socket = join(user.homedir, '.codex/app-server-control/app-server-control.sock');
await ownedSocket(socket);
const binary = process.env.CODEX_CHATGPT_DESKTOP_BINARY ?? '/srv/codex/native-desktop/current/ChatGPT';
if (!binary.startsWith('/') || !(await stat(binary)).isFile()) throw Error('Native desktop package unavailable.');
const profile = join(user.homedir, '.local/state/codex-chatgpt-desktop');
await mkdir(profile, {recursive: true, mode: 0o700});
const child = spawn('/usr/bin/xvfb-run', [
  '--auto-servernum', '--server-args=-screen 0 1280x720x24 -nolisten tcp',
  binary, '--disable-gpu', '--user-data-dir=' + profile
], {
  stdio: 'inherit',
  env: {...process.env, CODEX_APP_SERVER_WS_URL: 'ws+unix://localhost' + socket + ':/rpc'}
});
for (const signal of ['SIGTERM', 'SIGINT']) process.on(signal, () => child.kill(signal));
child.once('error', () => { process.exitCode = 1; });
child.once('exit', (code, signal) => { process.exitCode = code ?? (signal ? 1 : 0); });
