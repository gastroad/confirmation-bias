import { formatBucketDate, toBucketDate } from "./bucket";

/**
 * cron 기본 실행이 되돌아보는 날짜 수(어제 포함). 이 창 안에서 **기사는 있는데 클러스터가 0개인**
 * 날짜를 전부 클러스터링한다.
 *
 * "어제 하나만" 돌던 동안 두 경로로 날짜가 영영 빠졌다(2026-12-28 진단).
 * - **cron 지연이 KST 자정을 넘긴다.** 2026-12-01 20:00Z 예약이 19시간 밀려 12-02 15:52Z
 *   (KST 12-03 00:52)에 돌았고, "어제"가 12-02로 계산되어 12-01은 클러스터링되지 않았다.
 *   GitHub Actions `schedule`에는 SLA가 없다 → docs/agent/collection-reliability.md
 * - **실행이 며칠 연속 실패한다.** Neon quota 초과로 11-22~11-30이 통째로 실패했고, 복구된
 *   뒤에도 그 날짜들을 다시 돌리는 경로가 없었다.
 *
 * 14일인 이유: 실측 최장 공백이 10일(11-22~12-01)이다. 넉넉히 두 주.
 */
export const CATCH_UP_DAYS = 14;

const DAY_MS = 24 * 60 * 60 * 1000;

/** `now` 기준 닫힌 KST 날짜 중 최근 `days`일 — 어제가 `to`다. 오늘은 아직 열려 있어 넣지 않는다. */
export function catchUpRange(now: Date, days: number = CATCH_UP_DAYS): { from: Date; to: Date } {
  if (!Number.isInteger(days) || days < 1) {
    throw new Error(`따라잡기 창은 1 이상의 정수여야 합니다: ${days}`);
  }
  const to = new Date(toBucketDate(now).getTime() - DAY_MS);
  return { from: new Date(to.getTime() - (days - 1) * DAY_MS), to };
}

/**
 * 기사는 있는데 클러스터가 없는 **닫힌** 날짜(`now` 기준 KST 오늘은 뺀다). **이미 클러스터가 있는 날짜는 다시 돌리지 않는다** —
 * `clusterDay`는 그 날짜의 클러스터를 새 id로 재생성하므로 색인된 URL이 404가 된다.
 * 클러스터가 0개인 날짜는 잃을 URL이 없어 언제 돌려도 안전하다.
 */
export function unclusteredDays(articleDays: Date[], clusteredDays: Date[], now: Date): Date[] {
  // 오늘을 넣으면 반쯤 찬 하루가 굳고, 그 뒤엔 "클러스터 있음"이라 다시 돌지 않는다.
  // `--all --missing-only`가 2026-12-28 복구 중에 오늘까지 골랐다.
  const today = toBucketDate(now).getTime();
  const done = new Set(clusteredDays.map(formatBucketDate));
  const seen = new Set<string>();
  return articleDays
    .filter((d) => {
      if (d.getTime() >= today) return false;
      const key = formatBucketDate(d);
      if (done.has(key) || seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .sort((a, b) => a.getTime() - b.getTime());
}
