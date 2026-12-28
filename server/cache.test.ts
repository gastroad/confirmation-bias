import { describe, it, expect } from "vitest";
import { CACHE_TTL, cachePolicyFor, dayTag, isRevalidatableTag } from "./cache";

describe("cachePolicyFor", () => {
  it("날짜에 묶인 데이터는 확정값 — 만료 없이 archive와 그 날짜 태그", () => {
    expect(cachePolicyFor("2026-12-27T00:00:00.000Z")).toEqual({
      revalidate: false,
      tags: ["archive", "day:2026-12-27"],
    });
    expect(cachePolicyFor("2026-12-27").tags).toContain("day:2026-12-27");
  });

  it("날짜가 없으면 전 기간 값 — 새 날짜마다 바뀌므로 daily, 안전망 24시간", () => {
    expect(cachePolicyFor(undefined)).toEqual({ revalidate: 60 * 60 * 24, tags: ["daily"] });
  });

  it("확정 데이터는 만료하지 않는다 — 시간 만료가 있으면 크롤러가 다시 올 때마다 DB가 깬다", () => {
    expect(CACHE_TTL.archive).toBe(false);
  });
});

describe("isRevalidatableTag", () => {
  it("daily · archive · day:YYYY-MM-DD만 받는다", () => {
    expect(["daily", "archive", "day:2026-12-27"].every(isRevalidatableTag)).toBe(true);
    for (const t of ["clusters", "days", "day:2026-1-1", "day:", "", null, 1, "daily "]) {
      expect(isRevalidatableTag(t)).toBe(false);
    }
  });

  it("dayTag는 형식이 틀린 날짜를 거부한다", () => {
    expect(dayTag("2026-12-27")).toBe("day:2026-12-27");
    expect(() => dayTag("2026/12/27")).toThrow("YYYY-MM-DD");
  });
});
