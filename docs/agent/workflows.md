# Workflows

## 뉴스 수집 → 클러스터링 파이프라인

수집과 클러스터링은 **분리**되어 있다(주기가 다르다).

```bash
# 1. RSS 수집 → Article 직접 적재. 임베딩하지 않으므로 OPENAI_API_KEY 불필요
npm run collect

# 2. KST 하루치를 통째로 클러스터링. 멱등하므로 몇 번 돌려도 결과가 같다
npm run cluster:day                                    # 최근 14일 중 클러스터가 없는 날짜(cron 기본)
npm run cluster:day -- --all --missing-only            # 전 기간에서 빠진 날짜만 — 장애 복구는 이것으로
npm run cluster:day -- --date=2026-08-23
npm run cluster:day -- --from=2026-06-01 --to=2026-08-23
npm run cluster:day -- --all                           # 기사가 존재하는 모든 날짜
npm run cluster:day -- --date=2026-08-20 --dry-run --threshold=0.65   # 임계값 튜닝
```

`.env`에 `OPENAI_API_KEY`, `DATABASE_URL`(+ `DIRECT_URL`) 필요.
설계·임계값 근거는 [daily-clustering.md](./daily-clustering.md).

```bash
# 3. 기존 클러스터에 요약 문장 백필. 문장 규칙을 고친 뒤, 또는 DB `Outlet` 명단이 바뀐 뒤 쓴다
#    (침묵 문장은 DB의 언론사 목록으로 만든다 — `db:seed` 다음에 돌린다)
npm run backfill:summary -- --dry-run          # 쓰지 않고 표본만
npm run backfill:summary                       # 전체 재생성
npm run backfill:summary -- --missing-only     # summary가 비어 있는 것만
```

```bash
# 4. 대표 제목이 사진 캡션인 클러스터만 제목을 다시 고른다 (멱등, 제목만 UPDATE)
npm run backfill:titles -- --dry-run
npm run backfill:titles
```

```bash
# 5. 기사 전부가 사진 캡션인 클러스터에 photoOnly를 세운다 (멱등). 참이면 색인 제외 → 404
npm run backfill:photo-only -- --dry-run
npm run backfill:photo-only
```

```bash
# 6. 보존 기간(14일)이 지난 임베딩을 비운다 (멱등). 기본이 DRY RUN이고 cron이 매일 돌린다.
#    cron은 --max-rows=5000으로 한 번에 최대 5,000행만(오래된 날짜부터) 비우고 다음 날 이어간다
npm run prune:embeddings
npm run prune:embeddings -- --apply
```

→ [infrastructure.md](./infrastructure.md)의 "임베딩 보존 기간". `VACUUM FULL`은 그 문서의 절차대로
사람이 시각을 골라 한 번만 돌린다.

```bash
# 7. 사이트 캐시를 비우고 다시 채운다. cron(cluster-daily)이 클러스터링 직후 돌린다.
#    .env에 REVALIDATE_SECRET 필요(Vercel 프로덕션 환경변수 · GitHub Secret과 같은 값)
npm run cache:refresh -- --dry-run
npm run cache:refresh                  # 최근 36시간에 생긴 클러스터의 날짜
npm run cache:refresh -- --all         # 확정 캐시(상세·날짜 목록)까지 통째로
```

**확정 데이터(상세·날짜 목록)는 캐시 만료가 없다.** DB를 손으로 바꾼 뒤에는 이걸 돌려야 화면에
보인다. 백필 3종(`backfill:*`)은 끝에 스스로 비운다. 로컬에서 `cluster:day`를 돌린 경우 다음 cron이
36시간 안에 생긴 날짜를 비우므로 하루 안에 저절로 보이지만, 바로 보려면 이걸 돌린다
→ [caching.md](./caching.md)의 "바뀔 때만 비운다".

**빠진 날짜를 메울 때는 `--missing-only`를 붙인다.** 클러스터가 0개인 날짜만 고르므로 잃을 URL이
없다. 아직 닫히지 않은 오늘(KST)은 고르지 않는다 — 반쯤 찬 하루가 굳으면 그 뒤엔
"클러스터 있음"이라 다시 돌지 않는다. cron 기본 실행도 같은 규칙으로 최근 14일을 훑는다 → `server/clustering/catch-up.ts`.

⚠️ **백필에 `cluster:day --all`을 쓰지 않는다.** `clusterDay`는 그 날짜의 클러스터를 지우고
**새 id로 재생성**하므로 1만여 개 URL이 전부 바뀌고 이미 색인된 URL이 전량 404가 된다.
`backfill:summary`·`backfill:titles`·`backfill:photo-only`는 클러스터를 건드리지 않고 한 컬럼만 UPDATE한다.

## DB 초기화 (처음 셋업)

```bash
npm run db:migrate   # 마이그레이션 적용 (DIRECT_URL 사용)
npm run db:seed      # Outlet 17개 시드 (목록에서 빠진 기사 0건짜리는 정리)
```

