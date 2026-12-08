import { posix } from 'path';

import { Event } from './event';
import { Run } from './run';
import { CompareOutput } from './compare';

export type CreateCommentWithTargetInput = {
  event: Event;
  runId: number;
  sha: string;
  regBranch: string;
  artifactName: string;
  targetRun: Run;
  result: CompareOutput;
  date: string;
  customReportPage: string | null;
  disableBranch: boolean;
  commentReportFormat: 'raw' | 'summarized' | 'table';
  commentReportDiff: boolean;
  // Changed pixels and red-box count per failed item (null: not a PNG); orders
  // the table format.
  diffSizes: Record<string, DiffSize | null>;
  artifactId?: number;
};

export type CreateCommentWithoutTargetInput = {
  event: Event;
  runId: number;
  result: CompareOutput;
  artifactName: string;
  customReportPage: string | null;
};

const isSuccess = (result: CompareOutput) => {
  return result.failedItems.length === 0 && result.newItems.length === 0 && result.deletedItems.length === 0;
};

const badge = (result: CompareOutput) => {
  if (result.failedItems.length) {
    return '![change detected](https://img.shields.io/badge/%E2%9C%94%20reg-change%20detected-orange)';
  }
  if (result.newItems.length) {
    return '![new items](https://img.shields.io/badge/%E2%9C%94%20reg-new%20items-green)';
  }
  return '![success](https://img.shields.io/badge/%E2%9C%94%20reg-passed-green)';
};

// Items keep their path under the capture directory (storycap: one directory
// per story title), so stories sharing a file name stay apart.
const urlPath = (item: string) => item.split('/').map(encodeURIComponent).join('/');
const diffPath = (item: string) => {
  const { dir, name } = posix.parse(item);
  return urlPath(posix.join(dir, `${name}.webp`));
};
// "Pages/Friction/List.png" reads "Pages/Friction · List".
const itemLabel = (item: string) => {
  const { dir, name } = posix.parse(item);
  return dir ? `${dir} · ${name}` : name;
};

export type DiffSize = { pixels: number; total: number; regions: number };

type TableItem = { label: string; before: string; after: string; diff: string };
type TableGroup = { shown: TableItem[]; hidden: TableItem[]; more: string };

// The changed items, grouped by story so a story's viewports sit together (a
// few small edits on desktop next to the same story's large reflow on a phone),
// stories largest diff first. Only the largest story is open, the rest sit in
// one collapsed block. New and deleted items keep their own sections, the first
// open and any others collapsed the same way.
const tableGroups = ({
  result,
  baseUrl,
  commentReportDiff,
  diffSizes,
}: {
  result: CompareOutput;
  baseUrl: string;
  commentReportDiff: boolean;
  diffSizes: Record<string, DiffSize | null>;
}): TableGroup[] => {
  // A fixed width on every image keeps a pair the same size: with markdown images
  // GitHub's auto table layout sizes each column by whichever image loads first.
  const width = commentReportDiff ? 260 : 400;
  const image = (alt: string, dir: string, filename: string) =>
    `<img alt="${alt}" src="${baseUrl}${dir}/${filename}?raw=true" width="${width}">`;
  const pixels = (item: string) => diffSizes[item]?.pixels ?? -1;
  // storycap names a capture <story>_<width>x<height>.png
  const story = (item: string) => item.replace(/_\d+x\d+\.png$/, '');
  const storyPixels = new Map<string, number>();
  for (const item of result.failedItems) {
    storyPixels.set(story(item), Math.max(storyPixels.get(story(item)) ?? -1, pixels(item)));
  }
  // The count of changed areas, not a share of the page: five small edits are
  // five changes however little of the screenshot they cover.
  const sizeLabel = (item: string) => {
    const size = diffSizes[item];
    if (!size) return ' · diff size not measured';
    return ` · ${size.regions} changed ${size.regions === 1 ? 'area' : 'areas'} (${size.pixels.toLocaleString('en-US')} px)`;
  };
  const sorted = [...result.failedItems].sort(
    (a, b) =>
      storyPixels.get(story(b))! - storyPixels.get(story(a))! ||
      story(a).localeCompare(story(b)) ||
      pixels(b) - pixels(a) ||
      a.localeCompare(b),
  );
  const changed = sorted.map(item => ({
    label: itemLabel(item) + sizeLabel(item),
    before: image('Expected', 'expected', urlPath(item)),
    after: image('Actual', 'actual', urlPath(item)),
    diff: image('Difference', 'diff', diffPath(item)),
  }));
  const open = sorted.length === 0 ? 0 : sorted.filter(item => story(item) === story(sorted[0])).length;
  const added = [...result.newItems]
    .sort()
    .map(item => ({ label: `${itemLabel(item)} · new`, before: '', after: image('NewItem', 'actual', urlPath(item)), diff: '' }));
  const deleted = [...result.deletedItems].sort().map(item => ({
    label: `${itemLabel(item)} · deleted`,
    before: image('DeleteItem', 'expected', urlPath(item)),
    after: '',
    diff: '',
  }));
  return [
    { shown: changed.slice(0, open), hidden: changed.slice(open), more: 'more changed (largest story first)' },
    { shown: added.slice(0, 1), hidden: added.slice(1), more: 'more new' },
    { shown: deleted.slice(0, 1), hidden: deleted.slice(1), more: 'more deleted' },
  ];
};

