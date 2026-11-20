import { DeferredDiffLoad } from "@/git/deferred-diff-load";
import type { ParsedDiffFile } from "@getpaseo/protocol/messages";
import { diffGaps } from "@/git/diff-gaps";
import type { WorkspaceFileLocation } from "@/workspace/file-open";
import type { ReviewLineRange } from "@/review/range";
import type { DiffDocumentModel, WorkingDiffMode } from "./types";

export type DiffFocusRequest = WorkspaceFileLocation & { revision: number };

export function resolveDiffFocusFile(files: readonly ParsedDiffFile[], path: string) {
  return files.find((file) => file.path === path) ?? files.find((file) => file.oldPath === path);
}

export function resolveDiffFocusRange(file: ParsedDiffFile, focus: WorkspaceFileLocation) {
  if (!focus.lineStart || file.status === "binary" || file.deferred || file.status === "too_large")
    return undefined;
  // Deleted files have no new-side lineCount; all of their old-side lines are in the deletion.
  const lineCount = file.isDeleted
    ? file.hunks.reduce((end, hunk) => Math.max(end, hunk.oldStart + hunk.oldCount - 1), 0)
    : file.lineCount;
  if (lineCount !== undefined && focus.lineStart > lineCount) return undefined;
  const lineEnd = Math.min(focus.lineEnd ?? focus.lineStart, lineCount ?? Infinity);
  return { path: file.path, lineStart: focus.lineStart, lineEnd };
}

export function diffFocusNeedsExpansion(
  file: ParsedDiffFile,
  range: WorkspaceFileLocation,
): boolean {
  const lineStart = range.lineStart;
  if (!lineStart) return false;
  const lineEnd = range.lineEnd ?? lineStart;
  return diffGaps(file).some((gap) => gap.start <= lineEnd && gap.end > lineStart);
}

export function resolveDiffFocusInModel(model: DiffDocumentModel, mode: WorkingDiffMode) {
  if (!model.files.length) return undefined;
  const file = model.files.find((entry) => entry.path === mode.focusPath);
  if (!file) return { top: 0 };
  if (!mode.focusLineStart || file.isCollapsed) return { top: file.top };
  const side = file.file.isDeleted ? "old" : "new";
  const endLine = mode.focusLineEnd ?? mode.focusLineStart;
  let start: ReviewLineRange["end"] | undefined;
  let end: ReviewLineRange["end"] | undefined;
  let citedIndex = file.rowStart;
  for (let index = file.rowStart; index < file.rowEnd; index += 1) {
    const row = model.rows[index];
    if (row.kind !== "line") continue;
    for (const cell of row.cells) {
      const target = cell?.reviewTarget;
      if (!target || target.side !== side) continue;
      if (target.lineNumber === mode.focusLineStart) {
        start = target;
        citedIndex = index;
      }
      if (target.lineNumber === endLine) end = target;
    }
  }
  if (!start || !end) return { top: file.top };
  return { top: focusScrollTop(model, file, citedIndex), range: { start, end } };
}

const FOCUS_CONTEXT_ROWS = 3;
// ponytail: row cap, not a viewport fraction — keeps a long change from pushing the cited line off screen.
const FOCUS_MAX_CHANGE_ROWS = 12;

const isChangeRow = (row: DiffDocumentModel["rows"][number]) =>
  row.kind === "line" && row.cells.some((cell) => cell?.type === "add" || cell?.type === "remove");

/** Scroll top that shows the cited line's change and a few context rows above it. */
function focusScrollTop(
  model: DiffDocumentModel,
  file: DiffDocumentModel["files"][number],
  citedIndex: number,
): number {
  let anchor = citedIndex;
  if (isChangeRow(model.rows[citedIndex])) {
    while (
      anchor > file.rowStart &&
      citedIndex - anchor < FOCUS_MAX_CHANGE_ROWS &&
      isChangeRow(model.rows[anchor - 1])
    ) {
      anchor -= 1;
    }
  }
  anchor = Math.max(file.rowStart, anchor - FOCUS_CONTEXT_ROWS);
  return Math.max(file.top, model.rows[anchor].top - file.headerHeight);
}

export function latestDiffFocus(input: {
  local: DiffFocusRequest | null;
  external: DiffFocusRequest | null;
}) {
  const { local, external } = input;
  return local && (!external || local.revision >= external.revision) ? local : external;
}

export function resolveDiffFocusRequest(input: {
  focus: DiffFocusRequest | null;
  files: readonly ParsedDiffFile[];
  isLoading: boolean;
  canExpand: boolean;
  failed: boolean;
  deferredFileLoads: ReadonlyMap<string, DeferredDiffLoad>;
}) {
  const { focus, files, isLoading, canExpand, failed, deferredFileLoads } = input;
  const file = focus ? resolveDiffFocusFile(files, focus.path) : undefined;
  const range = file && focus ? resolveDiffFocusRange(file, focus) : undefined;
  const needsExpansion = Boolean(file && range && diffFocusNeedsExpansion(file, range));
  const loadState = file && deferredFileLoads.get(file.path);
  const waitingForFile = Boolean(file?.deferred && loadState !== DeferredDiffLoad.Failed);
  const waitingForContext = needsExpansion && canExpand && !failed;
  const focusedRange = needsExpansion || failed ? undefined : range;
  const focusPath = file ? file.path : focus?.path;
  return {
    file,
    range,
    needsExpansion,
    loadState,
    target: {
      focusPath,
      focusRequestId: focus?.revision,
      focusLineStart: focusedRange?.lineStart,
      focusLineEnd: focusedRange?.lineEnd,
      focusPending: isLoading || waitingForFile || waitingForContext,
    },
  };
}
