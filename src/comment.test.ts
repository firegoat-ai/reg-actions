import { test } from 'node:test';
import assert from 'node:assert/strict';

import { createCommentWithTarget, CreateCommentWithTargetInput, isRegActionComment } from './comment';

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
    body.startsWith(`**Visual diff:** 1 changed · 1 new · 1 deleted · 1 unchanged

#### images · changed

| before | after |
|--|--|
| <img alt="Expected" src="${baseUrl}expected/images/changed.png?raw=true" width="400"> | <img alt="Actual" src="${baseUrl}actual/images/changed.png?raw=true" width="400"> |

#### images · new

| before | after |
|--|--|
|  | <img alt="NewItem" src="${baseUrl}actual/images/new.png?raw=true" width="400"> |

#### images · deleted

| before | after |
|--|--|
| <img alt="DeleteItem" src="${baseUrl}expected/images/deleted.png?raw=true" width="400"> |  |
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
    body.includes(`#### images · changed

| before | after | diff |
|--|--|--|
| <img alt="Expected" src="${baseUrl}expected/images/changed.png?raw=true" width="260"> | <img alt="Actual" src="${baseUrl}actual/images/changed.png?raw=true" width="260"> | <img alt="Difference" src="${baseUrl}diff/images/changed.webp?raw=true" width="260"> |

#### images · new

| before | after | diff |
|--|--|--|
|  | <img alt="NewItem" src="${baseUrl}actual/images/new.png?raw=true" width="260"> |  |

#### images · deleted

| before | after | diff |
|--|--|--|
| <img alt="DeleteItem" src="${baseUrl}expected/images/deleted.png?raw=true" width="260"> |  |  |
`),
    body,
  );
});

test('raw and summarized formats keep the collapsed report', () => {
  assert.ok(createCommentWithTarget(input('raw')).includes('<summary>📝 Report</summary>'));
  assert.ok(createCommentWithTarget(input('summarized')).includes('<summary>images/changed.png</summary>'));
});

test('table format puts the run metadata in a footer below the screenshots', () => {
  const body = createCommentWithTarget(input('table'));
  const footer = body.indexOf('\n---\n');

  assert.ok(footer > body.indexOf('deleted.png'), body);
  assert.ok(
    body
      .slice(footer)
      .includes(
        '<sub>Compared [aaaaaaa](https://github.com/owner/repo/commit/aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa) with [bbbbbbb](https://github.com/owner/repo/commit/bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb) ([diff](https://github.com/owner/repo/compare/bbbbbbb..aaaaaaa)) · artifact [`reg`](https://github.com/owner/repo/actions/runs/1/artifacts/2) · pass 1 · change 1 · new 1 · delete 1</sub>',
      ),
    body,
  );
  assert.ok(!body.includes('img.shields.io'));
  assert.ok(!body.includes('ArtifactName'));
  assert.ok(isRegActionComment({ artifactName: 'reg', body }));
  assert.ok(!isRegActionComment({ artifactName: 'other', body }));
});

test('table format with no changes is the summary line and the footer', () => {
  const body = createCommentWithTarget({
    ...input('table'),
    result: { passedItems: ['images/a.png', 'images/b.png'], failedItems: [], newItems: [], deletedItems: [] },
  } as CreateCommentWithTargetInput);

  assert.ok(body.startsWith('**Visual diff:** no changes · 2 unchanged\n\n\n---\n'), body);
});

test('table format trims the screenshots, not the footer, past the size limit', () => {
  const failedItems = Array.from({ length: 2000 }, (_, i) => `images/changed-${i}.png`);
  const body = createCommentWithTarget({
    ...input('table'),
    result: { passedItems: [], failedItems, newItems: [], deletedItems: [] },
  } as CreateCommentWithTargetInput);

  assert.ok(new Blob([body]).size <= 60 * 1024);
  assert.ok(body.includes('report is omitted'));
  assert.ok(isRegActionComment({ artifactName: 'reg', body }));
});

test('stories sharing a file name keep their own path, URL and heading', () => {
  const body = createCommentWithTarget({
    ...input('table'),
    result: {
      passedItems: [],
      failedItems: ['Pages/Friction/List.png', 'Pages/Insights/List.png'],
      newItems: ['Root.png'],
      deletedItems: [],
    },
  } as CreateCommentWithTargetInput);

  assert.ok(body.includes('#### Pages/Friction · List\n'), body);
  assert.ok(body.includes('#### Pages/Insights · List\n'), body);
  assert.ok(body.includes('#### Root\n'), body);
  assert.ok(body.includes(`src="${baseUrl}expected/Pages/Friction/List.png?raw=true"`), body);
  assert.ok(body.includes(`src="${baseUrl}actual/Pages/Insights/List.png?raw=true"`), body);
});
