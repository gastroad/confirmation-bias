# 캐싱

**도입 2026-08-24.** 목적은 응답 속도보다 **Neon compute 절감**이다. Neon은 compute-hour 과금이라
DB 왕복 횟수가 곧 비용이다.

## 페이지 단위 `revalidate`를 쓰지 않는 이유

헤더의 프로필 메뉴가 모든 페이지에서 세션(쿠키)을 읽는다. **쿠키를 읽는 순간 페이지는 동적이
되어 `export const revalidate`가 무력화된다.** 그래서 페이지가 아니라 **데이터**를 캐시한다.

## 캐시는 DTO 경계에 건다 — 쿼리 레벨이 아니라

`unstable_cache`는 **반환값을 JSON 직렬화한다.** Prisma row를 그대로 캐시하면 `Date`가 문자열로
돌아와 이런 게 깨진다:

```
TypeError: e.bucketDate.toISOString is not a function
```

DTO(`toClusterSummary` 등)는 이미 ISO 문자열이라 직렬화가 안전하다. 그래서 **`server/queries/*`는
캐시하지 않고**, API 라우트·서버 컴포넌트에서 DTO로 바꾼 뒤 캐시한다.

`Date`를 주고받아야 하면 ISO 문자열로 바꿔 경계를 넘긴다(`src/app/_day-nav-data.ts` 참고).

## DTO 모양이 바뀌면 `DTO_VERSION`을 올린다

**캐시 키에는 인자만 들어가고 반환 타입은 들어가지 않는다.** DTO에 필드를 추가·삭제해도 키가
그대로면 배포 후에도 **옛 모양의 응답이 계속 서빙된다**(확정 데이터는 만료가 없으므로 영영). 새 클라이언트가 없는
필드를 읽어 `undefined`가 되고, 화면에는 `NaN`이나 빈칸이 뜬다.

`server/cache.ts`의 `DTO_VERSION`을 모든 `unstable_cache` 키에 넣어 뒀다. DTO를 바꾸는 PR은
이 값을 함께 올린다.

```ts
export const DTO_VERSION = "v10";
// ...
unstable_cache(fn, ["clusters-page", DTO_VERSION], { ... });
```

### 2026-08-25 사고

`ClusterSummary`에 `tilt`·`outletCount`를 추가하면서 키를 올리지 않아 프로덕션 목록이
`보수 +NaN`으로 떴다. 배포 검증 때 `/api/clusters`만 확인했는데 **홈이 실제로 부르는 건
`/api/clusters?date=YYYY-MM-DD`였고, 인자가 다르면 캐시 항목도 다르다.** 앞의 것은 아무도
채운 적이 없어 새로 계산돼 멀쩡했고, 뒤의 것만 옛 모양이었다.

- 배포 후에는 **화면이 실제로 부르는 URL**로 확인한다. 파라미터 없는 요청은 다른 캐시 항목이다.
- 지금은 확정 데이터에 만료가 없다 — 키를 올리지 않으면 **깨진 화면이 저절로 낫지 않는다.**

### 2026-12-28 — DB 장애 뒤 캐시가 옛 값에 고착됐다

Neon quota 초과(12-19~)로 DB가 모든 쿼리를 거부하는 동안 사이트는 stale 캐시로 버텼다. 그런데
**DB가 돌아온 뒤에도** 홈·`/api/days`가 TTL(1시간)을 한참 넘겨 12-19에 머물렀다(DB에는 12-27까지
있었다). 데이터를 바꾼 게 아니라도 키를 갈아 끼우는 것이 배포 한 번으로 확실히 푸는 길이라
`DTO_VERSION`을 v7 → **v8**로 올렸다. 대가는 모든 항목이 한 번씩 DB를 다시 친다는 것이다.

## 바뀔 때만 비운다 (2026-12-28)

**데이터는 하루 한 번만 바뀐다**(cluster-daily, KST 05:00). 그런데 예전엔 시간 만료(1~6시간)로만
갱신했다 — 바뀌지 않은 데이터를 1~6시간마다 DB에서 다시 읽은 것이다. 그 재조회의 대부분은
크롤러가 일으켰고(11시간에 함수 실행 1,498회), 5분 안에 계속 들어오는 요청 때문에 Neon compute가
98% 깨어 있었다 → [infrastructure.md](./infrastructure.md)의 "compute quota 소진".

그래서 **시간이 아니라 "바뀌었다"는 통보로** 비운다.

| 태그             | 무엇                                                               | 만료     | 누가 비우나                                      |
| ---------------- | ------------------------------------------------------------------ | -------- | ------------------------------------------------ |
| `archive`        | **확정 데이터** — 상세, 날짜별 목록·통계, 그 날짜의 건수           | **없음** | 저작권 차단(관리자) · 백필 스크립트              |
| `day:YYYY-MM-DD` | `archive` 중 그 날짜 것                                            | 없음     | cluster-daily — 그 날짜가 (처음) 클러스터링될 때 |
| `daily`          | **날짜 축·기간 집계** — 날짜 목록·최신 날짜, 주간, 언론사, sitemap | 24시간   | cluster-daily — 매일                             |

