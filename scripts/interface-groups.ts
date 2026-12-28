/**
 * Keep shared/interface-groups.json in step with the files it names.
 *
 *   node scripts/interface-groups.ts --check   compare, change nothing
 *   node scripts/interface-groups.ts           rewrite the hashes
 *
 * After a group is approved, a change to one of its files fails the check until
 * someone rewrites the hash, which makes the change visible in review.
 */
import { createHash } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const path = `${root}shared/interface-groups.json`;
export interface Manifest {
  schema: string;
  groups: Record<
    string,
    {
      status: string;
      description: string;
      /** Group B only: no live fee waiver before every requirement is met. */
      liveWaiversEnabled?: boolean;
      waiverRequirements?: { id: string; owner: string; requirement: string; met: boolean }[];
      files: Record<string, string>;
    }
  >;
}

const manifest = JSON.parse(readFileSync(path, 'utf8')) as Manifest;
let stale = 0;
for (const [name, group] of Object.entries(manifest.groups)) {
  for (const file of Object.keys(group.files)) {
    const hash = createHash('sha256').update(readFileSync(root + file)).digest('hex');
    if (group.files[file] === hash) continue;
    stale += 1;
    console.error(`CHANGED group ${name}: ${file}`);
    group.files[file] = hash;
  }
}
if (process.argv.includes('--check')) {
  if (stale > 0) process.exitCode = 1;
  else console.log('interface groups: every file matches its recorded hash');
} else {
  writeFileSync(path, `${JSON.stringify(manifest, null, 2)}\n`);
  console.log(`interface groups: ${stale} hashes rewritten`);
}
