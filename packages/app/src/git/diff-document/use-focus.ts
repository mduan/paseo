import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import type { ParsedDiffFile } from "@getpaseo/protocol/messages";
import { useToast } from "@/contexts/toast-context";
import type { ExpandDiffRangeInput } from "@/git/diff-context-expansion";
import type { DeferredDiffLoad } from "@/git/deferred-diff-load";
import { resolveDiffFocusRequest, type DiffFocusRequest } from "./focus";

export function useDiffFocus(input: {
  focus: DiffFocusRequest | null;
  files: ParsedDiffFile[];
  isLoading: boolean;
  error: boolean;
  onExpandRange?: (range: ExpandDiffRangeInput) => Promise<void>;
  deferredFileLoads: ReadonlyMap<string, DeferredDiffLoad>;
  onLoadDeferredFile: (path: string) => void;
}) {
  const { focus, files, isLoading, error, onExpandRange, deferredFileLoads, onLoadDeferredFile } =
    input;
  const { t } = useTranslation();
  const toast = useToast();
  const [failedRequest, setFailedRequest] = useState<string>();
  const notifiedRequest = useRef<string | undefined>(undefined);
  const requestKey = focus ? JSON.stringify(focus) : undefined;
  const failed = failedRequest === requestKey;
  const { file, range, needsExpansion, loadState, target } = useMemo(
    () =>
      resolveDiffFocusRequest({
        focus,
        files,
        isLoading,
        canExpand: Boolean(onExpandRange),
        failed,
        deferredFileLoads,
      }),
    [focus, files, isLoading, onExpandRange, failed, deferredFileLoads],
  );
  useEffect(() => {
    if (!focus || isLoading || error) return;
    if (!file) {
      if (notifiedRequest.current === requestKey) return;
      notifiedRequest.current = requestKey;
      toast.show(t("workspace.git.diff.noChangesInFile", { file: focus.path.split("/").pop() }));
      return;
    }
    if (file.deferred) {
      if (!loadState) onLoadDeferredFile(file.path);
      return;
    }
    if (!range || !needsExpansion || !onExpandRange || failed) return;
    let cancelled = false;
    void onExpandRange(range).catch((cause: unknown) => {
      if (cancelled) return;
      setFailedRequest(requestKey);
      toast.error(cause instanceof Error ? cause.message : String(cause));
    });
    return () => {
      cancelled = true;
    };
  }, [
    focus,
    file,
    isLoading,
    error,
    loadState,
    onLoadDeferredFile,
    needsExpansion,
    onExpandRange,
    failed,
    requestKey,
    range,
    t,
    toast,
  ]);
  return target;
}
