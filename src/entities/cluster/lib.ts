import {
  TILT_BALANCE_THRESHOLD,
  OUTLET_MAP,
  emptyDistribution,
  calcLeaningGroupRatios,
  calcTilt,
  countLeaningDistribution,
  OUTLET_ARTICLE_CAP,
  LEANING_ORDER,
  LEANING_GROUPS,
  LEANING_GROUP_ORDER,
  GROUP_BY_LEANING,
} from "@/entities/outlet/@x/cluster";
import type { Leaning, LeaningDistribution, LeaningGroup } from "@/entities/outlet/@x/cluster";
import type { ArticleWithOutlet } from "@/entities/article/@x/cluster";
import { kstMinuteOfDay, formatClockTime } from "@/shared/lib/format";
import type { ClusterSummary, ClusterDetail, ClusterStats, DaySummary } from "./model";
import { INDEX_MIN_ARTICLES, INDEX_MIN_OUTLETS } from "./model";

// 서버 쿼리(server/queries/clusters.ts) 결과를 받는 입력 형태.
// Prisma 결과가 구조적으로 호환되며, 여기(도메인 레이어)에서 DTO로 변환한다.
interface SummaryRow {
  id: string;
  representativeTitle: string;
  summary: string | null;
  bucketDate: Date;
  createdAt: Date;
  photoOnly: boolean;
  articles: { outletId: string; publishedAt: Date }[];
}

interface DetailRow extends SummaryRow {
  _count: { comments: number };
  articles: {
    id: string;
    title: string;
    url: string;
    publishedAt: Date;
    outletId: string;
    outlet: { name: string; domain: string; leaning: string };
  }[];
}

function leaningOf(outletId: string): Leaning {
  return OUTLET_MAP[outletId]?.leaning ?? "unknown";
}

function latestIso(times: number[], fallback: Date): string {
  return times.length > 0 ? new Date(Math.max(...times)).toISOString() : fallback.toISOString();
}

// @db.Date 컬럼은 UTC 자정 Date로 오므로 날짜 부분만 떼면 그대로 KST 기준일이 된다.
function toDateString(d: Date): string {
  return d.toISOString().slice(0, 10);
}

function sumDistribution(dist: LeaningDistribution): number {
  return Object.values(dist).reduce((s, n) => s + n, 0);
}

export function toClusterSummary(row: SummaryRow): ClusterSummary {
  const dist = countLeaningDistribution(row.articles.map((a) => a.outletId));
  const ratios = calcLeaningGroupRatios(dist);

  return {
    id: row.id,
    representativeTitle: row.representativeTitle,
    summary: row.summary,
    bucketDate: toDateString(row.bucketDate),
    articleCount: row.articles.length,
    countedArticleCount: sumDistribution(dist),
    outletCount: new Set(row.articles.map((a) => a.outletId)).size,
    latestPublishedAt: latestIso(
      row.articles.map((a) => a.publishedAt.getTime()),
      row.createdAt
    ),
    leaningDistribution: dist,
    leaningGroupRatios: ratios,
    tilt: calcTilt(ratios),
    photoOnly: row.photoOnly,
  };
}

export function toClusterDetail(row: DetailRow): ClusterDetail {
  const dist = countLeaningDistribution(row.articles.map((a) => a.outletId));

  const articles = row.articles.map((a) => {
    const meta = OUTLET_MAP[a.outletId];

    return {
      id: a.id,
      title: a.title,
      url: a.url,
      publishedAt: a.publishedAt.toISOString(),
      outlet: meta ?? {
        id: a.outletId,
        name: a.outlet.name,
        domain: a.outlet.domain,
        leaning: a.outlet.leaning as Leaning,
        leaningLabel: a.outlet.leaning,
      },
    };
  });

  const ratios = calcLeaningGroupRatios(dist);

  return {
    id: row.id,
    representativeTitle: row.representativeTitle,
    summary: row.summary,
    bucketDate: toDateString(row.bucketDate),
    articleCount: row.articles.length,
    countedArticleCount: sumDistribution(dist),
    outletCount: new Set(row.articles.map((a) => a.outletId)).size,
    latestPublishedAt: latestIso(
      row.articles.map((a) => a.publishedAt.getTime()),
      row.createdAt
    ),
    leaningDistribution: dist,
    leaningGroupRatios: ratios,
    tilt: calcTilt(ratios),
    photoOnly: row.photoOnly,
    articles,
    commentCount: row._count.comments,
  };
}

