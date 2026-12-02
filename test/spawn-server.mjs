// Starts server.mjs for a test on a port the system picks (PORT=0) and reads it from the start line.
// Choosing a free port first and handing it over is a race: while one server is still starting, another
// test file can be given the same port, so one server fails with EADDRINUSE, and a test may even talk to
// the other test's server.
import { spawn } from 'node:child_process';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

export async function startServer(env, { preload, timeout = 30000 } = {}) {
  const args = [...(preload ? ['--import', preload] : []), path.join(root, 'server.mjs')];
  const child = spawn(process.execPath, args, { env: { ...process.env, ...env, PORT: '0' }, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = '';
  const exited = new Promise((resolve) => child.once('exit', (code, signal) => resolve({ code, signal })));
  try {
    const port = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`server did not start within ${timeout} ms:\n${out}`)), timeout);
      const read = (d) => {
        out += d;
        const m = /listening on port (\d+)/.exec(out);
        if (m) { clearTimeout(timer); resolve(Number(m[1])); }
      };
      child.stdout.on('data', read);
      child.stderr.on('data', read);
      exited.then(({ code, signal }) => { clearTimeout(timer); reject(new Error(`server exited (${code ?? signal}) before listening:\n${out}`)); });
    });
    // stop() waits for the exit: the server saves its data on SIGTERM (#171)
    const stop = (signal = 'SIGTERM') => { if (child.exitCode === null && child.signalCode === null) child.kill(signal); return exited; };
    return { child, port, base: `http://127.0.0.1:${port}`, exited, stop, output: () => out };
  } catch (e) {
    child.kill('SIGKILL');
    throw e;
  }
}
