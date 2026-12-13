import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Progress } from "./progress";

describe("Progress (B-19)", () => {
  it("tells screen readers the value", () => {
    const html = renderToStaticMarkup(<Progress value={40} />);
    expect(html).toContain('role="progressbar"');
    expect(html).toContain('aria-valuenow="40"');
    expect(html).toContain('aria-valuemax="100"');
    expect(html).toContain("translateX(-60%)");
  });

  it("respects a custom max and clamps out-of-range values", () => {
    expect(renderToStaticMarkup(<Progress value={5} max={10} />)).toContain("translateX(-50%)");
    const over = renderToStaticMarkup(<Progress value={150} />);
    expect(over).toContain('aria-valuenow="100"');
    expect(over).toContain("translateX(-0%)");
  });

  it("stays indeterminate with no value", () => {
    const html = renderToStaticMarkup(<Progress />);
    expect(html).not.toContain("aria-valuenow");
    expect(html).toContain("translateX(-100%)");
  });
});
