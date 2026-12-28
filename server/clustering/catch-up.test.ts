import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { formatBucketDate, parseBucketDate } from "./bucket";
import { CATCH_UP_DAYS, catchUpRange, unclusteredDays } from "./catch-up";

const fmt = (r: { from: Date; to: Date }) => [formatBucketDate(r.from), formatBucketDate(r.to)];
const days = (...s: string[]) => s.map(parseBucketDate);

describe("catchUpRange", () => {
  it("정시 cron(KST 05:00)이면 어제까지 거슬러 14일", () => {
    // 2026-12-02 05:00 KST
    expect(fmt(catchUpRange(new Date("2026-12-01T20:00:00Z")))).toEqual([
      "2026-11-18",
      "2026-12-01",
    ]);
  });

  it("cron이 KST 자정을 넘겨 밀려도 놓친 전날이 창 안에 남는다 (2026-12-01 실측)", () => {
    // 12-01 20:00Z 예약이 12-02 15:52Z(KST 12-03 00:52)에 돌았다. "어제"만 보면 12-01이 빠진다.
    const r = catchUpRange(new Date("2026-12-02T15:52:05Z"));
    expect(formatBucketDate(r.to)).toBe("2026-12-02");
    expect(r.from.getTime()).toBeLessThanOrEqual(parseBucketDate("2026-12-01").getTime());
  });

  it("오늘(KST)은 넣지 않는다 — 아직 닫히지 않은 하루를 굳히면 늦은 기사가 빠진다", () => {
    // 2026-12-28 23:59 KST
    expect(formatBucketDate(catchUpRange(new Date("2026-12-28T14:59:00Z")).to)).toBe("2026-12-27");
  });

  it("실측 최장 공백(11-22~12-01, 10일)을 덮는다", () => {
    expect(CATCH_UP_DAYS).toBeGreaterThanOrEqual(10);
    expect(() => catchUpRange(new Date(), 0)).toThrow("1 이상");
  });
});

const NOW = new Date("2026-12-28T03:00:00Z"); // 2026-12-28 12:00 KST

describe("unclusteredDays", () => {
  it("오늘(KST)은 고르지 않는다 — 반쯤 찬 하루가 굳으면 다시 돌지 않는다", () => {
    const articles = days("2026-12-27", "2026-12-28");
    expect(unclusteredDays(articles, [], NOW).map(formatBucketDate)).toEqual(["2026-12-27"]);
  });

  it("클러스터가 있는 날짜는 다시 돌리지 않는다 — 재생성하면 색인 URL이 404가 된다", () => {
    const articles = days("2026-12-01", "2026-12-02", "2026-12-03");
    const clustered = days("2026-12-02");
    expect(unclusteredDays(articles, clustered, NOW).map(formatBucketDate)).toEqual([
      "2026-12-01",
      "2026-12-03",
    ]);
  });

  it("기사가 없는 날짜는 고르지 않고, 중복은 한 번만, 오래된 날짜부터", () => {
    const articles = days("2026-12-05", "2026-12-03", "2026-12-05");
    expect(unclusteredDays(articles, [], NOW).map(formatBucketDate)).toEqual([
      "2026-12-03",
      "2026-12-05",
    ]);
  });
});

describe("cluster-daily.yml", () => {
  it("cron 기본 실행은 날짜를 넘기지 않는다 — 넘기면 따라잡기가 꺼진다", () => {
    const yml = readFileSync(join(__dirname, "../../.github/workflows/cluster-daily.yml"), "utf8");
    expect(yml).toMatch(/else\s+npm run cluster:day\s+fi/);
  });
});
