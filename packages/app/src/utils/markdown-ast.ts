export interface MarkdownAstNodeWithChildren {
  type: string;
  children: MarkdownAstNodeWithChildren[];
}

export function markdownNodeContainsType(node: MarkdownAstNodeWithChildren, type: string): boolean {
  if (node.type === type) {
    return true;
  }

  return node.children.some((child) => markdownNodeContainsType(child, type));
}

/** Column count of a markdown-it `table` node, read from its header row. */
export function getMarkdownTableColumnCount(table: MarkdownAstNodeWithChildren): number {
  return table.children[0]?.children[0]?.children.length ?? 0;
}
