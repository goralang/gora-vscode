// Version 1 of the gorac --json protocol. Treat all child output as data.
// In particular, program output on stderr can contain arbitrary PASS/FAIL lines.
import { relative, resolve } from 'node:path';

export interface TestCase {
  name: string;
  file: string;
  line: number;
  column: number;
  status: 'listed' | 'passed' | 'failed' | 'timeout';
  durationMs: number | null;
  exitCode: number | null;
}

export type Trace = Map<string, Map<string, boolean>>;

function valid(condition: unknown): asserts condition {
  if (!condition) throw new Error('Invalid or unsupported gorac JSON report.');
}

function object(value: unknown): asserts value is Record<string, unknown> {
  valid(value && typeof value === 'object' && !Array.isArray(value));
}

function number(value: unknown, min = 0): asserts value is number {
  valid(typeof value === 'number' && Number.isSafeInteger(value) && value >= min);
}

function source(row: Record<string, unknown>) {
  valid(typeof row.file === 'string' && row.file.length && !row.file.includes('\0'));
  number(row.line, 1);
  number(row.column, 1);
  number(row.byteOffset);
  return { file: row.file, line: row.line, column: row.column };
}

function parse(stdout: string, exit: number) {
  let report: unknown;
  try { report = JSON.parse(stdout); } catch { throw new Error('Expected a JSON report from gorac.'); }
  object(report);
  valid(report.version === 1 && (exit === 0 || exit === 1));
  return report;
}

export function checkReport(stdout: string, exit: number) {
  const r = parse(stdout, exit);
  valid(r.ok === (exit === 0) && typeof r.error === 'string' &&
    Array.isArray(r.diagnostics) && r.diagnostics.length <= 1);
  if (r.error) throw new Error(r.error);
  if (!r.diagnostics.length) {
    valid(r.ok);
    return;
  }
  const issue: unknown = r.diagnostics[0];
  object(issue);
  const { file, line, column } = source(issue);
  const { code, message, severity, utf16Column, utf16Width } = issue;
  valid(typeof code === 'string' && /^[WE]\d+$/.test(code) && typeof message === 'string');
  valid(severity === (r.ok ? 'warning' : 'error') && code.startsWith(r.ok ? 'W' : 'E'));
  number(utf16Column);
  number(utf16Width);
  valid(utf16Width <= 2);
  return { code, file, line: line - 1, column: column - 1, message,
    utf16: [utf16Column, utf16Column + utf16Width] };
}

function traceOf(value: unknown, cwd: string) {
  const trace: Trace = new Map();
  if (value === null) return trace;
  object(value);
  object(value.files);
  let lines = 0, branches = 0, covered = 0, taken = 0;
  for (const [file, points] of Object.entries(value.files)) {
    valid(file.length && !file.includes('\0') && file.endsWith('.gr'));
    object(points);
    const values = new Map<string, boolean>();
    for (const [key, hit] of Object.entries(points)) {
      valid(/^[1-9]\d*(?:,\d+,[01])?$/.test(key) && (hit === 0 || hit === 1));
      number(Number(key.split(',')[0]), 1);
      if (key.includes(',')) { branches++; taken += hit; }
      else { lines++; covered += hit; }
      values.set(key, hit === 1);
    }
    const path = resolve(cwd, file);
    valid(!trace.has(path));
    trace.set(path, values);
  }
  object(value.lines);
  object(value.branches);
  valid(value.lines.hit === covered && value.lines.total === lines &&
    value.branches.hit === taken && value.branches.total === branches);
  return trace;
}

export function testReport(stdout: string, exit: number, file: string, cwd: string, list: boolean) {
  const r = parse(stdout, exit);
  valid(r.mode === (list ? 'list' : 'run') && Array.isArray(r.tests) && Array.isArray(r.errors));
  const errors = r.errors.map((item: unknown) => {
    object(item);
    valid(typeof item.message === 'string' && typeof item.stage === 'string');
    return `[${item.stage}] ${item.message}`;
  });
  const seen = new Set<string>();
  const tests: TestCase[] = [];
  let passed = 0, failed = 0, timeout = 0;
  for (const item of r.tests) {
    object(item);
    const location = source(item);
    valid(!relative(file, resolve(cwd, location.file)) && item.member === '' && item.root === '.');
    const { name, status, exitCode, durationMs } = item;
    valid(typeof name === 'string' && /^test_[\p{L}\p{N}_]+$/u.test(name) && !seen.has(name));
    seen.add(name);
    if (list) valid(status === 'listed' && durationMs === null && exitCode === null);
    else {
      number(durationMs);
      if (status === 'timeout') { valid(exitCode === null); timeout++; }
      else {
        if (exitCode !== null) number(exitCode);
        if (status === 'passed') { valid(exitCode === 0); passed++; }
        else { valid(status === 'failed' && (exitCode !== 0 || errors.length)); failed++; }
      }
    }
    tests.push({ ...location, name, status, durationMs, exitCode } as TestCase);
  }
  object(r.summary);
  valid(r.summary.total === tests.length && r.summary.errors === errors.length &&
    r.summary.passed === passed && r.summary.failed === failed && r.summary.timeout === timeout);
  valid(list || tests.length || errors.length);
  valid((exit === 0) === !(failed || timeout || errors.length) && (!list || r.coverage === null));
  return { tests, errors, coverage: traceOf(r.coverage, cwd) };
}

// Each test file is a separate driver invocation. Shared modules count once.
export function mergeTrace(total: Trace, next: Trace) {
  for (const [file, incoming] of next) {
    const points = total.get(file) ?? new Map<string, boolean>();
    for (const [key, hit] of incoming) points.set(key, hit || !!points.get(key));
    total.set(file, points);
  }
}

export function coverageLines(points: Map<string, boolean>) {
  const lines = new Map<number, { hit: boolean; branches: { id: string; hit: boolean }[] }>();
  for (const [key, hit] of points) {
    const [line, site, side] = key.split(',');
    const n = Number(line) - 1;
    const row = lines.get(n) ?? { hit: false, branches: [] };
    if (site === undefined) row.hit = hit;
    else row.branches.push({ id: site + '/' + side, hit });
    lines.set(n, row);
  }
  return [...lines.entries()].sort(([a], [b]) => a - b);
}
