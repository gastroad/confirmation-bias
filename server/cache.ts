// 캐시 수명과 태그를 여기서 관리한다. 실제 캐싱은 **DTO 경계**(API 라우트·서버 컴포넌트)에서 건다.
//
// 쿼리 레벨(Prisma row)에 걸면 안 된다 — `unstable_cache`는 반환값을 JSON 직렬화하므로
// `Date`가 문자열로 돌아와 `row.publishedAt.getTime()` 같은 호출이 깨진다.
// DTO는 이미 ISO 문자열이라 직렬화가 안전하다.
//
// 페이지 단위 `revalidate`를 쓰지 않는 이유: 헤더가 세션(쿠키)을 읽는 순간 모든 페이지가
// 동적이 되어 무력화된다. Neon은 compute-hour 과금이라 왕복 횟수 자체를 줄여야 한다.
//
// **데이터는 하루 한 번만 바뀐다**(cluster-daily, KST 05:00). 그래서 시간이 아니라 "바뀌었다는
// 통보"로 캐시를 비운다 → docs/agent/caching.md의 "바뀔 때만 비운다".

/**
 * **DTO 모양이 바뀌면 이 값을 올린다.**
 *
 * `unstable_cache` 키에는 인자만 들어가고 반환 타입은 들어가지 않는다. DTO에 필드를
 * 추가·삭제해도 키가 그대로면 배포 후에도 **옛 모양의 응답이 계속 서빙된다**. 확정 데이터는
 * 만료가 없으므로(아래 `CACHE_TTL.archive`) 키를 올리지 않으면 영영 옛 모양이다.
 * 실제로 2026-08-25에 `tilt`·`outletCount`를 추가하면서 프로덕션에서 이 일이 났다.
 *
 * 키마다 인자가 달라 캐시 항목도 갈리므로(`?date=` 유무 등) 일부만 멀쩡해 보일 수 있다.
 * 배포 직후 한 경로만 확인하고 넘어가면 놓친다.
 *
 * DB 장애 뒤 캐시가 옛 값에 고착됐을 때도 이 값을 올려 키째 갈아 끼운다(v8, 2026-12-28).
 * v9: 태그를 `daily`·`archive`·`day:*`로 나누고 확정 데이터의 만료를 없앴다(2026-12-28).
 * v10: `DaySummary`에 `indexableClusterCount`(달력의 명암)를 실었다(2026-12-28).
 */
export const DTO_VERSION = "v10";

/**
 * 캐시 태그. 무효화는 `/api/revalidate`(cluster-daily가 호출)와 관리자 차단 액션이 한다.
 *
 * - `daily` — **날짜 축이나 여러 날짜에 걸친 집계.** 새 날짜가 생기면 바뀐다: 날짜 목록·최신 날짜,
 *   주간 리포트, 언론사 통계, sitemap. 매일 클러스터링 직후 비운다.
 * - `archive` — **한 번 클러스터링되면 굳는 데이터.** 상세, 날짜별 목록·통계·요약. 지난 날짜는
 *   다시 클러스터링하지 않으므로(`cluster:day`는 클러스터가 없는 날짜만 돈다) 바뀌는 경우는
 *   저작권 차단과 백필 스크립트뿐이다. 그때만 통째로 비운다.
 * - `day:YYYY-MM-DD` — `archive` 중 그 날짜 것만. 그 날짜가 (처음) 클러스터링될 때 비운다 —
 *   장애 뒤 빈 날짜를 채우면 그 날짜 페이지가 404에서 살아나야 한다.
 */
export const CACHE_TAGS = { daily: "daily", archive: "archive" } as const;

const DAY_TAG = /^day:\d{4}-\d{2}-\d{2}$/;

export function dayTag(date: string): string {
  const tag = `day:${date}`;
  if (!DAY_TAG.test(tag)) throw new Error(`날짜 형식이 YYYY-MM-DD가 아님: ${date}`);
  return tag;
}

/** `/api/revalidate`가 받는 태그. 이 밖의 값을 받으면 남이 아무 캐시나 비워 DB를 깨울 수 있다. */
export function isRevalidatableTag(tag: unknown): tag is string {
  return (
    typeof tag === "string" &&
    (tag === CACHE_TAGS.daily || tag === CACHE_TAGS.archive || DAY_TAG.test(tag))
  );
}

export const CACHE_TTL = {
  /**
   * 확정 데이터. **만료하지 않는다** — 바뀌는 순간에 태그로 비운다.
   * 시간 만료를 두면 크롤러가 다시 올 때마다 DB를 깨운다(2026-12-28 실측: 크롤러 요청이 5분 안에
   * 계속 들어와 Neon compute가 98% 깨어 있었다).
   */
  archive: false,
  /**
   * 날짜 축·집계. 정상이면 매일 클러스터링 직후 비워진다. 24시간은 **비우기 요청이 실패했을 때의
   * 안전망**이다 — 그래도 다음 날이면 새 날짜가 보인다.
   */
  daily: 60 * 60 * 24,
} as const;

/**
 * 날짜 하나에 묶인 데이터의 캐시 정책. 날짜가 있으면 확정 데이터(`archive` + `day:*`, 만료 없음),
 * 없으면 전 기간에 걸친 값이라 새 날짜마다 바뀐다(`daily`).
 * `date`는 "YYYY-MM-DD" 또는 그 날짜의 ISO 문자열.
 */
export function cachePolicyFor(date: string | undefined): {
  revalidate: number | false;
  tags: string[];
} {
  if (!date) return { revalidate: CACHE_TTL.daily, tags: [CACHE_TAGS.daily] };
  return { revalidate: CACHE_TTL.archive, tags: [CACHE_TAGS.archive, dayTag(date.slice(0, 10))] };
}