const renderTable = (groups: TableGroup[], commentReportDiff: boolean): string => {
  const header = commentReportDiff ? '| before | after | diff |\n|--|--|--|' : '| before | after |\n|--|--|';
  const block = ({ label, before, after, diff }: TableItem) => `
#### ${label}

${header}
| ${before} | ${after} |${commentReportDiff ? ` ${diff} |` : ''}
`;
  return groups
    .map(
      ({ shown, hidden, more }) =>
        shown.map(block).join('') +
        (hidden.length === 0
          ? ''
          : `
<details><summary>${hidden.length} ${more}</summary>
${hidden.map(block).join('')}
</details>
`),
    )
    .join('');
};

const createBaseUrl = ({
  owner,
  repoName,
  branch,
  runId,
  artifactName,
  date,
}: {
  owner: string;
  repoName: string;
  branch: string;
  runId: number;
  artifactName: string;
  date: string;
}): string => {
  return `https://github.com/${owner}/${repoName}/blob/${branch}/${date}_${runId}_${artifactName}/`;
};

const differences = ({
  result,
  baseUrl,
  commentReportFormat,
}: {
  result: CompareOutput;
  baseUrl: string;
  commentReportFormat: 'raw' | 'summarized';
}): string => {
  if (result.failedItems.length === 0) return '';
  const comment = `   
     
### Differences
  
${result.failedItems
  .map(item => {
    const base = item;
    const filename = urlPath(item);
    const actual = baseUrl + 'actual/' + filename + '?raw=true';
    const expected = baseUrl + 'expected/' + filename + '?raw=true';
    const diffName = diffPath(item);
    const diff = baseUrl + 'diff/' + diffName + '?raw=true';
    const table = `
| actual|![Actual](${actual}) |
|--|--|
|expected|![Expected](${expected})|
|difference|![Difference](${diff})|
`;

    if (commentReportFormat === 'summarized') {
      return `<details><summary>${base}</summary>
${table}
</details>`;
    } else {
      return `### \`${base}\`
${table}`;
    }
  })
  .join('\n')}
  `;

  return comment;
};

