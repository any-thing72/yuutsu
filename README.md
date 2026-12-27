# 우울 톺아보기

한 가지 정신건강 연구 질문을 짧은 한국어 기사로 편집하는 매거진이다. Next.js App Router와 TypeScript, Tailwind CSS, PostgreSQL을 사용한다. 공개본은 승인된 버전에서 생성한 별도 스냅샷이다. AI 워커는 직접 공개할 수 있는 사용자용 작업을 제공하지 않는다. 웹, 네이버 프리미엄콘텐츠, X 승인은 독립적이다.

## 확장판 시작하기

기존 네이버 발행 패키지까지 적용한 프로젝트는 [X 전용 채널 마이그레이션](supabase/migrations/202609060001_x.sql)과 [X 인증 마이그레이션](supabase/migrations/202609070001_x_oauth.sql)을 순서대로 추가한다. 이전 설치는 빠진 마이그레이션부터 순서대로 적용한다. 결제 데이터는 보존하며 자체 결제와 갱신은 비활성 상태다.

독자 페이지는 /account, 특집은 /features, 교양서는 /books, 개념 사전은 /concepts다. [네이버 발행 운영서](NAVER.md)와 [회원·편집 운영서](MEMBERSHIP.md)를 참고한다.

## 로컬에서 읽고 편집하기

Node.js 24, npm, 일반 사용자 계정이 필요하다. 로컬 DB는 PostgreSQL 바이너리를 설치하므로 root로 실행하지 않는다. 새 체크아웃에서 아래 순서로 실행한다.

```sh
npm ci
npm run db
```

첫 터미널에서 DB ready를 확인한 뒤 두 번째 터미널에서 실행한다.

```sh
npm run issue
npm run dev
```

