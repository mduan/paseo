import {
  GalleryVerticalEnd,
  GitMerge,
  GitPullRequest,
  GitPullRequestClosed,
  GitPullRequestDraft,
} from "lucide-react-native";
import { withUnistyles } from "react-native-unistyles";
import type { Theme } from "@/styles/theme";
import type { PrHint } from "@/git/pr-hint";

const ThemedGitPullRequest = withUnistyles(GitPullRequest);
const ThemedGitPullRequestDraft = withUnistyles(GitPullRequestDraft);
const ThemedGitMerge = withUnistyles(GitMerge);
const ThemedGalleryVerticalEnd = withUnistyles(GalleryVerticalEnd);
const ThemedGitPullRequestClosed = withUnistyles(GitPullRequestClosed);

const successMapping = (theme: Theme) => ({ color: theme.colors.statusSuccess });
const mergedMapping = (theme: Theme) => ({ color: theme.colors.statusMerged });
const warningMapping = (theme: Theme) => ({ color: theme.colors.statusWarning });
const dangerMapping = (theme: Theme) => ({ color: theme.colors.statusDanger });

const mutedMapping = (theme: Theme) => ({ color: theme.colors.foregroundMuted });

const PRESENTATION = {
  draft: { Icon: ThemedGitPullRequestDraft, color: mutedMapping },
  open: { Icon: ThemedGitPullRequest, color: successMapping },
  queued: { Icon: ThemedGalleryVerticalEnd, color: warningMapping },
  merged: { Icon: ThemedGitMerge, color: mergedMapping },
  closed: { Icon: ThemedGitPullRequestClosed, color: dangerMapping },
} as const;

/** The canonical state glyph and color shared by every pull-request badge. */
export function PullRequestStateIcon({
  state,
  size,
  strokeWidth,
}: {
  state: PrHint["state"];
  size: number;
  strokeWidth?: number;
}) {
  const { Icon, color } = PRESENTATION[state];
  return <Icon size={size} strokeWidth={strokeWidth} uniProps={color} />;
}
