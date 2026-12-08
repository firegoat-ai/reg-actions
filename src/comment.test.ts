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
    diffSizes: { 'images/changed.png': { pixels: 40, total: 1000, regions: 2 } },
    artifactId: 2,
  }) as CreateCommentWithTargetInput;

test('table format renders a heading and a before | after table per changed, new and deleted item', () => {
  const body = createCommentWithTarget(input('table'));

  assert.ok(
    body.startsWith(`**Visual diff:** 1 changed · 1 new · 1 deleted · 1 unchanged

#### images · changed · 2 changed areas (40 px)

| before | after |
|--|--|
| <img alt="Expected" src="${baseUrl}expected/images/changed.png?raw=true" width="400"> | <img alt="Actual" src="${baseUrl}actual/images/changed.png?raw=true" width="400"> |

#### images · new · new

| before | after |
|--|--|
|  | <img alt="NewItem" src="${baseUrl}actual/images/new.png?raw=true" width="400"> |

#### images · deleted · deleted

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
    body.includes(`#### images · changed · 2 changed areas (40 px)

| before | after | diff |
|--|--|--|
| <img alt="Expected" src="${baseUrl}expected/images/changed.png?raw=true" width="260"> | <img alt="Actual" src="${baseUrl}actual/images/changed.png?raw=true" width="260"> | <img alt="Difference" src="${baseUrl}diff/images/changed.webp?raw=true" width="260"> |

#### images · new · new

| before | after | diff |
|--|--|--|
|  | <img alt="NewItem" src="${baseUrl}actual/images/new.png?raw=true" width="260"> |  |

#### images · deleted · deleted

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
  const diffSizes = Object.fromEntries(failedItems.map((item, i) => [item, { pixels: i + 1, total: 10000 }]));
  const body = createCommentWithTarget({
    ...input('table'),
    result: { passedItems: [], failedItems, newItems: [], deletedItems: [] },
    diffSizes,
  } as CreateCommentWithTargetInput);

  assert.ok(new Blob([body]).size <= 60 * 1024);
  assert.match(body, /⚠️ \d+ more items omitted/);
  assert.ok(body.includes('#### images · changed-1999 ·'), 'largest diff kept');
  assert.ok(!body.includes('changed-0.png'), 'smallest diff dropped');
  assert.equal(body.split('<details>').length, body.split('</details>').length, 'no unclosed <details>');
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

  assert.ok(body.includes('#### Pages/Friction · List · diff size not measured\n'), body);
  assert.ok(body.includes('#### Pages/Insights · List · diff size not measured\n'), body);
  assert.ok(body.includes('#### Root · new\n'), body);
  assert.ok(body.includes(`src="${baseUrl}expected/Pages/Friction/List.png?raw=true"`), body);
  assert.ok(body.includes(`src="${baseUrl}actual/Pages/Insights/List.png?raw=true"`), body);
});

test('table format opens the largest story and collapses the rest, largest story first', () => {
  const body = createCommentWithTarget({
    ...input('table'),
    result: {
      passedItems: [],
      failedItems: ['A/small_1280x800.png', 'A/big_1280x800.png', 'A/mid_1280x800.png', 'A/n0_390x844.png'],
      newItems: ['A/n1.png', 'A/n2.png'],
      deletedItems: ['A/d1.png'],
    },
    diffSizes: {
      'A/small_1280x800.png': { pixels: 10, total: 100000, regions: 1 },
      'A/big_1280x800.png': { pixels: 3200, total: 100000, regions: 1 },
      'A/mid_1280x800.png': { pixels: 1240, total: 100000, regions: 3 },
      'A/n0_390x844.png': { pixels: 5, total: 100000, regions: 1 },
    },
  } as CreateCommentWithTargetInput);

  const order = [
    '#### A · big_1280x800 · 1 changed area (3,200 px)',
    '<details><summary>3 more changed (largest story first)</summary>',
    '#### A · mid_1280x800 · 3 changed areas (1,240 px)',
    '#### A · small_1280x800 · 1 changed area (10 px)',
    '#### A · n0_390x844 · 1 changed area (5 px)',
    '#### A · n1 · new',
    '<details><summary>1 more new</summary>',
    '#### A · n2 · new',
    '#### A · d1 · deleted',
  ];
  const positions = order.map(text => body.indexOf(text));
  assert.ok(positions.every(p => p >= 0), body);
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, body);
  assert.ok(!body.includes('more deleted'), body);
  assert.ok(!body.includes('% of pixels'), body);
});

test("a story's viewports sit together and open together: a few small desktop edits beside the phone's reflow", () => {
  const body = createCommentWithTarget({
    ...input('table'),
    result: {
      passedItems: [],
      failedItems: [
        'Components/PromptScenarios/Saved_1280x800.png',
        'Components/PromptDetail/Overview_1280x800.png',
        'Components/PromptScenarios/Saved_390x844.png',
        'Components/PromptDetail/Overview_390x844.png',
      ],
      newItems: [],
      deletedItems: [],
    },
    diffSizes: {
      'Components/PromptScenarios/Saved_1280x800.png': { pixels: 670, total: 1024000, regions: 5 },
      'Components/PromptDetail/Overview_1280x800.png': { pixels: 1001, total: 1024000, regions: 2 },
      'Components/PromptScenarios/Saved_390x844.png': { pixels: 13267, total: 329160, regions: 4 },
      'Components/PromptDetail/Overview_390x844.png': { pixels: 1001, total: 329160, regions: 2 },
    },
  } as CreateCommentWithTargetInput);

  const order = [
    '#### Components/PromptScenarios · Saved_390x844 · 4 changed areas (13,267 px)',
    '#### Components/PromptScenarios · Saved_1280x800 · 5 changed areas (670 px)',
    '<details><summary>2 more changed (largest story first)</summary>',
    '#### Components/PromptDetail · Overview_1280x800',
    '#### Components/PromptDetail · Overview_390x844',
  ];
  const positions = order.map(text => body.indexOf(text));
  assert.ok(positions.every(p => p >= 0), body);
  assert.deepEqual([...positions].sort((a, b) => a - b), positions, body);
});
