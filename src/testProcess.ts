import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { testReport } from './reports';

export interface TestOptions {
  list?: boolean;
  names?: readonly string[];
  coverage?: boolean;
  timeout?: number;
  zh?: boolean;
}

export function argumentsFor(file: string, options: TestOptions) {
  const args = [options.zh ? '--lang=zh' : '--lang=en', 'test', file, '--json'];
  if (options.list) return [...args, '--list'];
  for (const name of options.names ?? []) args.push('--exact', name);
  if (options.coverage) args.push('--cover');
  const limit = options.timeout ?? 0;
  if (!Number.isSafeInteger(limit) || limit < 0 || limit > 86_400_000) throw new Error('Invalid gora.testTimeout');
  if (limit) args.push('--timeout', String(limit));
  return args;
}

// A test may have a running child even after its compiler driver exits.
// Only signal the process group created for this invocation.
function stopTree(pid: number) {
  if (process.platform === 'win32') {
    const kill = spawn(join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'),
      ['/PID', String(pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' });
    kill.on('error', () => { try { process.kill(pid); } catch { /* already exited */ } });
  } else {
    try { process.kill(-pid, 'SIGTERM'); } catch { return; }
    return setTimeout(() => {
      try { process.kill(-pid, 'SIGKILL'); } catch { /* already exited */ }
    }, 1000);
  }
}

export function runDriver(compiler: string, cwd: string, args: string[], signal: AbortSignal, listing: boolean) {
  return new Promise<{ stdout: string; log: string; code: number }>((resolve, reject) => {
    signal.throwIfAborted();
    const child = spawn(compiler, args, {
      cwd, shell: false, windowsHide: true, detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe']
    });
    let error: Error | undefined;
    let force: NodeJS.Timeout | undefined;
    function stop(reason: Error) {
      if (error) return;
      error = reason;
      if (child.pid) force = stopTree(child.pid);
    }
    const cancel = () => stop(new Error('Cancelled'));
    signal.addEventListener('abort', cancel, { once: true });
    const timer = listing ? setTimeout(() => stop(new Error('gorac test --list timed out.')), 30_000) : undefined;
    // A version 1 report is at most 16 MiB plus its line terminator.
    // Drain stderr even after reaching the log limit to avoid blocking a noisy test.
    const chunks: Buffer[] = [];
    let size = 0, log = '', clipped = false;
    child.stdout.on('data', (chunk: Buffer) => {
      size += chunk.length;
      if (size > 16 * 1024 * 1024 + 2) stop(new Error('gorac test report is too large.'));
      else chunks.push(chunk);
    });
    child.stderr.setEncoding('utf8').on('data', (chunk: string) => {
      if (clipped) return;
      log += chunk;
      if (log.length > 128 * 1024) {
        log = log.slice(0, 128 * 1024) + '\n[Gora: output truncated]\n';
        clipped = true;
      }
    });
    child.on('error', e => { error ??= e; });
    child.on('close', code => {
      clearTimeout(timer);
      clearTimeout(force);
      signal.removeEventListener('abort', cancel);
      if (error) reject(error);
      else if (code !== 0 && code !== 1) reject(new Error(log.trim() || `gorac test exited (${code})`));
      else resolve({ stdout: Buffer.concat(chunks).toString(), log, code });
    });
  });
}

export async function testFile(compiler: string, cwd: string, file: string, options: TestOptions, signal: AbortSignal) {
  const { stdout, code, log } = await runDriver(compiler, cwd, argumentsFor(file, options), signal, !!options.list);
  signal.throwIfAborted();
  const report = testReport(stdout, code, file, cwd, !!options.list);
  return { ...report, log };
}
