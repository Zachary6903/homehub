import fs from 'node:fs';
import path from 'node:path';
import { Writable } from 'node:stream';
import { config } from '../config.js';

/** Keeps the most recent log lines in memory for the admin UI and writes a small rotating log file. */
const MAX_LINES = 600;
const MAX_FILE = 1_000_000;
const lines: string[] = [];
const file = path.join(config.logsDir, 'homehub.log');

function rotate() {
  try {
    const st = fs.statSync(file);
    if (st.size < MAX_FILE) return;
    for (let i = 2; i >= 1; i--) {
      const a = `${file}.${i}`;
      if (fs.existsSync(a)) fs.renameSync(a, `${file}.${i + 1}`);
    }
    fs.renameSync(file, `${file}.1`);
    if (fs.existsSync(`${file}.3`)) fs.rmSync(`${file}.3`);
  } catch { /* file does not exist yet */ }
}

let writes = 0;
export const logStream = new Writable({
  write(chunk, _enc, cb) {
    const s = chunk.toString();
    process.stdout.write(s);
    for (const l of s.split('\n')) if (l.trim()) lines.push(l);
    if (lines.length > MAX_LINES) lines.splice(0, lines.length - MAX_LINES);
    try {
      if (++writes % 50 === 0) rotate();
      fs.appendFileSync(file, s);
    } catch { /* ignore disk errors for logging */ }
    cb();
  },
});

export function recentLogs(limit = 300): unknown[] {
  return lines.slice(-limit).map((l) => {
    try { return JSON.parse(l); } catch { return { msg: l }; }
  });
}
