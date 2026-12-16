import { describe, expect, it } from "vitest";
import { getMarkdownTableColumnCount, markdownNodeContainsType } from "./markdown-ast";

describe("markdownNodeContainsType", () => {
  it("matches the node itself", () => {
    expect(markdownNodeContainsType({ type: "image", children: [] }, "image")).toBe(true);
  });

  it("matches descendants", () => {
    const paragraph = {
      type: "paragraph",
      children: [
        { type: "text", children: [] },
        {
          type: "link",
          children: [{ type: "image", children: [] }],
        },
      ],
    };

    expect(markdownNodeContainsType(paragraph, "image")).toBe(true);
  });

  it("returns false when the type is absent", () => {
    const paragraph = {
      type: "paragraph",
      children: [
        { type: "text", children: [] },
        { type: "strong", children: [{ type: "text", children: [] }] },
      ],
    };

    expect(markdownNodeContainsType(paragraph, "image")).toBe(false);
  });
});

describe("getMarkdownTableColumnCount", () => {
  it("counts the header row cells", () => {
    const cell = (type: string) => ({ type, children: [] });
    const table = {
      type: "table",
      children: [
        {
          type: "thead",
          children: [{ type: "tr", children: [cell("th"), cell("th"), cell("th")] }],
        },
        {
          type: "tbody",
          children: [{ type: "tr", children: [cell("td"), cell("td"), cell("td")] }],
        },
      ],
    };

    expect(getMarkdownTableColumnCount(table)).toBe(3);
  });
});
