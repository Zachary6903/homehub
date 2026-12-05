import fs from 'node:fs';

/** Remove the throwaway data folder created for the run (best effort: Windows may still hold the DB open). */
export default async function teardown() {
  const dir = process.env.HOMEHUB_E2E_ROOT;
  if (!dir || !dir.includes('homehub-e2e-')) return;
  for (let i = 0; i < 5; i++) {
    try { fs.rmSync(dir, { recursive: true, force: true }); return; } catch { await new Promise((r) => setTimeout(r, 500)); }
  }
}
