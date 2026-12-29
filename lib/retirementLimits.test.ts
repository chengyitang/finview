import { describe, expect, it } from "vitest";
import { contributionLimit } from "@/lib/retirementLimits";

describe("contributionLimit", () => {
  it("returns the IRS limit for a known year", () => {
    expect(contributionLimit("401k", 2026)).toEqual({ value: 24500, year: 2026, estimated: false });
    expect(contributionLimit("ira", 2025).value).toBe(7000);
    expect(contributionLimit("hsa", 2026, "family").value).toBe(8750);
    expect(contributionLimit("hsa", 2026).value).toBe(4400);
  });

  it("uses the closest known year and flags it as estimated", () => {
    expect(contributionLimit("401k", 2030)).toEqual({ value: 24500, year: 2026, estimated: true });
    expect(contributionLimit("401k", 2020)).toEqual({ value: 23000, year: 2024, estimated: true });
  });
});
