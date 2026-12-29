/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument */
// What v1 and the Python scripts answered, recorded per test file (frozen/*.json.gz) at khe-house3d's last commit
// that had them, so the parity tests keep their reference after both left. Each test's answers are kept in the order
// it asked for them, so a frozen test must ask the same questions in the same order; a new question has no answer.
// Beside each store, <store>.questions.json.gz keys each test's questions: a byte of each question's hash, which names
// a changed question, and a hash of all of them, checked at the test's last answer, which catches one whose byte
// happens to agree; a test must ask all its questions. FROZEN_QUESTIONS=record npx vitest run adds the keys of a test
// the file lacks, from a run in which it passed and asked all its questions; one the file has is checked, never recorded
// anew.
import { createHash, type Hash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { relative } from 'node:path';
import { gunzipSync, gzipSync } from 'node:zlib';
import { afterAll, afterEach, expect } from 'vitest';
import { ROOT } from './helpers.js';

type Store = Record<string, unknown[]>;
/** Per test: two hex digits of each question's hash, in order, and the hash of all the questions' hashes. */
export type Questions = Record<string, { keys: string; all: string }>;
const stores = new Map<string, Store>();
const questions = new Map<string, Questions>();
const counters = new Map<string, number>();
const chains = new Map<string, Hash>();
// the tests a recording run keys, by file and name
const fresh = new Set<string>();
const RECORD = process.env.FROZEN_QUESTIONS === 'record';

const esc = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
let places: { re: RegExp; marks: string[] } | undefined;
// a folder made in the temp dir and the checkout, with or without its last slash, which change between machines and
// runs, with the path after them in /; the temp folder first, as it may lie in the checkout. The marks are the two as
// they read in JSON, so a question without either skips the slower pass. Made on first use: helpers.ts, which holds
// ROOT, imports this file.
function placesOf(): { re: RegExp; marks: string[] } {
  const root = ROOT.replace(/[\\/]$/, '');
  return (places ??= {
    re: new RegExp(`(?:(${esc(tmpdir())}[\\\\/][^\\\\/\\s"'\`]+)|${esc(root)})([^\\s"'\`]*)`, 'g'),
    marks: [tmpdir(), root].map((m) => JSON.stringify(m).slice(1, -1)),
  });
}

/** A question's hash, of its JSON with the checkout as <ROOT> and a temp folder as <TMP>. */
export function questionKey(question: unknown): string {
  const { re, marks } = placesOf();
  let json = JSON.stringify(question);
  if (json && marks.some((m) => json?.includes(m))) {
    json = JSON.stringify(question, (_key, v: unknown) =>
      typeof v === 'string' ? v.replace(re, (_m, tmp: string | undefined, rest: string) => (tmp ? '<TMP>' : '<ROOT>') + rest.replaceAll('\\', '/')) : v,
    );
  }
  return createHash('sha256').update(json ?? 'undefined').digest('hex');
}

/**
 * Answer #i of a test, when the question asked is the one recorded for it; chain holds the hashes of the questions the
 * test asked before, and takes this one's.
 */
export function answerOf(answers: unknown[], recorded: Questions[string] | undefined, chain: Hash, i: number, question: unknown, where: string): unknown {
  if (i >= answers.length) throw new Error(`no frozen answer #${i} for ${where}: the test asks something it did not ask when v1 and Python were here`);
  if (!recorded) throw new Error(`no frozen questions for ${where}: FROZEN_QUESTIONS=record npx vitest run records them from a passing run`);
  if (2 * i >= recorded.keys.length) throw new Error(`question #${i} of ${where} was not asked when its questions were recorded`);
  const key = questionKey(question);
  chain.update(key);
  if (recorded.keys.slice(2 * i, 2 * i + 2) !== key.slice(0, 2)) {
    throw new Error(`frozen answer #${i} for ${where} was given to another question; the test now asks ${JSON.stringify(question)?.slice(0, 200)}`);
  }
  if (2 * (i + 1) === recorded.keys.length && chain.copy().digest('hex').slice(0, 16) !== recorded.all) {
    throw new Error(`the questions of ${where} are not the ones its answers were given to: one of its ${i + 1} questions changed`);
  }
  return answers[i];
}

function fileOf(): string {
  const test = expect.getState().testPath;
  if (!test) throw new Error('frozen values are read from a test file');
  return `${ROOT}src/core/__tests__/frozen/${relative(ROOT, test).replaceAll('\\', '/').replace(/^src\//, '').replace(/\.test\.ts$/, '').replaceAll('/', '.')}.json.gz`;
}

function storeOf(file: string): Store {
  let s = stores.get(file);
  if (!s) {
    s = existsSync(file) ? (JSON.parse(gunzipSync(readFileSync(file)).toString('utf-8'), revive) as Store) : {};
    stores.set(file, s);
  }
  return s;
}

// the checkout's path, kept as <ROOT>/, and a function v1 returned ({ $f: 1 }), whose each call is the next frozen answer
function revive(_key: string, v: any): unknown {
  if (typeof v === 'string' && v.includes('<ROOT>/')) return v.replaceAll('<ROOT>/', ROOT);
  if (v && typeof v === 'object' && !Array.isArray(v) && v.$f === 1 && Object.keys(v).length === 1) return (...args: unknown[]) => frozen(['$f', args]);
  return v;
}

const questionsFile = (file: string): string => file.replace(/\.json\.gz$/, '.questions.json.gz');

function questionsOf(file: string): Questions {
  let q = questions.get(file);
  if (!q) {
    const f = questionsFile(file);
    q = existsSync(f) ? (JSON.parse(gunzipSync(readFileSync(f)).toString('utf-8')) as Questions) : {};
    questions.set(file, q);
  }
  return q;
}

// a test, and a file's top level, asks all the questions it was answered
function askedAll(file: string, name: string): void {
  const asked = counters.get(`${file}\0${name}`) ?? 0, all = storeOf(file)[name]?.length ?? 0;
  if (asked < all) throw new Error(`"${name}" in ${relative(ROOT, file)} asks ${asked} of the ${all} questions it was answered`);
}

// a recording run keeps the keys of a test once it passed and asked all its questions
function keep(file: string, name: string): void {
  const ck = `${file}\0${name}`;
  if (!fresh.delete(ck)) return;
  (questionsOf(file)[name] as Questions[string]).all = (chains.get(ck) as Hash).digest('hex').slice(0, 16);
  kept.add(file);
}
const kept = new Set<string>();

afterEach((ctx) => {
  const { testPath, currentTestName: name = '' } = expect.getState();
  if (!testPath) return;
  const file = fileOf(), ck = `${file}\0${name}`;
  try {
    if (ctx.task.result?.state !== 'pass') return;
    askedAll(file, name);
    keep(file, name);
  } finally {
    // a test retried, skipped or failed starts its questions again, and a recording run keeps none of them
    if (fresh.delete(ck)) delete questionsOf(file)[name];
    counters.delete(ck);
    chains.delete(ck);
  }
});

afterAll(() => {
  if (!expect.getState().testPath) return;
  const file = fileOf();
  askedAll(file, '');
  keep(file, '');
  if (!RECORD || !kept.has(file)) return;
  // a recording run writes the file's questions, without those of a test it no longer answers
  const q = questionsOf(file), store = storeOf(file);
  for (const name of Object.keys(q)) if (!store[name]) delete q[name];
  writeFileSync(questionsFile(file), gzipSync(JSON.stringify(q, null, 1) + '\n', { level: 9 }));
});

/** The next frozen answer of the running test (or of the file's top level), to the question it asks. */
export function frozen<T>(question: unknown): T {
  const file = fileOf();
  const store = storeOf(file);
  const name = expect.getState().currentTestName ?? '';
  const ck = `${file}\0${name}`;
  const i = counters.get(ck) ?? 0;
  counters.set(ck, i + 1);
  let chain = chains.get(ck);
  if (!chain) chains.set(ck, (chain = createHash('sha256')));
  const where = `"${name}" in ${relative(ROOT, file)}`;
  const answers = store[name] ?? [];
  const q = questionsOf(file);
  if (RECORD && i < answers.length && (fresh.has(ck) || !q[name])) {
    fresh.add(ck);
    const key = questionKey(question);
    chain.update(key);
    (q[name] ??= { keys: '', all: '' }).keys += key.slice(0, 2);
    return answers[i] as T;
  }
  return answerOf(answers, q[name], chain, i, question, where) as T;
}

type Fn = (...args: any[]) => any;

/** A v1 module (house3d/ until 0.2.0), named as the questions to it are, whose every function call is the next frozen answer. */
export function frozenModule(module: string): Record<string, Fn> {
  // not a thenable, so a caller that awaits it gets the proxy itself
  return new Proxy({} as Record<string, Fn>, { get: (_t, name) => (typeof name !== 'string' || name === 'then' ? undefined : (...args: unknown[]) => frozen([module, name, args])) });
}
