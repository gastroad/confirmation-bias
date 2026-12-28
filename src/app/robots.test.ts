import { describe, it, expect } from "vitest";
import robots from "./robots";

const rules = () => {
  const r = robots().rules;
  return Array.isArray(r) ? r : [r];
};
const agents = (r: ReturnType<typeof rules>[number]) =>
  Array.isArray(r.userAgent) ? r.userAgent : [r.userAgent];
const ruleFor = (ua: string) => rules().find((r) => agents(r).includes(ua));

describe("robots", () => {
  it("SEO 분석 봇은 사이트 전체를 막는다 — DB를 깨워 두던 주범이다", () => {
    expect(ruleFor("AhrefsBot")?.disallow).toBe("/");
    expect(ruleFor("SemrushBot")?.disallow).toBe("/");
  });

  it("검색엔진·미리보기 수집기는 막지 않는다 — 막으면 검색 노출·공유 카드가 사라진다", () => {
    for (const ua of ["Googlebot", "bingbot", "Yeti", "Daum", "kakaotalk-scrap"]) {
      expect(ruleFor(ua)).toBeUndefined();
    }
    expect(ruleFor("*")).toMatchObject({ allow: "/", disallow: "/api/" });
  });
});
