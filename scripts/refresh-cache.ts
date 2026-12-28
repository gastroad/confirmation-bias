import { db } from "../server/db";
import { dayTag } from "../server/cache";
import { formatBucketDate } from "../server/clustering/bucket";
import { revalidateSiteCache, siteOrigin } from "../server/site-cache";

// 클러스터링이 끝난 뒤 사이트 캐시를 비우고 다시 채운다. cluster-daily가 클러스터링 직후 돌린다.
//
//   npm run cache:refresh                    # 최근 36시간 안에 만들어진 클러스터의 날짜
//   npm run cache:refresh -- --all           # 확정 캐시까지 통째로(백필·차단 뒤 수동 복구)
//   npm run cache:refresh -- --dry-run       # 비울 태그와 채울 URL만 출력
//
// 왜: 확정 데이터(상세·날짜별 목록)는 만료가 없고 날짜 축은 하루 캐시다. 새 날짜가 생겼다는
// 통보가 없으면 사이트는 모른다. 그리고 **채우기까지 여기서 한다** — 클러스터링 때문에 어차피 DB가
// 깨어 있는 시간이라, 크롤러가 낮에 하나씩 채우며 DB를 깨우는 것보다 싸다.
// → docs/agent/caching.md의 "바뀔 때만 비운다"
//
// 36시간인 이유: 앞 실행이 클러스터링 뒤에 실패해 비우기를 못 했어도 다음 날 실행이 그 날짜까지
// 다시 비운다. 같은 날짜를 두 번 비우는 비용은 페이지 몇 개를 다시 읽는 것뿐이다.

const DEFAULT_SINCE_HOURS = 36;
const CONCURRENCY = 4;
const TIMEOUT_MS = 30_000;

function parseArgs(argv: string[]) {
  const flags = new Map<string, string>();
  for (const a of argv) {
    const m = /^--([^=]+)(?:=(.*))?$/.exec(a);
    if (m) flags.set(m[1], m[2] ?? "true");
  }
  const sinceHours = flags.has("since-hours")
    ? Number(flags.get("since-hours"))
    : DEFAULT_SINCE_HOURS;
  if (!Number.isFinite(sinceHours) || sinceHours <= 0) {
    throw new Error(`--since-hours는 양수여야 합니다: ${flags.get("since-hours")}`);
  }
  return { all: flags.get("all") === "true", dryRun: flags.get("dry-run") === "true", sinceHours };
}

async function warm(paths: string[]) {
  const origin = siteOrigin();
  const statuses = new Map<number, number>();
  const failures: string[] = [];
  let i = 0;
  async function worker() {
    while (i < paths.length) {
      const path = paths[i++];
      try {
        const res = await fetch(origin + path, {
          headers: { "user-agent": "confirmation-bias-cache-warmer" },
          signal: AbortSignal.timeout(TIMEOUT_MS),
        });
        await res.arrayBuffer();
        statuses.set(res.status, (statuses.get(res.status) ?? 0) + 1);
        if (res.status >= 500) failures.push(`${res.status} ${path}`);
      } catch (e) {
        failures.push(`ERR ${path} (${(e as Error).message})`);
      }
    }
  }
  await Promise.all(Array.from({ length: CONCURRENCY }, worker));
  return { statuses, failures };
}

async function indexedClusterIds(): Promise<Set<string>> {
  const res = await fetch(`${siteOrigin()}/sitemap.xml`, {
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) throw new Error(`sitemap.xml HTTP ${res.status}`);
  const xml = await res.text();
  return new Set([...xml.matchAll(/\/clusters\/([0-9a-f-]{36})</g)].map((m) => m[1]));
}

async function main() {
  const { all, dryRun, sinceHours } = parseArgs(process.argv.slice(2));
  const since = new Date(Date.now() - sinceHours * 60 * 60 * 1000);

  const clusters = await db.cluster.findMany({
    where: { createdAt: { gte: since } },
    select: { id: true, bucketDate: true },
  });
  const dates = [...new Set(clusters.map((c) => formatBucketDate(c.bucketDate)))].sort();

  if (!all && dates.length === 0) {
    console.log(`최근 ${sinceHours}시간 안에 만들어진 클러스터가 없습니다. 비울 것이 없습니다.`);
    return;
  }

  // archive를 비우면 day:*는 그 안에 포함된다.
  const tags = all ? ["daily", "archive"] : ["daily", ...dates.map(dayTag)];
  // 홈·날짜 목록·집계가 먼저다 — 사람과 크롤러가 가장 먼저 여는 곳이다.
  const paths = [
    "/",
    "/api/days",
    "/weekly",
    "/outlets",
    "/sitemap.xml",
    ...dates.map((d) => `/d/${d}`),
  ];

  console.log(`🧹 ${siteOrigin()} — 태그 ${tags.join(", ")}`);
  console.log(
    `   날짜 ${dates.length}개${dates.length ? ` (${dates.join(", ")})` : ""} · 새 클러스터 ${clusters.length}개`
  );
  if (dryRun) {
    console.log("\n⚠️  DRY RUN — 비우지도 채우지도 않았습니다.");
    return;
  }

  const r = await revalidateSiteCache(tags);
  if (!r.ok) {
    throw new Error(
      r.reason === "no-secret"
        ? "REVALIDATE_SECRET이 없습니다(GitHub Secret·로컬 .env)."
        : `캐시 비우기 실패 HTTP ${r.status}: ${r.body}`
    );
  }

  const started = Date.now();
  const first = await warm(paths);
  // 상세는 **sitemap에 오른 것만** 채운다. 나머지는 색인 기준 미달이라 404이고 크롤러에게 알리지
  // 않은 URL이다 — 채워 봐야 쓰이지 않는다(2026-12-28 실측: 새 클러스터 1,400개 중 1,261개가 404).
  // 색인 기준을 여기서 다시 쓰지 않으려고 방금 채운 sitemap을 읽는다.
  const listed = await indexedClusterIds();
  const details = clusters.filter((c) => listed.has(c.id)).map((c) => `/clusters/${c.id}`);
  const second = await warm(details);
  const statuses = new Map(first.statuses);
  for (const [k, n] of second.statuses) statuses.set(k, (statuses.get(k) ?? 0) + n);
  const failures = [...first.failures, ...second.failures];
  const summary = [...statuses].map(([s, n]) => `${s}×${n}`).join(" · ");
  console.log(
    `   채움 ${((Date.now() - started) / 1000).toFixed(1)}초 — 상세 ${details.length}개 포함 · ${summary}`
  );
  if (failures.length > 0) {
    console.error(`\n❌ 실패 ${failures.length}건:\n   ${failures.slice(0, 20).join("\n   ")}`);
    process.exitCode = 1;
  } else {
    console.log("✅ 캐시를 비우고 다시 채웠습니다.");
  }
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => db.$disconnect());
