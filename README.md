# 마나자시 · MANAZASHI · まなざし

만화를 바라보는 새로운 시선.

일본 만화를 다루는 한국어 웹 매거진이다. 운영 주소는 https://yuutsu.vercel.app 이며 기존 yuutsu 프로젝트와 인증을 사용한다. [디자인](DESIGN.md), [전환 절차](CUTOVER.md), [편집 운영](OPERATIONS.md)을 먼저 확인한다.

## 로컬에서 읽고 편집하기

Node.js 24, npm, 일반 사용자 계정이 필요하다. 로컬 DB는 PostgreSQL 바이너리를 설치하므로 root로 실행하지 않는다. 새 체크아웃에서 아래 순서로 실행한다.

```sh
npm ci
npm run db
```

첫 터미널에서 DB ready를 확인한 뒤 두 번째 터미널에서 실행한다.

```sh
npm run dev
```

로컬 관리자는 .env.local의 LOCAL_PASSWORD로 /admin에 로그인한다. 서버와 워커의 DB는 같은 로컬 인스턴스를 지정한다. npm run worker -- --watch는 15초 간격으로 대기 작업을 확인한다. npm test는 매번 별도 데이터베이스를 만든다. npm run build 후 npm start로 로컬 배포판을 실행한다. Chrome이 설치되어 있다면 node --env-file=.env.local tests/reader-magazine.mjs로 화면 동작을 확인한다.

## Supabase 연결

기존 환경에는 적용 이력을 대조한 뒤 누락된 마이그레이션만 시간순으로 적용한다. 로컬 부트스트랩은 Supabase 전용 Storage와 예약 확장을 제외한다.

2. 독자 가입을 위해 Auth의 이메일 가입과 이메일 확인을 활성화한다. 운영자용 이메일과 강력한 비밀번호로 운영자 한 명을 만든다. 해당 계정 UUID를 ADMIN_USER_ID에 넣는다. 일반 인증 계정에는 운영자 권한이 없다. 서버는 Supabase Auth에서 토큰을 다시 검증한다. 쿠키는 HttpOnly, SameSite Strict이고 배포 환경에서는 Secure다.
3. `.env.example`에 따라 서버에 SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SERVICE_ROLE_KEY, DATABASE_URL, SITE_URL, MEDIA_NAME을 설정한다. SITE_URL은 마지막 슬래시 없이 입력한다. 키에 NEXT_PUBLIC_ 접두사를 붙이지 않는다. 운영에서는 LOCAL_PASSWORD, LOCAL_PREVIEW, SESSION_SECRET을 제거한다.
4. 웹은 Supabase가 제공하는 TLS PostgreSQL 연결 문자열을 사용한다. 서버리스 환경에서는 트랜잭션 풀러를 쓸 수 있다. 워커는 세션 잠금을 사용하므로 직접 연결이나 세션 풀러를 사용한다. 스키마 소유자 또는 해당 테이블에 적절한 권한과 RLS 우회 권한이 있는 전용 서버 역할만 사용한다. 운영 DB 연결 문자열은 브라우저에 제공하지 않는다.
5. 모든 편집 테이블은 RLS와 권한 회수로 차단한다. anon 및 authenticated는 발행 시각이 지난 무료 published 행만 SELECT할 수 있다. research 버킷은 비공개이며 서버에서 발급한 원문 서명 URL은 30분 유효하다. 열람 URL을 외부에 전달하지 않는다. 백업과 보존 기간은 운영자가 프로젝트에서 설정한다.

## 편집

뉴스, 1분 만화학의 비평 이론과 창작, 산업, 작품 발견에 맞춰 자료와 원고를 준비한다. 시리즈는 1분 만화학에서 찾는다. 사전은 공개하지 않는다. 회원 기능을 유지하고 결제와 유료 회원 기능은 비활성 상태로 둔다.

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
