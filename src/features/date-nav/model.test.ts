import { describe, it, expect } from "vitest";
import {
  parseDateParam,
  datePath,
  dayTone,
  shiftMonth,
  monthOf,
  formatMonthLabel,
  buildCalendarMonth,
} from "./model";
import { DATE_PARAM } from "@/shared/config/search-params";

describe("parseDateParam", () => {
  it("YYYY-MM-DD를 UTC 자정 Date로 만든다 — @db.Date 컬럼과 맞춘다", () => {
    expect(parseDateParam("2026-08-26")?.toISOString()).toBe("2026-08-26T00:00:00.000Z");
  });

  it("값이 없으면 undefined (= 날짜 필터 없음)", () => {
    expect(parseDateParam(undefined)).toBeUndefined();
    expect(parseDateParam(null)).toBeUndefined();
    expect(parseDateParam("")).toBeUndefined();
  });

  it("형식이 어긋나면 undefined — 던지지 않는다", () => {
    // API 라우트가 사용자 입력을 그대로 넘긴다. 여기서 던지면 500이 난다.
    for (const v of ["2026/08/26", "20260826", "2026-8-6", "어제", "2026-08-26T00:00:00Z"]) {
      expect(parseDateParam(v)).toBeUndefined();
    }
  });

  it("존재하지 않는 날짜를 거른다 — Date 생성자의 자동 보정에 기대지 않는다", () => {
    // new Date("2026-02-31")은 3월 3일로 굴러간다. 그걸 그대로 쓰면
    // 사용자가 요청하지 않은 날짜의 목록이 나온다.
    expect(parseDateParam("2026-02-31")).toBeUndefined();
    expect(parseDateParam("2026-13-01")).toBeUndefined();
    expect(parseDateParam("2026-00-10")).toBeUndefined();
  });

  it("윤년 2월 29일은 통과시킨다", () => {
    expect(parseDateParam("2028-02-29")?.toISOString()).toBe("2028-02-29T00:00:00.000Z");
    expect(parseDateParam("2026-02-29")).toBeUndefined();
  });

  it("실행 환경 타임존에 흔들리지 않는다", () => {
    const tz = process.env.TZ;
    const results = ["UTC", "Asia/Seoul", "America/Los_Angeles"].map((z) => {
      process.env.TZ = z;
      return parseDateParam("2026-08-26")?.toISOString();
    });
    process.env.TZ = tz;
    expect(new Set(results).size).toBe(1);
    expect(results[0]).toBe("2026-08-26T00:00:00.000Z");
  });
});

describe("datePath", () => {
  it("날짜 축은 쿼리가 아니라 path다 — canonical이 명확해진다", () => {
    expect(datePath("2026-08-26")).toBe("/d/2026-08-26");
  });

  it("필터가 없으면 쿼리를 붙이지 않는다 — 빈 파라미터가 canonical을 흩는다", () => {
    expect(datePath("2026-08-26", [])).toBe("/d/2026-08-26");
    expect(datePath("2026-08-26", []).includes("?")).toBe(false);
  });

  it("언론사 필터를 콤마로 이어 유지한다", () => {
    expect(datePath("2026-08-26", ["hani", "chosun"])).toBe("/d/2026-08-26?outlets=hani,chosun");
  });

  it("입력 순서를 그대로 유지한다 — 사용자가 고른 순서다", () => {
    expect(datePath("2026-08-26", ["chosun", "hani"])).toContain("outlets=chosun,hani");
  });
});

describe("DATE_PARAM", () => {
  it("API 라우트와 클라이언트가 같은 키를 쓴다", () => {
    expect(DATE_PARAM).toBe("date");
  });
});

describe("dayTone", () => {
  it("비교 가능한 이슈가 있으면 comparable", () => {
    expect(dayTone({ clusterCount: 30, indexableClusterCount: 1 })).toBe("comparable");
  });

  it("클러스터는 있지만 비교 가능한 이슈가 없으면 thin", () => {
    expect(dayTone({ clusterCount: 30, indexableClusterCount: 0 })).toBe("thin");
  });

  it("클러스터가 없거나 데이터가 없는 날은 empty", () => {
    expect(dayTone({ clusterCount: 0, indexableClusterCount: 0 })).toBe("empty");
    expect(dayTone(undefined)).toBe("empty");
  });
});

describe("shiftMonth / monthOf / formatMonthLabel", () => {
  it("해를 넘긴다", () => {
    expect(shiftMonth("2026-12", 1)).toBe("2027-01");
    expect(shiftMonth("2027-01", -1)).toBe("2026-12");
  });

  it("날짜에서 달을, 달에서 라벨을 만든다", () => {
    expect(monthOf("2026-12-27")).toBe("2026-12");
    expect(formatMonthLabel("2026-03")).toBe("2026년 3월");
  });
});

describe("buildCalendarMonth", () => {
  it("일요일로 시작하고, 그달이 아닌 칸은 null로 채워 주를 맞춘다", () => {
    // 2026-12-01은 화요일
    const weeks = buildCalendarMonth("2026-12", []);
    expect(weeks[0].slice(0, 3)).toEqual([
      null,
      null,
      { date: "2026-12-01", day: 1, tone: "empty" },
    ]);
    expect(weeks.every((w) => w.length === 7)).toBe(true);
    expect(weeks.flat().filter(Boolean)).toHaveLength(31);
  });

  it("윤년 2월도 날짜 수가 맞다", () => {
    expect(buildCalendarMonth("2028-02", []).flat().filter(Boolean)).toHaveLength(29);
  });

  it("날짜 요약으로 칸마다 명암을 정한다", () => {
    const cells = buildCalendarMonth("2026-12", [
      { date: "2026-12-27", clusterCount: 300, indexableClusterCount: 40 },
      { date: "2026-12-26", clusterCount: 12, indexableClusterCount: 0 },
    ]).flat();
    const tone = (d: string) => cells.find((c) => c?.date === d)?.tone;
    expect(tone("2026-12-27")).toBe("comparable");
    expect(tone("2026-12-26")).toBe("thin");
    expect(tone("2026-12-25")).toBe("empty");
  });
});
