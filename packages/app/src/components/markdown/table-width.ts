import { useCallback, useState } from "react";
import type { LayoutChangeEvent, ViewStyle } from "react-native";
import { TABLE_CELL_MIN_WIDTH } from "@/styles/markdown-styles";

// Explicit width so every row stretches to it. Inside a horizontal ScrollView the width is
// otherwise unbounded, and native Yoga sizes each row from its own content, misaligning columns.
export function useMarkdownTableWidth({
  columnCount,
  tableStyle,
}: {
  columnCount: number;
  tableStyle: ViewStyle;
}) {
  const [viewportWidth, setViewportWidth] = useState<number>();
  const onLayout = useCallback((event: LayoutChangeEvent) => {
    setViewportWidth(event.nativeEvent.layout.width);
  }, []);
  if (viewportWidth === undefined) {
    return { onLayout, tableWidthStyle: undefined, overflowWidth: 0 };
  }
  const borderWidth = tableStyle.borderWidth ?? 0;
  const width = Math.max(viewportWidth, columnCount * TABLE_CELL_MIN_WIDTH + borderWidth * 2);
  return { onLayout, tableWidthStyle: { width }, overflowWidth: width - viewportWidth };
}