const newItems = ({
  result,
  baseUrl,
  commentReportFormat,
}: {
  result: CompareOutput;
  baseUrl: string;
  commentReportFormat: 'raw' | 'summarized';
}): string => {
  if (result.newItems.length === 0) return '';
  const comment = `   
     
### New Items
  
${result.newItems
  .map(item => {
    const base = item;
    const filename = urlPath(item);
    const img = baseUrl + 'actual/' + filename + '?raw=true';
    const table = `
|  |
|--|
|![NewItem](${img})|
`;
    if (commentReportFormat === 'summarized') {
      return `<details><summary>${base}</summary>
${table}
</details>`;
    } else {
      return `### \`${base}\`
${table}`;
    }
  })
  .join('\n')}
  `;

  return comment;
};

const deletedItems = ({
  result,
  baseUrl,
  commentReportFormat,
}: {
  result: CompareOutput;
  baseUrl: string;
  commentReportFormat: 'raw' | 'summarized';
}): string => {
  if (result.deletedItems.length === 0) return '';
  const comment = `   
   
### Deleted Items
  
${result.deletedItems
  .map(item => {
    const base = item;
    const filename = urlPath(item);
    const img = baseUrl + 'expected/' + filename + '?raw=true';
    const table = `
|  |
|--|
|![DeleteItem](${img})|
`;
    if (commentReportFormat === 'summarized') {
      return `<details><summary>${base}</summary>
${table}
</details>`;
    } else {
      return `### \`${base}\`
${table}`;
    }
  })
  .join('\n')}
  `;

  return comment;
};

export const createCommentWithTarget = ({
  event,
  runId,
  regBranch,
  artifactName,
  artifactId,
  sha: currentHash,
  targetRun,
  result,
  date,
  customReportPage,
  disableBranch,
  commentReportFormat,
  commentReportDiff,
  diffSizes,
}: CreateCommentWithTargetInput): string => {
  const [owner, repoName] = event.repository.full_name.split('/');
  const targetHash = targetRun.head_sha;
  const currentHashShort = currentHash.slice(0, 7);
  const targetHashShort = targetHash.slice(0, 7);
  const baseUrl = createBaseUrl({ owner, repoName, branch: regBranch, runId, artifactName, date });

  const report =
    (result.failedItems.length === 0 && result.newItems.length === 0 && result.deletedItems.length === 0) ||
    disableBranch
      ? ''
      : commentReportFormat === 'table'
        ? ''
        : `   
<details>
<summary>📝 Report</summary>
${differences({ result, baseUrl, commentReportFormat })}
${newItems({ result, baseUrl, commentReportFormat })}
${deletedItems({ result, baseUrl, commentReportFormat })}
</details>`;

  const reportUrl = customReportPage
    ? `   
Check out the report [here](${customReportPage}).`
    : '';

  // Table format leads with what changed and the screenshots; the run's metadata
  // (hashes, compare link, artifact, counts) sits in a small footer. The hidden
  // marker is what isRegActionComment finds the comment by.
  if (commentReportFormat === 'table') {
    const changes = [
      [result.failedItems.length, 'changed'],
      [result.newItems.length, 'new'],
      [result.deletedItems.length, 'deleted'],
    ]
      .filter(([count]) => count !== 0)
      .map(([count, label]) => `${count} ${label}`);
    const summary = `**Visual diff:** ${changes.length === 0 ? 'no changes' : changes.join(' · ')} · ${result.passedItems.length} unchanged${reportUrl}`;
    const footer = `

---

<sub>Compared [${currentHashShort}](https://github.com/${owner}/${repoName}/commit/${currentHash}) with [${targetHashShort}](https://github.com/${owner}/${repoName}/commit/${targetHash}) ([diff](https://github.com/${owner}/${repoName}/compare/${targetHashShort}..${currentHashShort})) · artifact [\`${artifactName}\`](https://github.com/${owner}/${repoName}/actions/runs/${runId}/artifacts/${artifactId}) · pass ${result.passedItems.length} · change ${result.failedItems.length} · new ${result.newItems.length} · delete ${result.deletedItems.length}</sub>

${commentMarker(artifactName)}
`;
    const groups = disableBranch ? [] : tableGroups({ result, baseUrl, commentReportDiff, diffSizes });
    // comment body size limitation is 64KiB: drop whole items, collapsed ones
    // first and the smallest diffs before the larger, never the footer.
    const omittedNote = (count: number) =>
      count === 0
        ? ''
        : `

⚠️ ${count} more item${count === 1 ? '' : 's'} omitted: the comment hit GitHub's size limit. See the artifact for every image.`;
    let omitted = 0;
    const body = () => `${summary}\n${renderTable(groups, commentReportDiff)}${omittedNote(omitted)}${footer}`;
    while (new Blob([body()]).size > 60 * 1024) {
      const group = [...groups].reverse().find(g => g.hidden.length > 0) ?? [...groups].reverse().find(g => g.shown.length > 0);
      if (!group) break;
      if (group.hidden.length > 0) group.hidden.pop();
      else group.shown.pop();
      omitted++;
    }
    return body();
  }

  const successOrFailMessage = isSuccess(result)
    ? `${badge(result)}

 ## ArtifactName: [\`${artifactName}\`](https://github.com/${owner}/${repoName}/actions/runs/${runId}/artifacts/${artifactId})
  
✨✨ That's perfect, there is no visual difference! ✨✨
${reportUrl}
    `
    : `${badge(result)}

 ## ArtifactName: [\`${artifactName}\`](https://github.com/${owner}/${repoName}/actions/runs/${runId}/artifacts/${artifactId})

${reportUrl}
    `;

  const body = `This report was generated by comparing [${currentHashShort}](https://github.com/${owner}/${repoName}/commit/${currentHash}) with [${targetHashShort}](https://github.com/${owner}/${repoName}/commit/${targetHash}).
If you would like to check difference, please check [here](https://github.com/${owner}/${repoName}/compare/${targetHashShort}..${currentHashShort}).
  
${successOrFailMessage}
  
| item    | count                         |
|:--------|:-----------------------------:|
| pass    | ${result.passedItems.length}  |
| change  | ${result.failedItems.length}  |
| new     | ${result.newItems.length}     |
| delete  | ${result.deletedItems.length} |
${report}
`;

  // comment body size limitation is 64KiB
  // So we set 60KiB with margin
  if (new Blob([body]).size > 60 * 1024) {
    const lines = body.split('\n');
    while (new Blob([lines.join('\n')]).size > 60 * 1024) {
      lines.pop();
    }
    lines.push('\n');
    lines.push('⚠️ report is omitted because comment body size limitation exceeded. Please check report in artifact.');
    return lines.join('\n');
  }
  return body;
};