- npm run issue는 첫 특집의 비공개 초안만 가져온다. 원하지 않으면 이 명령을 생략한다. 실행 중인 기존 로컬 DB에는 먼저 node --env-file=.env.local scripts/upgrade.mjs를 한 번 실행한다.
- [홈](http://localhost:3000/)과 [편집국](http://localhost:3000/admin)을 연다. 최초 DB 실행이 파일이 없을 때만 생성하는 `.env.local`에서 LOCAL_PASSWORD를 확인한다. 로컬 비밀번호는 127.0.0.1의 55432 포트에 연결하는 전용 개발 설정에서만 사용한다. 한 시간 뒤 다시 로그인한다.
- `.local/pg`에 DB가 유지된다. 로컬에서도 Supabase Storage에 업로드하려면 아래 Storage 변수를 설정한다. 기존 `.env.local`을 덮어쓰지 않는다.
- LOCAL_PREVIEW=1이면 실제 발행본 뒤에 편집 디자인 확인용 글 5편을 표시한다. 이 글은 AI 수집 결과나 운영자 승인 기록에 포함되지 않는다. DOI와 내용을 편집 검증하지 않았으므로 그대로 발행하지 않는다. 0으로 바꾸고 서버를 재시작하면 실제 발행본만 보인다. Vercel에서는 예시가 비활성화된다.
- 세 번째 터미널에서 `npm run worker -- --watch`를 실행한다. 15초 간격으로 대기 작업을 확인한다. `npm run worker`는 한 번에 최대 32단계를 처리하고 종료한다. 웹 요청은 AI 호출을 기다리지 않는다.
- 운영 빌드는 `npm run build` 후 `npm start`로 확인한다. 개발 서버와 빌드를 같은 디렉터리에서 동시에 실행하지 않는다.

## Supabase 연결

1. 빈 프로젝트에서 SQL Editor 또는 Supabase CLI로 [편집국 스키마](supabase/migrations/202609010001_editorial.sql), [비공개 저장소](supabase/migrations/202609010002_storage.sql), [회원·결제 확장](supabase/migrations/202609020001_membership.sql), [카카오페이](supabase/migrations/202609030001_kakaopay.sql), [네이버 채널](supabase/migrations/202609040001_naver.sql), [발행 패키지](supabase/migrations/202609050001_packages.sql), [X 전용 채널](supabase/migrations/202609060001_x.sql) 순서로 적용한다. 기존의 동명 테이블이나 버킷이 있다면 먼저 백업하고 정책을 검토한다.
2. 독자 가입을 위해 Auth의 이메일 가입과 이메일 확인을 활성화한다. 운영자용 이메일과 강력한 비밀번호로 운영자 한 명을 만든다. 해당 계정 UUID를 ADMIN_USER_ID에 넣는다. 일반 인증 계정에는 운영자 권한이 없다. 서버는 Supabase Auth에서 토큰을 다시 검증한다. 쿠키는 HttpOnly, SameSite Strict이고 배포 환경에서는 Secure다.
3. `.env.example`에 따라 서버에 SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SERVICE_ROLE_KEY, DATABASE_URL, SITE_URL, MEDIA_NAME을 설정한다. SITE_URL은 마지막 슬래시 없이 입력한다. 키에 NEXT_PUBLIC_ 접두사를 붙이지 않는다. 운영에서는 LOCAL_PASSWORD, LOCAL_PREVIEW, SESSION_SECRET을 제거한다.
4. 웹은 Supabase가 제공하는 TLS PostgreSQL 연결 문자열을 사용한다. 서버리스 환경에서는 트랜잭션 풀러를 쓸 수 있다. 워커는 세션 잠금을 사용하므로 직접 연결이나 세션 풀러를 사용한다. 스키마 소유자 또는 해당 테이블에 적절한 권한과 RLS 우회 권한이 있는 전용 서버 역할만 사용한다. 운영 DB 연결 문자열은 브라우저에 제공하지 않는다.
5. 모든 편집 테이블은 RLS와 권한 회수로 차단한다. anon 및 authenticated는 발행 시각이 지난 무료 published 행만 SELECT할 수 있다. research 버킷은 비공개이며 서버에서 발급한 원문 서명 URL은 30분 유효하다. 열람 URL을 외부에 전달하지 않는다. 백업과 보존 기간은 운영자가 프로젝트에서 설정한다.

## 편집 순서

1. 설정에서 카테고리와 관심 분야는 쉼표로 구분한다. 실제 수집에는 영문 검색식을 사용한다. 초기값은 anhedonia AND depression이다. 기본 수집 한도 5건, 자동 수집 간격 24시간, 일일 신규 원고 1편이다.
2. 자료 라이브러리의 논문 수집을 실행하고 실행 기록에서 결과를 확인한다. 유료 자동화를 끈 상태에서도 수집과 원문 확보는 수동으로 실행할 수 있다. 권리가 확인된 자료는 서지정보와 이용 조건을 입력하고 직접 추가할 수 있다.
3. OpenAI 모델과 단가를 설정한 뒤에만 유료 작업을 켠다. 주제 발굴을 실행하고 주제 후보에서 기사 제작을 누른다. 전체 실행은 수집부터 팩트체크까지 진행한다. 심각한 오류나 중복, 신뢰성 평점 60% 미만, 가중 합계 기준 미달은 탈락한다. 배점 합계는 100이며 기본 채택 기준은 80점이다.
4. 검토 대기함에서 원문, 주장별 인용, 가독성 의견과 오류를 확인한다. 원고 블록은 화살표로 이동한다. 표·비교는 줄마다 행을 쓰고 열은 |로 나눈다. 차트는 행마다 항목|음이 아닌 수치 형식으로 입력하고 출처 위치를 적는다. 목록은 한 줄에 한 항목이다. 편집 삽화는 등록된 4종을 쓸 수 있다.
5. 저장 후 재검증을 누르면 새 버전이 생긴다. 수정, 반려, 재검증 또는 주요 참고자료 변경 시 기존 웹 공개와 예약이 취소된다. 네이버 및 X 승인도 취소된다. 이미 외부에 전송한 게시물은 삭제하지 않는다. 승인 버튼은 저장된 버전에 적용되므로 작성 중인 변경을 먼저 저장한다.
6. 팩트체크 통과 후 웹 승인과 발행 요청을 차례로 누른다. 한국 시간 예약을 비우면 웹은 즉시 공개한다. 예약과 X 전송은 워커가 처리한다. 웹 취소는 공개본을 내린다. AI 팩트체크는 의료 전문가의 감수가 아니다. 논문 실재 여부와 통계적 의미는 최종적으로 운영자가 원문에서 판단한다.
7. 기사 없이 공감형과 질문형을 작성하려면 편집국의 [X 콘텐츠](X.md)에서 시작한다. 승인한 문구만 별도로 예약한다.
8. 검증한 무료 원고에서 X 초안을 생성하거나 직접 작성한다. 여러 글은 --- 한 줄로 구분하고 마지막에 원문 URL을 넣는다. 수정 후 저장하고 순서와 길이를 확인한다. X 승인을 별도로 거친다. 웹 공개 후에만 X 발행을 요청할 수 있다. API가 없으면 각 글을 복사해 직접 발행한다. 복사는 전송 실적으로 기록하지 않는다.
8. 실행 기록에서 실패 이유를 확인하고 설정이나 원고를 바로잡은 뒤 해당 단계부터 재실행한다. 승인·발행 원고는 먼저 승인을 취소한다. 재실행은 이전 단계의 문맥과 현재 설정을 사용하며 기존 원고가 있으면 최신 버전을 기준으로 한다. 도중에 바뀐 버전으로 덮어쓰지 않는다.

## API와 배포

[운영 가이드](OPERATIONS.md)에 학술 API, 모델 비용, X, 워커 예약, Vercel 배포, 테스트 결과와 제한사항을 정리했다.

### 예약 발행 시계

Supabase에서는 202609080001 마이그레이션과 서버 배포 후 202609080002를 적용한다. 다른 프로젝트에서는 먼저 두 번째 파일의 운영 URL을 해당 프로젝트의 고정 HTTPS 주소로 변경한다. 일반 로컬 PostgreSQL 테스트는 첫 파일까지만 사용한다.

- Supabase Cron의 `yuutsu-dispatch`가 매분 웹과 X 예약을 조회한다. 실행 대상이 있을 때만 pg_net으로 Vercel을 호출하며, 하루 한 번 연결 점검 요청도 보낸다. 한 번에 최대 10건이다. 지연이나 장애가 있으면 다음 회차에서 남은 예약을 확인한다.
- Vercel에 DATABASE_URL, SITE_URL, X_CLIENT_ID, X_CLIENT_SECRET 설정이 필요하다. 운영자가 활성화한 https://yuutsu.vercel.app 운영 배포에서는 X_ENABLED가 없으면 승인 후 예약된 게시물의 발행을 허용한다. X_ENABLED=0은 항상 우선한다. 다른 배포는 X_ENABLED=1을 명시해야 한다. GitHub 예약 워커는 보조 수단으로 유지한다. 기사 제작과 후보 생성 주기는 기존 워커에서 관리한다.
- 인증은 90초 유효한 단일 사용 티켓으로 제한한다. 만료·중복 요청은 401을 반환한다. 각 워커는 발행 시작 전에 예약을 선점한다. 결과가 불명확하면 실제 게시 여부를 확인하고 실패한 원고는 원인 해결 후 직접 예약한다.
- Supabase Cron 실행 내역과 아래 SQL로 점검한다. xConfigured는 환경변수 유무만 확인한다. X 크레딧이나 토큰 유효성은 보장하지 않는다. 새 시계를 일시 중지하려면 Supabase Cron에서 yuutsu-dispatch를 비활성화한다.

```sql
select t.kind,t.created_at,t.consumed_at,r.status_code,r.error_msg,r.content
from editorial_private.dispatch_tickets t
left join net._http_response r on r.id=t.request_id
order by t.created_at desc limit 10;
```