- **지난 날짜는 다시 클러스터링하지 않는다.** `cluster:day`는 클러스터가 없는 날짜만 돈다
  (→ `server/clustering/catch-up.ts`). 그래서 한번 생긴 상세·날짜 목록은 굳는다. 댓글은 캐시하지
  않으므로 여기 없다.
- **`day:*` 태그가 필요한 이유.** 아직 클러스터링되지 않은 날짜를 누가 먼저 열면 "0건"이 만료 없이
  캐시된다. 그 날짜가 나중에 클러스터링되면(장애 뒤 따라잡기 포함) 그 태그를 비워야 살아난다.
- **앞뒤 날짜는 확정 데이터에 넣지 않는다.** 새 날짜가 생기면 어제 페이지의 "다음 날"이 바뀐다.
  그래서 `getDayNav`는 그 날짜의 건수(만료 없음)와 날짜 목록(`daily`)을 따로 받아 앞뒤를 계산한다
  (`adjacentBucketDates`). 지난 날짜 페이지가 매일 DB를 다시 치지 않는다.
- **`daily`의 24시간은 안전망이다.** 비우기 요청이 실패해도 다음 날이면 새 날짜가 보인다.
  확정 데이터에는 안전망이 없다 — 그래서 백필 스크립트가 끝에 직접 비운다.

### 흐름

```
cluster-daily (GitHub Actions)
  ├─ Cluster                  — DB에 직접 쓴다. 앱은 모른다
  ├─ Prune old embeddings
  └─ Refresh site cache       — npm run cache:refresh (scripts/refresh-cache.ts)
       ├─ 최근 36시간 안에 생긴 클러스터의 날짜를 고른다
       ├─ POST /api/revalidate  {tags: ["daily", "day:…"]}   ← Bearer REVALIDATE_SECRET
       └─ 홈·/api/days·/weekly·/outlets·/sitemap.xml·/d/<날짜>, 그리고 sitemap에 오른 새 상세를 미리 연다
```

- **채우기까지 파이프라인이 한다.** 클러스터링 때문에 DB가 어차피 깨어 있는 시간이다. 비워만 두면
  크롤러가 낮에 하나씩 채우며 그때마다 DB를 깨운다.
- `/api/revalidate`는 `revalidateTag(tag, { expire: 0 })` — 즉시 만료다. `"max"`(stale-while-revalidate)로
  두면 바로 뒤의 채우기 요청이 옛 값을 받아 간다(Next 문서도 외부 웹훅엔 이걸 권한다).
- 토큰이 없으면 503, 틀리면 401, 허용한 태그(`daily`·`archive`·`day:YYYY-MM-DD`) 밖의 값이 하나라도
  있으면 400이다. 남이 캐시를 마음대로 비우면 그게 곧 DB를 깨우는 수단이 된다.
- **상세는 sitemap에 오른 것만 채운다.** 나머지는 색인 기준 미달이라 404다. 처음엔 새 클러스터
  전부를 열었는데 1,400개 중 1,261개가 404였고 113초가 걸렸다 → 139개만 열어 4.8초(로컬 실측).
- 36시간인 이유: 앞 실행이 비우기에서 실패해도 다음 날 실행이 그 날짜까지 다시 비운다.

### 손으로 비우기

```bash
npm run cache:refresh -- --dry-run        # 비울 태그·채울 URL만
npm run cache:refresh                     # 최근 36시간에 생긴 날짜
npm run cache:refresh -- --all            # archive까지 통째로 — 백필이 비우기에 실패했을 때
npm run cache:refresh -- --since-hours=72
```

로컬 `.env`에 `REVALIDATE_SECRET`이 있어야 한다(Vercel 프로덕션 환경변수·GitHub Secret과 같은 값).
`NEXT_PUBLIC_SITE_URL`이 있으면 그 사이트를 비운다 — 기본은 프로덕션이다.

**백필 스크립트**(`backfill:summary`·`backfill:titles`·`backfill:photo-only`)는 `--dry-run`이 아니면
끝에 `archive`·`daily`를 비운다. 토큰이 없으면 경고하고 실패 코드로 끝난다 — 고친 값이 화면에
안 보이는 채로 조용히 끝나면 안 된다.

### 예전 — 태그는 있었지만 아무도 비우지 않았다 (2026-10-22 발견)

`"clusters"`·`"days"` 태그가 9곳에 선언돼 있었지만 `revalidateTag` 호출이 한 줄도 없었다. 유일한
갱신 수단이 시간 만료였고, 정적 프리렌더된 `sitemap.xml`은 빌드 시점 값으로 **45일간 고정**됐었다
→ [adsense-compliance.md](./adsense-compliance.md)의 P0-7. sitemap은 그 뒤로 `force-dynamic`이다.

