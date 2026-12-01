import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createCommentWithTarget, CreateCommentWithTargetInput } from './comment';

const baseUrl = 'https://github.com/owner/repo/blob/reg_actions/20240101_1_reg/';

const input = (
  commentReportFormat: CreateCommentWithTargetInput['commentReportFormat'],
  commentReportDiff = false,
): CreateCommentWithTargetInput =>
  ({
    event: { repository: { full_name: 'owner/repo' } },
    runId: 1,
    sha: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    regBranch: 'reg_actions',
    artifactName: 'reg',
    targetRun: { head_sha: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
    result: {
      passedItems: ['images/passed.png'],
      failedItems: ['images/changed.png'],
      newItems: ['images/new.png'],
      deletedItems: ['images/deleted.png'],
    },
    date: '20240101',
    customReportPage: null,
    disableBranch: false,
    commentReportFormat,
    commentReportDiff,
    artifactId: 2,
  }) as CreateCommentWithTargetInput;

test('table format renders a heading and a before | after table per changed, new and deleted item', () => {
  const body = createCommentWithTarget(input('table'));

  assert.ok(
    body.includes(`### 📝 Report

#### \`changed.png\`

| before | after |
|--|--|
| ![Expected](${baseUrl}expected/changed.png?raw=true) | ![Actual](${baseUrl}actual/changed.png?raw=true) |

#### \`new.png\`

| before | after |
|--|--|
|  | ![NewItem](${baseUrl}actual/new.png?raw=true) |

#### \`deleted.png\`

| before | after |
|--|--|
| ![DeleteItem](${baseUrl}expected/deleted.png?raw=true) |  |
`),
    body,
  );
  assert.ok(!body.includes('passed.png'));
  assert.ok(!body.includes('diff/'));
  assert.ok(!body.includes('<details>'));
});

test('table format with comment-report-diff adds a diff column', () => {
  const body = createCommentWithTarget(input('table', true));

  assert.ok(
    body.includes(`#### \`changed.png\`

| before | after | diff |
|--|--|--|
| ![Expected](${baseUrl}expected/changed.png?raw=true) | ![Actual](${baseUrl}actual/changed.png?raw=true) | ![Difference](${baseUrl}diff/changed.webp?raw=true) |

#### \`new.png\`

| before | after | diff |
|--|--|--|
|  | ![NewItem](${baseUrl}actual/new.png?raw=true) |  |

#### \`deleted.png\`

| before | after | diff |
|--|--|--|
| ![DeleteItem](${baseUrl}expected/deleted.png?raw=true) |  |  |
`),
    body,
  );
});

test('raw and summarized formats keep the collapsed report', () => {
  assert.ok(createCommentWithTarget(input('raw')).includes('<summary>📝 Report</summary>'));
  assert.ok(createCommentWithTarget(input('summarized')).includes('<summary>changed.png</summary>'));
});
