/**
 * Maintenance commands, run inside the container (or with the same HOMEHUB_* environment) while HomeHub is stopped:
 *
 *   node server/dist/cli.js list-admins
 *   node server/dist/cli.js reset-password "<member name>"     (reads the new password from standard input)
 *
 * The password is read from stdin so it never appears in shell history or the process list.
 */
import readline from 'node:readline';
import { db } from './db.js';
import { hashPassword } from './lib/crypto.js';

async function readLine(prompt: string): Promise<string> {
  const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: false });
  process.stdout.write(prompt);
  for await (const line of rl) { rl.close(); return line; }
  return '';
}

async function main() {
  const [cmd, arg] = process.argv.slice(2);
  if (cmd === 'list-admins') {
    for (const m of db().prepare("SELECT id, name FROM members WHERE role = 'admin' AND archived = 0").all() as { id: number; name: string }[]) {
      console.log(`${m.id}\t${m.name}`);
    }
    return;
  }
  if (cmd === 'reset-password') {
    if (!arg) throw new Error('Usage: cli.js reset-password "<member name>"');
    const m = db().prepare("SELECT id, role FROM members WHERE name = ? AND archived = 0 AND role != 'child'").get(arg) as { id: number } | undefined;
    if (!m) throw new Error(`No adult or admin named "${arg}". Try: cli.js list-admins`);
    const pw = (await readLine('New password (8+ characters): ')).trim();
    if (pw.length < 8) throw new Error('Password must be at least 8 characters');
    db().prepare('UPDATE members SET password_hash = ? WHERE id = ?').run(hashPassword(pw), m.id);
    db().prepare('DELETE FROM sessions WHERE member_id = ?').run(m.id);
    console.log('\nPassword updated. Existing sign-ins for this person were ended.');
    return;
  }
  console.log('Commands: list-admins | reset-password "<member name>"');
}

main().catch((e) => { console.error((e as Error).message); process.exit(1); });
