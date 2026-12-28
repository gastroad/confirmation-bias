import { getDaySummaries } from "../../_day-nav-data";

// 날짜 축은 새 날짜가 생길 때만 바뀐다(`daily` 태그 — cluster-daily가 비운다).
// 날짜 내비게이션과 같은 캐시 항목을 쓴다 → src/app/_day-nav-data.ts
export async function GET() {
  return Response.json(await getDaySummaries());
}
