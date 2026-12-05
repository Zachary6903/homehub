import { db, now } from '../db.js';
export function logActivity(kind: string, message: string, memberId: number | null = null) {
  db().prepare('INSERT INTO activity (ts, member_id, kind, message) VALUES (?, ?, ?, ?)').run(now(), memberId, kind, message.slice(0, 300));
}