export function toDaySummary(
  row: { bucketDate: Date; clusterCount: number; articleCount: number },
  indexableClusterCount = 0
): DaySummary {
  return {
    date: toDateString(row.bucketDate),
    clusterCount: row.clusterCount,
    articleCount: row.articleCount,
    indexableClusterCount,
  };
}

export function toClusterStats(raw: {
  clusterCount: number;
  articleCount: number;
  indexableClusterCount: number;
  /** `counted`는 클러스터마다 매체당 상한을 적용해 합친 값(`findClusterStats`가 SQL로 센다) */
  outletCounts: { outletId: string; count: number; counted: number }[];
}): ClusterStats {
  const dist = emptyDistribution();
  for (const { outletId, counted } of raw.outletCounts) {
    dist[leaningOf(outletId)] += counted;
  }

  const dominantLeaning =
    LEANING_ORDER.filter((l) => l !== "unknown").sort((a, b) => dist[b] - dist[a])[0] ?? null;

  return {
    clusterCount: raw.clusterCount,
    indexableClusterCount: raw.indexableClusterCount,
    articleCount: raw.articleCount,
    leaningDistribution: dist,
    dominantLeaning: dist[dominantLeaning ?? "unknown"] > 0 ? dominantLeaning : null,
  };
}

/**
 * 등장한 진영 그룹(진보/중도/보수)의 수. `unknown`은 어느 그룹에도 속하지 않아 세지 않는다.
 */
export function countLeaningGroups(dist: LeaningDistribution): number {
  return LEANING_GROUP_ORDER.filter((g) => LEANING_GROUPS[g].some((l) => dist[l] > 0)).length;
}

/**
 * 한 진영만 다룬 이슈라면 그 진영. 진영이 둘 이상이거나 하나도 없으면(전부 미분류) null.
 *
 * 2026-12-28부터 "같은 진영 언론사 2곳 이상"이면 색인 대상이다. 그런 이슈는 편중 수치만으로는
 * 사실을 말하지 못한다 — 중도만 다룬 이슈의 `tilt`는 0이라 "균형"으로 읽히는데, 실제로는 진보·
 * 보수가 **둘 다 침묵한** 이슈다. 화면이 이 값을 보고 "균형" 대신 "중도만"이라고 적는다.
 */
export function soleLeaningGroup(dist: LeaningDistribution): LeaningGroup | null {
  const present = LEANING_GROUP_ORDER.filter((g) => LEANING_GROUPS[g].some((l) => dist[l] > 0));
  return present.length === 1 ? present[0] : null;
}

/**
 * 이 클러스터가 색인 대상인가. 기준의 근거는 `INDEX_MIN_ARTICLES` 주석에 있다.
 *
 * "진영 2개 이상 **또는** 같은 진영 2곳 이상"을 **"언론사 2곳 이상 + 분류된 진영 1개 이상"**으로
 * 적는다. 진영이 2개면 매체도 2곳 이상이라 둘은 같은 조건이다. 미분류(`unknown`) 매체도
 * `outletCount`에 들어가지만, DB의 `Outlet`이 전부 `OUTLETS`에 있어 실제로 생기지 않는다
 * (2026-12-28 확인). SQL도 같은 규칙으로 센다(`count(DISTINCT o.id)`) — 둘이 갈리지 않는다.
 *
 * **기사 전부가 사진 캡션이면 기준을 넘어도 뺀다**(2026-10-23). 매체 둘이 같은 장면의 캡션만
 * 낸 이슈는 "같은 사건, 세 갈래 제목"을 세울 본 기사가 없고, 페이지 본문이 남의 캡션 목록이다.
 * 실측으로 색인 대상 4,476개 중 18개였고(댓글 0) 그중 14개가 서울신문+천지일보다.
 *
 * DTO만 보고 판정하므로 상세 페이지는 **DB를 다시 치지 않는다.** sitemap은 1만 건을 전부
 * DTO로 만들 수 없어 같은 기준을 SQL로 표현한다(`findIndexableClusterRefs`) — 임계값은
 * 거기에도 이 상수를 넘겨 단일 출처를 유지한다.
 */