**스키마 변경은 `prisma db push`가 아니라 마이그레이션으로 한다**(2026-08-24 전환). `db:push` npm
스크립트는 2026-10-23에 지웠다.

```bash
# 1. prisma/schema.prisma 수정 후 SQL 생성
mkdir -p prisma/migrations/<YYYYMMDD>_<name>
npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma --script \
  2>/dev/null > prisma/migrations/<YYYYMMDD>_<name>/migration.sql

# 2. 데이터 이관이 필요하면 그 SQL을 손으로 끼워 넣는다
# 3. 적용
npm run db:migrate && npm run db:generate
```

- `migrate diff`의 로그가 stdout에 섞이므로 **`2>/dev/null`을 반드시 붙인다**(안 붙이면
  "Loaded Prisma config…"가 SQL 첫 줄로 들어가 syntax error).
- 실패한 마이그레이션은 `npx prisma migrate resolve --rolled-back <name>` 후 재시도.
- **자동 적용은 없다.** 배포 파이프라인에 마이그레이션 스텝이 없으므로 로컬에서 수행한 뒤
  코드를 머지한다(pooled 연결로는 Prisma의 advisory lock이 깨져 `DIRECT_URL`이 필요하다).

## 관리자 계정 만들기

회원가입은 누구나 할 수 있고, 관리자만 `/admin`(수집·클러스터링 수동 트리거)에 접근한다.

```bash
# 1. /auth/sign-up 에서 가입한 뒤
npm run grant:admin -- you@example.com
# 2. 이미 로그인 중이라면 다시 로그인해야 세션에 반영된다
```

`auth.admin.setRole()`은 호출자가 이미 admin이어야 해서 최초 1명은 이 스크립트로 만든다.
→ [auth.md](./auth.md)

## 새 언론사(Outlet) 추가

1. **피드가 살아 있는지 먼저 확인** — 응답 여부가 아니라 최신 기사 날짜를 본다
2. `src/entities/outlet/model.ts`의 `OUTLETS` 배열에 항목 추가 (성향 균형 고려)
3. `scripts/feed_specs.json`의 `politics`에 추가
4. `npm run db:seed` 재실행 — upsert이며, 목록에서 빠진 **기사 0건짜리** 언론사는 정리된다

→ 점검 방법과 알려진 죽은 피드는 [rss-feeds.md](./rss-feeds.md)

## 새 FSD Entity 추가

1. `src/entities/<name>/` 디렉토리 생성
2. `model.ts` — 타입 정의
3. `api.ts` — 서버 전용 DB 쿼리 (필요한 경우)
4. `ui/<Component>.tsx` — dumb 표시 컴포넌트 (필요한 경우)
5. `index.ts` — 공개 API만 re-export

## 개발 서버

```bash
npm run dev          # localhost:3000
```

## 테스트

```bash
npm run test:unit -- --run                    # 단위·API 라우트 (watch 없이 1회)
npm run test:unit                             # watch 모드
npm run test:unit -- --run --project src      # jsdom 쪽만 (src/**)
npm run test:unit -- --run --project server   # node 쪽만 (server/**)

npm run dev                                   # E2E는 dev 서버가 먼저 떠 있어야 한다
npm run test:e2e                              # 실 DB를 보는 Playwright
npx playwright test e2e/seo.spec.ts           # 파일 하나만
npx playwright test --ui                      # 실패 원인을 볼 때
```

- **CI(`ci.yml`)는 `test:unit`만 돌린다.** E2E는 실 DB가 필요해 로컬 전용이다.
- E2E가 통째로 실패하면 먼저 dev 서버와 DB 연결을 확인한다(Neon은 5분 무활동 시 autosuspend).
- 데이터 조건이 안 맞는 스펙은 실패가 아니라 skip으로 지나간다. 설계·주의점은
  [conventions.md](./conventions.md)의 "테스트" 절에 있다.

## 타입 체크 / 린트

```bash
npx tsc --noEmit
npm run lint
npm run format:check
```

## 브랜치 전략 & 배포

**GitHub Flow.** `develop` 없이 `main` 하나만 장수(long-lived) 브랜치로 둔다. `main` = 프로덕션(라이브).

- `main`에는 **직접 push하지 않는다.** 모든 변경은 `feat/*`·`fix/*`·`chore/*`·`docs/*` 브랜치에서 PR로 들어온다.
- PR을 열면 두 게이트가 돈다.
  - **`ci.yml`** — `main` 대상 push·PR에서 `tsc --noEmit` · `lint` · 단위 테스트. (⚠️ `next build`는 하지 않음)
  - **Vercel Preview** — 브랜치별 프리뷰 배포. `next build`가 실제로 도는 곳이라 **사실상의 빌드 게이트**. 프리뷰 URL은 Deployment Protection(로그인벽)이 걸려 소유자만 접근한다.
