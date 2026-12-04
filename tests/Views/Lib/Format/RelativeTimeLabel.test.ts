import { describe, expect, it } from "vitest";

import { RelativeTimeLabel } from "@/Views/Lib/Format/RelativeTimeLabel";

describe("RelativeTimeLabel", () => {
  const now = Date.parse("2026-10-04T12:00:00.000Z");

  it("picks the largest whole unit in the given locale", () => {
    expect(RelativeTimeLabel.format("2026-10-04T09:00:00.000Z", "en", now)).toBe("3 hours ago");
    expect(RelativeTimeLabel.format("2026-10-03T12:00:00.000Z", "en", now)).toBe("yesterday");
  });

  it("returns null under a minute and for unparsable input", () => {
    expect(RelativeTimeLabel.format("2026-10-04T11:59:30.000Z", "en", now)).toBeNull();
    expect(RelativeTimeLabel.format("not a date", "en", now)).toBeNull();
  });
});
