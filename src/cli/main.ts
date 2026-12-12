#!/usr/bin/env node
import { createInterface } from 'node:readline';
import { run } from './run.js';

const code = await run(process.argv.slice(2), {
  out: (text) => void process.stdout.write(text),
  err: (text) => void process.stderr.write(text),
  stdin: async () => {
    const chunks: Buffer[] = [];
    for await (const c of process.stdin) chunks.push(c as Buffer);
    return Buffer.concat(chunks).toString('utf-8');
  },
  lines: () => createInterface({ input: process.stdin, crlfDelay: Infinity }),
  env: process.env,
});
process.exitCode = code;