export function isIndexableCluster(
  cluster: Pick<
    ClusterSummary,
    "articleCount" | "outletCount" | "leaningDistribution" | "photoOnly"
  >
): boolean {
  return (
    !cluster.photoOnly &&
    cluster.articleCount >= INDEX_MIN_ARTICLES &&
    cluster.outletCount >= INDEX_MIN_OUTLETS &&
    countLeaningGroups(cluster.leaningDistribution) >= 1
  );
}

/**
 * `server/queries/clusters.ts`의 raw SQL에 그대로 넘기는 색인 기준.
 * `server/`는 이 상수들을 import할 수 없으므로 값이 여기서 흘러 들어간다.
 */
export const INDEX_CRITERIA = {
  minArticles: INDEX_MIN_ARTICLES,
  minOutlets: INDEX_MIN_OUTLETS,
  groupByLeaning: GROUP_BY_LEANING,
} as const;

/** `findClusterStats`에 넘기는 매체당 상한. `INDEX_CRITERIA`와 같은 이유로 값이 여기서 흘러 들어간다. */
export const STATS_OUTLET_ARTICLE_CAP = OUTLET_ARTICLE_CAP;

export interface CappedOutlet {
  outletId: string;
  outletName: string;
  articles: number;
  counted: number;
}

/**
 * 상한에 걸려 일부만 센 매체. 상세 페이지가 "N건 중 3건만 셌다"고 밝히는 근거다 —
 * 막대 라벨의 건수와 아래 열의 건수가 다른 이유를 화면이 스스로 말해야 한다.
 */
export function findCappedOutlets(articles: readonly ArticleWithOutlet[]): CappedOutlet[] {
  const perOutlet = new Map<string, { name: string; n: number }>();
  for (const a of articles) {
    const prev = perOutlet.get(a.outlet.id);
    perOutlet.set(a.outlet.id, { name: a.outlet.name, n: (prev?.n ?? 0) + 1 });
  }
  return [...perOutlet]
    .filter(([, { n }]) => n > OUTLET_ARTICLE_CAP)
    .sort((a, b) => b[1].n - a[1].n || a[0].localeCompare(b[0]))
    .map(([outletId, { name, n }]) => ({
      outletId,
      outletName: name,
      articles: n,
      counted: OUTLET_ARTICLE_CAP,
    }));
}

/**
 * 목록에서 **한 매체만 다룬 이슈**를 갈라낸다.
 *
 * 실측으로 클러스터의 61%가 단독 보도다. 그대로 섞어 놓으면 스크롤할수록 비교가 성립하지
 * 않는 카드만 나온다. **감추는 게 아니라 분류하는 것이다** — 호출한 쪽이 건수를 밝히고
 * 접어서 보여준다. → docs/agent/adsense-compliance.md
 */
/**
 * **이 페이지를 사이트에서 없애야 하는가.**
 *
 * `noindex`는 검색 색인에서만 빼고 사이트 순회는 막지 않는다. AdSense가 판정하는 대상은
 * 색인이 아니라 **사이트**이고, 2026-10-22 실측으로 전체 27,108개 중 **22,691개(84%)가
 * 기준 미달이면서 링크로 도달 가능**했다. 심사자가 둘러보면 대부분이 헤드라인 한 줄짜리다.
 * 크롤 예산도 이쪽에 쓰인다(Google이 아는 페이지가 사이트의 52%, 대기열 866개).
 *
 * **댓글이 달린 것은 남긴다.** Comment가 ON DELETE CASCADE라 사람이 쓴 글을 조용히
 * 버릴 수 없고, 댓글이 있다는 것 자체가 그 페이지에 사람의 기여가 있다는 뜻이다.
 *
 * → docs/agent/adsense-compliance.md의 P0-6
 */
export function shouldRemoveCluster(
  cluster: Pick<
    ClusterSummary,
    "articleCount" | "outletCount" | "leaningDistribution" | "photoOnly"
  > & {
    commentCount?: number;
  }
): boolean {
  if (isIndexableCluster(cluster)) return false;
  return (cluster.commentCount ?? 0) === 0;
}

