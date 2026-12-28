import { describe, expect, it } from "vitest";
import { capBlocks, MOST_BLOCKS } from "./blocks";
import { PANELS, savedWidth } from "./panels";

const boxes = (count: number) => Array.from({ length: count }, (_, index) => index);

describe("capBlocks", () => {
  it("draws every box up to the maximum, without a plus", () => {
    expect(capBlocks(boxes(3))).toEqual({ shown: [0, 1, 2], more: false });
    expect(capBlocks(boxes(MOST_BLOCKS))).toEqual({ shown: boxes(MOST_BLOCKS), more: false });
  });
  it("never draws more than the maximum, and marks the last box", () => {
    expect(capBlocks(boxes(MOST_BLOCKS + 1))).toEqual({ shown: boxes(MOST_BLOCKS), more: true });
    expect(capBlocks(boxes(40), 12)).toEqual({ shown: boxes(12), more: true });
  });
});

describe("savedWidth", () => {
  it("uses the saved width within limits", () => {
    expect(savedWidth("tour", "420")).toBe(420);
    expect(savedWidth("tour", "9000")).toBe(PANELS.tour.max);
    expect(savedWidth("menu", "-5")).toBe(PANELS.menu.min);
  });
  it("falls back to the usual width", () => {
    for (const cookie of [undefined, "", "wide", "1;color:red"]) expect(savedWidth("menu", cookie)).toBe(PANELS.menu.start);
  });
});
