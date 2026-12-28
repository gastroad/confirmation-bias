import type { MetadataRoute } from "next";
import { SITE_URL, absoluteUrl } from "@/shared/config/site";

// 검색 노출과 무관한 SEO 분석 봇. robots.txt를 지키므로 여기서 막힌다.
//
// 이 봇들이 Neon compute를 잠들지 못하게 했다(2026-12-28 Vercel 요청 로그 11시간 실측).
// DB까지 간 요청 1,498건 중 AhrefsBot 581 · SemrushBot 63 · DotBot 5 — 상세 페이지 3만여 개를
// 하나씩 훑어 캐시가 받아 주지 못한다. 같은 기간 Googlebot은 11건이었다. 요청 사이 5분 공백이
// 4번뿐이라 compute가 98% 깨어 있었다 → docs/agent/infrastructure.md의 "compute quota 소진"
//
// 검색엔진(Googlebot·bingbot·Yeti·Daum)과 미리보기 수집기(카카오·페이스북)는 넣지 않는다.
const BLOCKED_SEO_BOTS = [
  "AhrefsBot",
  "SemrushBot",
  "DotBot",
  "MJ12bot",
  "DataForSeoBot",
  "BLEXBot",
  "Barkrowler",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: BLOCKED_SEO_BOTS, disallow: "/" },
      { userAgent: "*", allow: "/", disallow: "/api/" },
    ],
    sitemap: absoluteUrl("/sitemap.xml"),
    host: SITE_URL,
  };
}
