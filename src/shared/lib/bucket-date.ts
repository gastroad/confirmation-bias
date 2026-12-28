// 클러스터 목록의 날짜 축은 "YYYY-MM-DD" 문자열로 다룬다(KST 기준일).
// 파이프라인 쪽 Date 변환은 server/clustering/bucket.ts에 있지만, UI 레이어는 server/를
// import할 수 없으므로(FSD) 문자열을 다루는 최소한의 유틸만 여기 둔다.

const PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAYS = ["일", "월", "화", "수", "목", "금", "토"] as const;

export function isValidBucketDate(value: string): boolean {
  if (!PATTERN.test(value)) return false;
  const d = new Date(`${value}T00:00:00Z`);
  // 2026-02-31 처럼 형식은 맞지만 없는 날짜를 거른다.
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === value;
}

/**
 * "2026-08-23" → "2026년 8월 23일 (토)".
 *
 * 연도를 조건부로 감추지 않는 이유: 서버와 클라이언트가 "올해"를 다르게 볼 수 있어
 * hydration 불일치가 난다. UTC 기준으로 계산해 어느 시간대에서 렌더해도 같은 문자열이 나온다.
 */
export function formatBucketDateLabel(value: string): string {
  const d = new Date(`${value}T00:00:00Z`);
  return `${d.getUTCFullYear()}년 ${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일 (${WEEKDAYS[d.getUTCDay()]})`;
}

/**
 * "2026-08-23" → "2026.08.24" 형태의 자릿수 고정 표기.
 * 날짜가 이 서비스의 단위이자 페이지의 이름이라, 모노 서체로 크게 세우는 자리에 쓴다.
 */
export function formatBucketDateNumeric(value: string): string {
  const d = new Date(`${value}T00:00:00Z`);
  const mm = String(d.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(d.getUTCDate()).padStart(2, "0");
  return `${d.getUTCFullYear()}.${mm}.${dd}`;
}

/** "2026-08-23" → "토". UTC로 계산해 어느 시간대에서 렌더해도 같은 값이 나온다. */
export function bucketDateWeekday(value: string): string {
  return WEEKDAYS[new Date(`${value}T00:00:00Z`).getUTCDay()];
}

/** "2026-08-23" → "8월 23일". 카드처럼 폭이 좁은 곳에서 쓴다. */
export function formatBucketDateShort(value: string): string {
  const d = new Date(`${value}T00:00:00Z`);
  return `${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
}

export function shiftBucketDate(value: string, days: number): string {
  const d = new Date(`${value}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * 데이터가 있는 날짜들("YYYY-MM-DD", 순서 무관) 중 `value`의 바로 앞(과거)·뒤(미래) 날짜.
 * `value` 자체가 목록에 없어도 가장 가까운 앞뒤를 찾는다. 문자열 비교가 곧 날짜 비교다.
 */
export function adjacentBucketDates(
  dates: string[],
  value: string
): { prev: string | null; next: string | null } {
  let prev: string | null = null;
  let next: string | null = null;
  for (const d of dates) {
    if (d < value && (prev === null || d > prev)) prev = d;
    if (d > value && (next === null || d < next)) next = d;
  }
  return { prev, next };
}
