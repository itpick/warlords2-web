// deploy/version.sh: the date and the day's release number, from the release tags.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { expect, test } from 'vitest';

test('counts the day from 00 and keeps the number of an already released commit', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ver-')), script = resolve('deploy/version.sh');
  const env = { ...process.env, GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@t', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@t' };
  const git = (...a: string[]) => execFileSync('git', a, { cwd: dir, env, stdio: 'pipe' });
  const version = () => execFileSync(script, ['12-29-26'], { cwd: dir, env }).toString().trim();
  try {
    git('init', '-q'); git('commit', '-qm', '1', '--allow-empty');
    expect(version()).toBe('12-29-26-00');
    git('tag', 'v12-29-26-00');
    expect(version()).toBe('12-29-26-00');
    git('commit', '-qm', '2', '--allow-empty');
    expect(version()).toBe('12-29-26-01');
    for (const t of ['v12-29-26-08', 'v12-28-26-30']) git('tag', t, 'HEAD~1');
    expect(version()).toBe('12-29-26-09');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
