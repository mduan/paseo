export function installWebViewportScrollLock(): () => void {
  const resetWindowHorizontalScroll = () => {
    if (window.scrollX !== 0) {
      window.scrollTo(0, window.scrollY);
    }
  };
  const resetBodyHorizontalScroll = () => {
    if (document.body.scrollLeft !== 0) {
      document.body.scrollLeft = 0;
    }
  };

  resetWindowHorizontalScroll();
  resetBodyHorizontalScroll();
  window.addEventListener("scroll", resetWindowHorizontalScroll, { passive: true });
  document.body.addEventListener("scroll", resetBodyHorizontalScroll, { passive: true });

  const root = document.getElementById("root");
  if (!root) {
    return () => {
      window.removeEventListener("scroll", resetWindowHorizontalScroll);
      document.body.removeEventListener("scroll", resetBodyHorizontalScroll);
    };
  }

  const resetRootHorizontalScroll = () => {
    if (root.scrollLeft !== 0) {
      root.scrollLeft = 0;
    }
  };

  resetRootHorizontalScroll();
  root.addEventListener("scroll", resetRootHorizontalScroll, { passive: true });

  return () => {
    window.removeEventListener("scroll", resetWindowHorizontalScroll);
    document.body.removeEventListener("scroll", resetBodyHorizontalScroll);
    root.removeEventListener("scroll", resetRootHorizontalScroll);
  };
}