```bash
# 라이브 sitemap이 언제 렌더된 것인지 — 홈 엔트리의 lastmod가 곧 렌더 시각이다
curl -s https://www.confirmationbias.app/sitemap.xml | grep -A1 '<loc>https://www.confirmationbias.app</loc>'
```

## 어디에 무엇을

| 위치                             | 캐시 대상                                    | 태그                                          |
| -------------------------------- | -------------------------------------------- | --------------------------------------------- |
| `src/app/clusters/[id]/page.tsx` | 상세 DTO                                     | `archive`                                     |
| `src/app/_cluster-data.ts`       | 목록 · 집계 DTO                              | 날짜 있으면 `archive`+`day:*`, 없으면 `daily` |
| `src/app/_day-nav-data.ts`       | 날짜 목록(`/api/days`도 이것) · 그 날짜 건수 | `daily`+`archive` · `archive`+`day:*`         |
| `src/app/weekly/_data.ts`        | 주간 리포트                                  | `daily`                                       |
| `src/app/outlets/_data.ts`       | 언론사 통계 · 프로필                         | `daily`                                       |
| `src/app/sitemap.ts`             | 사이트맵 항목                                | `daily`                                       |

태그·만료는 `server/cache.ts`(`CACHE_TAGS`·`CACHE_TTL`·`cachePolicyFor`)에 모아 둔다. 날짜에 따라
태그가 달라지는 캐시는 호출할 때 `unstable_cache`를 감싼다 — 키는 인자로 갈리므로 감싸는 위치와 무관하다.

### 목록·집계 캐시는 라우트가 아니라 `_cluster-data.ts`에 있다 (2026-10-22 이동)

전엔 `api/clusters/route.ts`·`api/clusters/stats/route.ts`가 각자 `unstable_cache`를 들고
있었다. 첫 화면을 서버에서 그리기 시작하면서(→ [adsense-compliance.md](./adsense-compliance.md)의
P0-5) **서버 컴포넌트와 API 라우트가 같은 데이터를 쓰게** 됐는데, 캐시가 라우트 파일 안에
있으면 두 경로가 각자 캐시 항목을 만들어 같은 값을 DB에서 두 번 읽는다.

키(`clusters-page`·`clusters-stats`)와 TTL은 그대로 옮겼으므로 **캐시 항목은 갈리지 않는다.**
`_feed-seed.ts`(SSR)와 두 라우트가 이 한 모듈을 부른다.

**댓글은 캐시하지 않는다** — 작성 즉시 보여야 한다.

상세 페이지는 두 겹이다: `unstable_cache`(요청 간) + React `cache`(요청 안 중복 제거 —
`generateMetadata`와 렌더가 같은 값을 쓴다).

## 세션 왕복 단축

측정해보니 **병목은 DB가 아니라 세션 조회였다.** DB를 전혀 안 치는 `/privacy`가 85ms였다.
SDK가 세션을 확인하려고 인증 서버를 왕복하기 때문이다.

세션 쿠키가 **아예 없으면** 결과가 null인 게 확실하므로 왕복하지 않는다
(`server/session-cookie.ts`). 방문자 대부분이 비로그인이라 체감이 크다.

```
/privacy 비로그인:  85ms → 5ms
```

⚠️ **쿠키 이름에 `__Secure-` 접두어가 붙는다**(HTTPS). 처음에 `startsWith`로 짚었다가 **로그인한
사용자가 비로그인으로 보이는** 버그를 냈다. 화면상 조용히 틀리는 종류라 `session-cookie.test.ts`가
회귀를 막는다.

## 실측 (프로덕션 빌드, 2026-08-24)

| 엔드포인트            | 첫 요청 | 이후        |
| --------------------- | ------- | ----------- |
| `/api/clusters`       | 167ms   | **1.4~4ms** |
| `/api/days`           | 82ms    | **0.9~2ms** |
| `/privacy` (비로그인) | 85ms    | **5ms**     |

## 하지 않은 것: Cache Components

Next 16은 `use cache`(= `cacheComponents: true`)를 권한다. **시도했다가 되돌렸다.**

켜면 세그먼트 설정(`dynamic`·`revalidate`)이 전부 금지되고, `cookies()`를 읽는 모든 페이지를
`<Suspense>`로 재구조화해야 하며, Server Component의 `new Date()`도 에러가 된다. 앱 전체의
렌더링 모델을 바꾸는 전환이라 **"DB 왕복을 줄인다"는 이 작업의 목적에 비해 수단이 크다.**

`unstable_cache`는 deprecated 표시가 있지만 Next 16에서 동작한다. Cache Components 전환은
별도 과제로 남긴다.
