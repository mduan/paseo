import { useCallback, useMemo, useState } from "react";
import { View, type NativeScrollEvent, type NativeSyntheticEvent } from "react-native";
import { Gesture, GestureDetector, ScrollView } from "react-native-gesture-handler";
import {
  createAnimatedComponent,
  useAnimatedScrollHandler,
  useSharedValue,
} from "react-native-reanimated";
import { StyleSheet } from "react-native-unistyles";
import { useHorizontalScrollOptional } from "@/contexts/horizontal-scroll-context";
import { usePanelOpenGestureRefs } from "@/mobile-panels/gestures";
// Type-only: on native, "./table-view" resolves back to this file.
import type { MarkdownTableViewProps } from "./table-view";
import { useMarkdownTableWidth } from "./table-width";

const AnimatedScrollView = createAnimatedComponent(ScrollView);
const EDGE_EPSILON = 1;

// A horizontal drag scrolls the table instead of opening a mobile panel. On touch-down the panel
// gestures learn, on the UI thread, which way the table can scroll; at an edge the table waits
// for that side's panel swipe so it still opens.
export function MarkdownTableView({
  columnCount,
  tableStyle,
  dataSet,
  children,
}: MarkdownTableViewProps) {
  const { onLayout, tableWidthStyle, overflowWidth } = useMarkdownTableWidth({
    columnCount,
    tableStyle,
  });
  const { agentListOpenGestureRef, fileExplorerOpenGestureRef } = usePanelOpenGestureRefs();
  const horizontalScroll = useHorizontalScrollOptional();
  const offsetX = useSharedValue(0);
  const [offset, setOffset] = useState(0);

  const scrollHandler = useAnimatedScrollHandler({
    onScroll(event) {
      offsetX.value = event.contentOffset.x;
    },
  });
  const commitOffset = useCallback((event: NativeSyntheticEvent<NativeScrollEvent>) => {
    setOffset(event.nativeEvent.contentOffset.x);
  }, []);

  const touchGesture = useMemo(
    () =>
      Gesture.Manual()
        .onTouchesDown(() => {
          if (!horizontalScroll) {
            return;
          }
          horizontalScroll.activeGestureStartedScrolled.value = offsetX.value > EDGE_EPSILON;
          horizontalScroll.activeGestureCanScrollForward.value =
            offsetX.value < overflowWidth - EDGE_EPSILON;
        })
        .onFinalize(() => {
          if (!horizontalScroll) {
            return;
          }
          horizontalScroll.activeGestureStartedScrolled.value = false;
          horizontalScroll.activeGestureCanScrollForward.value = false;
        }),
    [horizontalScroll, offsetX, overflowWidth],
  );

  const waitFor = [
    ...(offset <= EDGE_EPSILON ? [agentListOpenGestureRef] : []),
    ...(offset >= overflowWidth - EDGE_EPSILON ? [fileExplorerOpenGestureRef] : []),
  ];

  return (
    <GestureDetector gesture={touchGesture}>
      <AnimatedScrollView
        horizontal
        showsHorizontalScrollIndicator
        onLayout={onLayout}
        contentContainerStyle={styles.content}
        onScroll={scrollHandler}
        scrollEventThrottle={16}
        onScrollEndDrag={commitOffset}
        onMomentumScrollEnd={commitOffset}
        waitFor={waitFor}
      >
        <View style={[tableStyle, styles.table, tableWidthStyle]} dataSet={dataSet}>
          {children}
        </View>
      </AnimatedScrollView>
    </GestureDetector>
  );
}

// Until the first layout reports the viewport width, grow to fill it.
const styles = StyleSheet.create({
  content: { flexGrow: 1 },
  table: { flexGrow: 1 },
});