/**
 * 목록을 **색인 기준으로** 가른다. 링크를 걸 수 있는 것과 그럴 수 없는 것의 경계다 —
 * `shouldRemoveCluster`로 404가 되는 페이지에 링크를 남기면 목록이 깨진 링크를 뿌린다.
 *
 * **"단독 보도"(언론사 1곳) 기준과 다른 집합이다.** 비색인인데 2개사 이상인 클러스터가
 * 3,254개(12%) 있어서, 단독 기준으로 가르면 그것들이 본 목록에 남아 404로 가는 링크가 된다.
 * 2026-10-22까지 있던 `partitionBySpread`가 그 기준이었고, 같은 실수를 다시 하지 않도록
 * 배럴에서 **제거했다.** 2026-12-28에 색인 기준이 "언론사 2곳 이상"으로 바뀐 뒤에도 두 집합은
 * 다르다 — 2개사가 1건씩 낸 2건짜리 이슈와 사진만으로 된 이슈는 여전히 비색인이다.
 *
 * 한 진영만 다룬 이슈(같은 진영 2곳 이상)는 **따로 칸을 두지 않고** `comparable`에 함께 둔다.
 * 다른 진영이 아무도 안 다뤘다는 것도 비교의 결과다.
 */
export function partitionByIndexable(clusters: ClusterSummary[]): {
  comparable: ClusterSummary[];
  thin: ClusterSummary[];
} {
  const comparable: ClusterSummary[] = [];
  const thin: ClusterSummary[] = [];
  for (const c of clusters) (isIndexableCluster(c) ? comparable : thin).push(c);
  return { comparable, thin };
}

/**
 * 진영 간 보도량이 가장 크게 갈린 이슈. 주간 리포트의 선별 규칙이다.
 *
 * `minArticles`를 색인 기준보다 높게 잡는 이유: 3~4건짜리는 한 건만 갈려도 ±75%p가 나와
 * 목록이 그런 것들로만 채워진다. 수치가 과장될 뿐 아니라 "여러 매체가 다뤘는데도 한쪽이
 * 압도했다"는 이 목록의 주장 자체가 성립하지 않는다.
 *
 * 하한은 **반영 기사 수**(`countedArticleCount`)로 잰다. 수집 기사 수로 재면 한 매체가 포토
 * 18건을 낸 매체 3곳짜리 이슈가 "20건"으로 통과해 1위에 올랐다(2026-10-23) — 상한으로 수치를
 * 깎아도 표본이 작다는 사실은 그대로라 ±75%p급으로 남는다.
 */
export function selectMostSplit(
  clusters: readonly ClusterSummary[],
  { minArticles, limit }: { minArticles: number; limit: number }
): ClusterSummary[] {
  return clusters
    .filter(
      (c) => c.countedArticleCount >= minArticles && Math.abs(c.tilt) >= TILT_BALANCE_THRESHOLD
    )
    .slice()
    .sort((a, b) => Math.abs(b.tilt) - Math.abs(a.tilt) || b.articleCount - a.articleCount)
    .slice(0, limit);
}

/** 진보·중도·보수가 모두 다룬 이슈를 보도량 순으로. 성향과 무관하게 무게가 실린 사건. */
export function selectMostShared(
  clusters: readonly ClusterSummary[],
  limit: number
): ClusterSummary[] {
  return clusters
    .filter((c) => countLeaningGroups(c.leaningDistribution) === LEANING_GROUP_ORDER.length)
    .slice()
    .sort((a, b) => b.articleCount - a.articleCount || Math.abs(a.tilt) - Math.abs(b.tilt))
    .slice(0, limit);
}

export interface LeaningColumn {
  group: LeaningGroup;
  /** 보도 시각 오름차순. 누가 먼저 썼는지 읽히도록. */
  articles: ArticleWithOutlet[];
  /** 같은 매체의 여러 건은 하나로 센다. */
  outletCount: number;
}

/**
 * 기사를 진보·중도·보수 세 열로 가른다. 상세 페이지가 "같은 사건, 세 갈래 제목"을
 * 나란히 세우는 근거다.
 *
 * **보도하지 않은 진영도 빈 열로 남긴다** — 침묵이 이 서비스가 보여주려는 것이라
 * 열을 감추면 주장이 사라진다. 명단에 없는 매체(`unknown`)는 어느 열에도 넣지 않는다.
 */
export function groupArticlesByLeaning(articles: readonly ArticleWithOutlet[]): LeaningColumn[] {
  return LEANING_GROUP_ORDER.map((group) => {
    const leanings: Leaning[] = LEANING_GROUPS[group];
    const inGroup = articles
      .filter((a) => leanings.includes(a.outlet.leaning))
      .sort((a, b) => a.publishedAt.localeCompare(b.publishedAt));

    return {
      group,
      articles: inGroup,
      outletCount: new Set(inGroup.map((a) => a.outlet.id)).size,
    };
  });
}

