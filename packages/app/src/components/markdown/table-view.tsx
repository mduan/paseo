import type { ReactNode } from "react";
import { ScrollView, View, type ViewStyle } from "react-native";
import { StyleSheet } from "react-native-unistyles";
import { useMarkdownTableWidth } from "./table-width";

export interface MarkdownTableViewProps {
  columnCount: number;
  tableStyle: ViewStyle;
  dataSet?: Record<string, string>;
  children: ReactNode;
}

export function MarkdownTableView({
  columnCount,
  tableStyle,
  dataSet,
  children,
}: MarkdownTableViewProps) {
  const { onLayout, tableWidthStyle } = useMarkdownTableWidth({ columnCount, tableStyle });

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator
      onLayout={onLayout}
      contentContainerStyle={styles.content}
    >
      <View style={[tableStyle, styles.table, tableWidthStyle]} dataSet={dataSet}>
        {children}
      </View>
    </ScrollView>
  );
}

// Until the first layout reports the viewport width, grow to fill it.
const styles = StyleSheet.create({
  content: { flexGrow: 1 },
  table: { flexGrow: 1 },
});