export const createCommentWithoutTarget = ({
  result,
  artifactName,
  customReportPage,
}: CreateCommentWithoutTargetInput): string => {
  const report = customReportPage
    ? `   
  Check out the report [here](${customReportPage}).`
    : '';
  const body = `## ArtifactName: \`${artifactName}\`
  
Failed to find a target artifact.
All items will be treated as new items and will be used as expected data for the next time.

![target not found](https://img.shields.io/badge/%E2%9C%94%20reg-new%20items-blue)
${report}

| item    | count                         |
|:--------|:-----------------------------:|
| new     | ${result.newItems.length}     |
  `;

  // maximum is 65536 characters
  return body.slice(0, 65536);
};

const commentMarker = (artifactName: string) => `<!-- reg-actions artifact: ${artifactName} -->`;

export const isRegActionComment = ({ artifactName, body }: { artifactName: string; body: string }): boolean => {
  return (
    body.includes(commentMarker(artifactName)) ||
    body.includes(`## ArtifactName: \`${artifactName}\``) || body.includes(`## ArtifactName: [\`${artifactName}\`]`)
  );
};

export const createResolvedComment = ({ artifactName }: { artifactName: string }): string => {
  return `![resolved](https://img.shields.io/badge/%E2%9C%94%20reg-resolved-green)

## ArtifactName: \`${artifactName}\`

✨ All visual differences have been resolved! ✨
`;
};
