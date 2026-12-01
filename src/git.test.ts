import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'child_process';
import { mkdtempSync, writeFileSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

import { add, commit, hasStagedChanges } from './git';

test('hasStagedChanges is false when re-adding the same files, true when a file changes', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'reg-git-'));
  const git = (...args: string[]) => execFileSync('git', args, { cwd });
  git('init', '-q');
  git('config', 'user.name', 'test');
  git('config', 'user.email', 'test@example.com');
  writeFileSync(join(cwd, 'a.png'), 'one');
  await add({ cwd, silent: true });
  assert.equal(await hasStagedChanges({ cwd, silent: true }), true);
  await commit('first', { cwd, silent: true });

  writeFileSync(join(cwd, 'a.png'), 'one');
  await add({ cwd, silent: true });
  assert.equal(await hasStagedChanges({ cwd, silent: true }), false);

  writeFileSync(join(cwd, 'a.png'), 'two');
  await add({ cwd, silent: true });
  assert.equal(await hasStagedChanges({ cwd, silent: true }), true);
});
