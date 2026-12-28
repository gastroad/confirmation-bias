import { isValidBucketDate } from "@/shared/lib/bucket-date";
import { OUTLETS_PARAM } from "@/shared/config/search-params";

/**
 * `?date=2026-08-23` 값을 KST 기준일 Date로 파싱한다.
 * 서버(API 라우트)와 클라이언트가 같은 규칙을 쓰기 위한 순수 함수.
 * 형식이 어긋나거나 존재하지 않는 날짜면 undefined(= 날짜 필터 없음).
 *
 * `@db.Date` 컬럼과 맞추기 위해 UTC 자정 Date를 만든다.
 */
export function parseDateParam(value: string | undefined | null): Date | undefined {
  if (!value || !isValidBucketDate(value)) return undefined;
  return new Date(`${value}T00:00:00Z`);
}

/** 날짜별 페이지 경로. 목록의 날짜 축은 쿼리가 아니라 path로 둔다(canonical이 명확해진다). */
export function datePath(date: string, outletIds: string[] = []): string {
  const qs = outletIds.length > 0 ? `?${OUTLETS_PARAM}=${outletIds.join(",")}` : "";
  return `/d/${date}${qs}`;
}

/**
 * 달력 칸의 명암. 세 단계가 곧 "그날 읽을 것이 있는가"의 답이다.
 *
 * - `comparable` — 색인 기준을 넘긴(비교가 성립하는 — 한 진영만 다룬 이슈 포함) 이슈가 있는 날. 가장 선명하다
 * - `thin` — 클러스터는 있지만 비교할 만한 이슈가 없는 날
 * - `empty` — 클러스터가 아예 없는 날(수집·클러스터링 장애로 빈 날, 데이터 범위 밖)
 *
 * "비교 가능"은 따로 정의하지 않고 색인 기준(`indexableClusterCount`)을 그대로 따른다 —
 * 달력이 선명하게 칠한 날짜와 색인·광고가 붙는 날짜가 갈리지 않게 하려는 것이다.
 */
export type DayTone = "comparable" | "thin" | "empty";

export function dayTone(
  day: { clusterCount: number; indexableClusterCount: number } | undefined
): DayTone {
  if (!day || day.clusterCount === 0) return "empty";
  return day.indexableClusterCount > 0 ? "comparable" : "thin";
}

export interface CalendarCell {
  /** "YYYY-MM-DD" */
  date: string;
  day: number;
  tone: DayTone;
}

/** "2026-12-27" → "2026-12" */
export function monthOf(date: string): string {
  return date.slice(0, 7);
}

/** "2026-12" + 1 → "2027-01" */
export function shiftMonth(month: string, delta: number): string {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + delta, 1));
  return d.toISOString().slice(0, 7);
}

/** "2026-12" → "2026년 12월" */
export function formatMonthLabel(month: string): string {
  const [y, m] = month.split("-").map(Number);
  return `${y}년 ${m}월`;
}

/**
 * 한 달치 달력. 일요일로 시작하는 주 단위 행이고, 그달이 아닌 칸은 null이다.
 * UTC로 계산해 어느 시간대에서 렌더해도 같은 격자가 나온다(날짜 축은 KST 기준일 문자열이다).
 */
export function buildCalendarMonth(
  month: string,
  days: readonly { date: string; clusterCount: number; indexableClusterCount: number }[]
): (CalendarCell | null)[][] {
  const [y, m] = month.split("-").map(Number);
  const byDate = new Map(days.map((d) => [d.date, d]));
  const firstWeekday = new Date(Date.UTC(y, m - 1, 1)).getUTCDay();
  const length = new Date(Date.UTC(y, m, 0)).getUTCDate();

  const cells: (CalendarCell | null)[] = Array.from({ length: firstWeekday }, () => null);
  for (let day = 1; day <= length; day++) {
    const date = `${month}-${String(day).padStart(2, "0")}`;
    cells.push({ date, day, tone: dayTone(byDate.get(date)) });
  }
  while (cells.length % 7 !== 0) cells.push(null);

  const weeks: (CalendarCell | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}