const MINUTES_PER_DAY = 24 * 60;

export interface LagDot {
  id: string;
  /** 트랙 좌측에서의 위치(%). KST 00:00이 0%, 24:00이 100%. */
  left: number;
  leaning: Leaning;
  outletName: string;
  /** "11:36" (KST) */
  time: string;
  /** 이 진영의 첫 보도. 점이 겹쳐도 어디서 시작했는지 남는다. */
  isFirst: boolean;
}

export interface LagLane {
  group: LeaningGroup;
  /** 보도 시각 오름차순 */
  dots: LagDot[];
  /** 이 진영의 첫 보도 시각("11:36"). 보도가 없으면 null */
  firstTime: string | null;
  /** 최초 보도와의 격차(분). 가장 먼저 쓴 진영은 0, 보도가 없으면 null */
  gapMinutes: number | null;
}

export interface LagGeometry {
  /** 화면에 세우는 순서 — 진보·중도·보수 (LeaningBar의 좌→우 스펙트럼과 같다) */
  lanes: LagLane[];
  /** 같은 lane 객체를 첫 보도가 이른 순으로. 시차는 순서대로 읽어야 문장이 된다 */
  ranked: LagLane[];
  /** 이 사건의 최초 보도. 성향을 아는 기사가 하나도 없으면 null */
  first: { time: string; outletName: string } | null;
}

/**
 * 진영별 보도 시차를 점 스트립의 기하로 옮긴다.
 *
 * 하루의 어느 시각에 누가 썼는지를 가로축 하나로 보여주는 것이 이 화면의 주장이므로,
 * **좌표는 KST 자정으로부터의 분**이다(절대 시각이 아니다 — 클러스터의 단위가 KST 하루다).
 * `calcBarGeometry`와 같은 이유로 JSX 밖에 둔다: 브라우저 없이 검증된다.
 *
 * 명단에 없는 매체(`unknown`)는 어느 레인에도 넣지 않는다 — 진영을 모르는 기사는 시차를
 * 말할 수 없다. 그래서 "최초 보도"도 아래 세 열과 **같은 모집단**에서 고른다.
 */
export function calcLagGeometry(articles: readonly ArticleWithOutlet[]): LagGeometry {
  const placed = articles
    .filter((a) => GROUP_BY_LEANING[a.outlet.leaning] !== undefined)
    .map((a) => ({ article: a, minute: kstMinuteOfDay(a.publishedAt) }))
    .sort((a, b) => a.article.publishedAt.localeCompare(b.article.publishedAt));

  const earliest = <T extends { minute: number }>(list: T[]): T | null =>
    list.reduce<T | null>((min, x) => (min === null || x.minute < min.minute ? x : min), null);

  const firstOverall = earliest(placed);

  const lanes: LagLane[] = LEANING_GROUP_ORDER.map((group) => {
    const inGroup = placed.filter(
      ({ article }) => GROUP_BY_LEANING[article.outlet.leaning] === group
    );
    const lead = earliest(inGroup);

    return {
      group,
      dots: inGroup.map(({ article, minute }) => ({
        id: article.id,
        left: (minute / MINUTES_PER_DAY) * 100,
        leaning: article.outlet.leaning,
        outletName: article.outlet.name,
        time: formatClockTime(minute),
        isFirst: minute === lead?.minute,
      })),
      firstTime: lead ? formatClockTime(lead.minute) : null,
      gapMinutes: lead && firstOverall ? lead.minute - firstOverall.minute : null,
    };
  });

  return {
    lanes,
    // 보도하지 않은 진영은 맨 뒤로. 침묵은 시차의 끝이 아니라 별도의 사실이다.
    ranked: [...lanes].sort((a, b) =>
      a.gapMinutes === null || b.gapMinutes === null
        ? Number(a.gapMinutes === null) - Number(b.gapMinutes === null)
        : a.gapMinutes - b.gapMinutes
    ),
    first: firstOverall
      ? {
          time: formatClockTime(firstOverall.minute),
          outletName: firstOverall.article.outlet.name,
        }
      : null,
  };
}
