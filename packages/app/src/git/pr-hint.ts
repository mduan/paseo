import {
  derivePullRequestState,
  parsePullRequestNumber,
  type PullRequestState,
} from "@getpaseo/protocol/pull-request";
import type { LinearIssue } from "@getpaseo/protocol/messages";
/* oxlint-disable typescript/consistent-type-definitions -- AGENTS.md requires type aliases. */
import { normalizeForge, type Forge } from "@/git/forge";
import type { PresentableCheck } from "@/git/check-presentation";
import { deriveMergeCapability } from "@/git/merge-capability";

export type PrHint = {
  linearIssues?: LinearIssue[];
  url: string;
  number: number;
  state: PullRequestState;
  /** Forge backing this change request, so badges render the right brand mark. */
  forge: Forge;
  checks?: PrHintCheck[];
  checksStatus?: "none" | "pending" | "success" | "failure";
  reviewDecision?: "approved" | "changes_requested" | "pending" | null;
};

export interface PrHintCheck extends PresentableCheck {
  name: string;
  url: string | null;
}

interface PrStatusLike {
  linearIssues?: LinearIssue[];
  url: string;
  state: string;
  isMerged: boolean;
  isDraft?: boolean;
  checks?: PrHintCheck[];
  checksStatus?: string;
  reviewDecision?: string | null;
  forge?: string;
  forgeSpecific?: unknown;
  /** History summaries carry the queue flag directly instead of forge facts. */
  isInMergeQueue?: boolean;
}

export function selectPrHintFromStatus(
  status: PrStatusLike | null | undefined,
  forge?: string | null,
): PrHint | null {
  if (!status?.url) {
    return null;
  }

  const number = parsePullRequestNumber(status.url);
  if (number === null) {
    return null;
  }

  const state = derivePullRequestState({
    ...status,
    isInMergeQueue:
      status.isInMergeQueue || deriveMergeCapability(status.forgeSpecific)?.inMergeQueue,
  });

  return {
    linearIssues: status.linearIssues,
    url: status.url,
    number,
    state,
    forge: normalizeForge(forge ?? status.forge),
    checks: status.checks,
    checksStatus: status.checksStatus as PrHint["checksStatus"],
    reviewDecision: status.reviewDecision as PrHint["reviewDecision"],
  };
}