- 검증되면 **squash merge** → `main` push → Vercel Production 자동 배포 = 라이브 반영.
- `collect.yml`(3시간마다)·`cluster-daily.yml`(KST 05:00)은 cron·수동 트리거라 브랜치와 무관하게 항상 기본 브랜치(`main`)에서 돈다. 브랜치 작업이 프로덕션 수집에 영향을 주지 않는다.

## 워크트리로 작업하기

작업 하나 = 워크트리 하나 = 브랜치 하나. `main` 원본 클론은 직접 커밋하지 않고 항상 clean하게 둔다.

**`main` 워크트리는 "무엇을 할지"를 정하는 자리다.** 방향이 정해지면 작업 자체는 별도
워크트리의 독립 세션이 이어받는다. 인계는 `/handoff` 슬래시 커맨드가 수행한다.

이 경계는 훅이 지킨다 — `.claude/hooks/guard-worktree.sh`가 `main` 워크트리에서의 편집을
차단하고(`Edit`/`Write`), Bash로 새어 나간 변경은 지면이 더러워진 직후에 알린다. auto
모드에는 권한 프롬프트라는 멈춤 지점이 없어 판단에 맡기면 그냥 지나치기 때문이다.
의도적인 예외는 `CB_ALLOW_MAIN_EDIT=1`.

### Orca로 생성 (기본 경로)

```bash
orca worktree create \
  --repo name:confirmation-bias \
  --name feat/<slug> \
  --agent claude \
  --prompt "<논의 요약>" \
  --json
```

한 번의 호출로 워크트리·브랜치 생성 → setup 훅 → Claude 세션 기동 → 프롬프트 주입까지
끝난다. 리포에 등록된 setup 훅(`orca repo show --repo name:confirmation-bias`의
`hookSettings.scripts.setup`)이 아래를 대신하므로 손으로 할 일이 없다.

| 훅                               | 하는 일                                                        |
| -------------------------------- | -------------------------------------------------------------- |
| `~/orca/script/orca-seed-env.sh` | `main`의 `.env`·`.env.*` 복사 (gitignore라 새 워크트리엔 없다) |
| `~/orca/script/orca-draft-pr.sh` | 씨앗 커밋 + `main` 대상 **draft PR** 생성                      |
| `npm install`                    | `postinstall`이 `prisma generate`까지 수행                     |

- `--agent claude`로 뜬 세션은 **Orca가 관리하는 별도 프로세스**다. 호출한 세션의 컨텍스트를
  쓰지 않고, 그 턴이 끝나도 계속 산다(Task 툴 서브에이전트와 다른 점).
  넘긴 쪽은 진행 상황을 들여다보지 않는다 — full handoff다.
- `--activate`를 붙이면 Orca 화면이 새 워크트리로 전환된다. 기본은 백그라운드 생성.
- `--base-branch`는 생략한다. 리포 기본 base(`main`)를 쓴다.
- 넘기는 프롬프트에 `CLAUDE.md`·`docs/agent/*` 내용을 복붙하지 않는다. 새 세션이 자동으로 읽는다.

머지 후에는 작업한 세션에서 **`/handback`** 을 실행한다. 워크트리 lineage에 기록된
`createdByTerminalHandle`(= `/handoff`를 실행한 터미널)을 찾아 PR·직접 한 일·남은 판단을 한 줄로
돌려보낸다. 워크트리는 작업한 쪽이 지우지 않는다 — 자기가 서 있는 디렉토리를 지우면 보고가
닿기 전에 세션이 끊길 수 있고, `git pull`은 어차피 main에서 해야 한다. 받은 쪽이 정리한다:

```bash
git pull                                        # main 워크트리에서
orca worktree rm --worktree branch:feat/<slug>
```

`worktree rm`은 워크트리와 로컬 브랜치를 함께 지운다(머지가 확인된 것만 — 증명되지 않은
브랜치는 남긴다).

### 수동 생성 (Orca 없이)

```bash
# 1. 형제 디렉토리에 워크트리 + 브랜치 동시 생성
git worktree add ../confirmationbias-<slug> -b feat/<slug>
cd ../confirmationbias-<slug>

# 2. 새 워크트리엔 node_modules·.env가 없다 (둘 다 gitignore)
cp ../confirmation-bias/.env .env    # 로컬 dev·파이프라인 실행이 필요할 때
npm ci
npm run db:generate                  # Prisma 클라이언트 생성 (src/generated/prisma)

# 3. 작업 → 커밋 → push → PR
git push -u origin feat/<slug>
gh pr create --base main

# 4. merge 후 정리
git worktree remove ../confirmationbias-<slug>
git branch -d feat/<slug>
```

- **문서만 바꾸는 워크트리**는 `npm ci`·`.env` 없이 마크다운만 편집해도 된다(빌드·실행이 없으므로).
- 커밋·push는 diff를 확인한 뒤 수행한다.
