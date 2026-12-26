# 우울 톺아보기 운영 가이드

[회원·기획 특집 운영서](MEMBERSHIP.md)의 추가 환경변수와 배포 조건을 함께 적용한다.

판매와 가격은 [네이버 발행 운영서](NAVER.md)를 따른다.

## 배포 구성

| 실행 위치 | 담당 업무 | 필요한 설정 |
|---|---|---|
| Vercel | 공개 매거진, 편집국, 서버 액션 | DATABASE_URL, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, SUPABASE_SERVICE_ROLE_KEY, ADMIN_USER_ID, SITE_URL, MEDIA_NAME |
| Supabase | PostgreSQL, 로그인, 비공개 원문 보관 | 마이그레이션 일곱 개, 운영자 UUID |
| GitHub Actions 또는 상시 워커 | 자료 수집, AI 단계, 예약 및 X 전송 | DATABASE_URL, SITE_URL, MODEL_RATES, OPENAI_API_KEY, 선택 연동 키 |

[로컬 가이드](README.md)에 따라 스키마와 운영자 계정을 먼저 준비한다. 한국 시간 자정에 신규 기사 및 모델 사용량 계산이 초기화된다. 백그라운드 작업 상태는 DB에 남는다.

### Vercel

1. Git 저장소를 가져오고 루트에 package.json이 있는 디렉터리를 프로젝트 루트로 지정한다. Next.js 프리셋과 Node 24를 선택한다. 설치는 npm ci, 빌드는 npm run build를 사용한다.
2. 환경변수는 서버용으로 입력한다. Preview에는 운영 DB와 분리된 프로젝트를 사용한다. .env.local이나 로컬 비밀번호를 올리지 않는다. SITE_URL은 실제 서비스의 https 주소로 맞추고 워커에도 동일하게 설정한다.
3. 초기에는 Vercel Deployment Protection 또는 별도 비공개 도메인 접근 통제를 켠다. 편집국 로그인은 공개 매거진 자체의 접근을 제한하지 않는다. **Supabase의 published에서 무료 발행본만 익명 조회가 가능하다.** 비공개 시범 운영 중 민감한 기사는 발행하지 말고 편집국에 유지한다. 완전 비공개 운영이 필요하면 공개 전까지 anon과 authenticated의 published SELECT 권한도 회수한다. 웹 서버의 DB 소유자 연결은 계속 동작한다.
4. 로그인하지 않은 브라우저에서 /admin이 로그인만 보여주는지, 미승인 URL에서 본문이 보이지 않는지, research 버킷의 공개 URL이 거부되는지 확인한다. 문서에 포함된 예시 글은 운영에서 자동 등록되지 않는다.
5. 설정 저장과 권한 확인 후 워커를 별도로 시작한다. Vercel 빌드만으로는 수집과 예약 발행이 실행되지 않는다. 출시 전 X 글을 직접 검토하고 공개 접근이 허용된 URL만 연결한다.

### 자동화

- GitHub 저장소의 Actions Secrets에 WORKER_DATABASE_URL(세션 유지 연결), OPENAI_API_KEY, 필요 시 UNPAYWALL_EMAIL, X_CLIENT_ID, X_CLIENT_SECRET, SEARCH_TOKEN을 등록한다. Variables에 SITE_URL, MODEL_RATES, 필요 시 SEARCH_ENDPOINT와 X_ENABLED를 넣는다. WORKER_ENABLED=1은 연구 및 전체 워커를 켠다. any-thing72/yuutsu main에서는 기본으로 X 전용 워커가 동작하며 X_ENABLED=0으로 중단한다.
- [.github/workflows/worker.yml](.github/workflows/worker.yml)은 기본 브랜치에서 약 15분마다 실행된다. GitHub의 지연과 할당량에 따라 늦어질 수 있다. 수동 실행은 Actions의 Editorial worker에서 가능하다. 정밀한 예약이 필요하면 동일 소스를 설치한 지속 실행 환경에서 npm run worker -- --watch를 사용한다. 같은 DB에 두 방식을 함께 운영할 필요는 없다.
- 편집국에서 유료 작업을 활성화하고 키가 존재하면 설정한 간격마다 자료 수집과 보관 자료 기반 기사 제작이 별도 작업으로 대기열에 등록된다. 수집이 실패해도 이미 확보한 적격 자료로 제작할 수 있다. 끄면 유료 호출과 정기 수집이 중단된다. 기존에 명시적으로 예약한 발행은 별도로 취소한다.
- 워커는 세션 advisory lock을 잡고 작업을 직렬 처리한다. 대기열은 행 잠금과 부분 고유 인덱스를 사용한다. 종료 후 남은 실행 중 단계는 다음 실행 때 실패로 남겨 운영자가 재시도하도록 한다. 전송 중이던 발행은 확인 필요로 전환한다.
- 실행 기록에 모델 입력, 발췌, 응답, 출처 식별자, 상태, 원인이 저장된다. 자료 원본과 동일한 수준으로 접근을 제한한다. 사용 허가가 끝난 자료의 문서·로그·백업·파생물 삭제는 수동 관리해야 한다.

### 수집과 집필을 따로 실행하는 방법

[Research and draft](.github/workflows/edition.yml)의 Run workflow에서 main과 실행 모드를 선택한다. 모든 모드는 비공개 작업만 수행한다.

- library는 관리자 검색식으로 자료를 모으고 원문을 확보한다. 기본 20편이며 최대 30편이다. OpenAI 키는 전달하지 않는다.
- draft는 하루 한 편 제한과 설정된 비용 한도를 확인하고 보관 자료에서 주제 발굴부터 팩트체크까지 진행한다. 서로 다른 이용 가능한 본문이 두 편 이상 필요하다. 선정 제외, 근거 부족, 검증 실패 시 자동으로 발행하지 않는다. 운영자는 실행 기록에서 사유를 확인한다.
- verify는 검증 중인 기사 ID로 현재 원고만 재검증한다. revision은 서버에 보관된 수정 대기 작업 ID를 받아 수정 요청 상태와 이전 버전 일치 여부를 검사하고, 새 버전으로 저장한 뒤 검증한다. 원고는 GitHub 입력란에 넣지 않는다.
- 팩트체크 모델은 원고 문장과 원문 구절의 식별자를 선택한다. 서버는 실제 원고, 인용 자료, 원문에서 일치 여부를 대조한다. 문장이 실제로 존재해도 인용의 적절성은 운영자가 확인해야 한다.
- 편집국의 ‘보관 자료로 기사 제작’은 같은 제작 단계를 일반 워커 대기열에 등록한다. ‘전체 실행’은 새 수집부터 진행하며 심층 연구에서 신규 검색도 수행한다.

## 학술자료

| 서비스 | 역할 | 준비 |
|---|---|---|
| [PubMed E-utilities](https://www.ncbi.nlm.nih.gov/books/NBK25499/) | ESearch 관련성 순 PMID 조회 | 키 없는 소량 호출, 영문 검색식 |
| [Europe PMC](https://europepmc.org/RestfulWebService) | 관련 논문과 최근 OA 논문의 core 메타데이터, fullTextXML | 별도 키 없음 |
| [PMC](https://pmc.ncbi.nlm.nih.gov/tools/cloud/) | EFetch, PMC 공개 저장소, Europe PMC, PMC OAI 순으로 JATS XML 조회 | 별도 키 없음 |
| [Unpaywall](https://unpaywall.org/products/api) | DOI 기반 공개 위치와 라이선스 추가 조회 | 실제 연락 가능한 UNPAYWALL_EMAIL 설정 |

수집 경로는 lib/research.ts에 모았다. DOI를 소문자로 통일하고 PMID·PMCID도 비교한다. 수집 중 일부 자료만 성공하면 이미 확보한 자료는 유지된다. 연결 실패는 실행 기록에서 확인한다. 검색 결과가 없는 경우 영문 검색식을 확인한다. 자동 원문 저장은 공개 표시, 허용 라이선스 메타데이터, 원문 PMCID 일치, XML permissions 안의 CC BY 또는 CC0 링크를 확인한 자료로 제한한다. 7일 내 확보된 전문은 재다운로드를 생략한다. 정정·철회 의심 자료는 연구 대상에서 보수적으로 제외한다. 이 필터로 모든 정정이나 철회를 감지한다고 보장할 수 없다. Unpaywall의 외부 URL은 임의 다운로드하지 않는다.

직접 추가는 3.5MB 이하 텍스트 PDF, EPUB, HTML, XML, TXT를 지원한다. 권리 보유 확인이 필요하다. DRM과 암호화 문서는 지원하지 않는다. 스캔 PDF의 OCR, 출판사별 페이지 레이아웃 및 EPUB 읽기 순서 복원은 범위 밖이다. 전문 표시는 본문 문단 추출 또는 업로드 시 운영자의 확인을 기준으로 한다. 모든 표와 부록까지 모델이 읽었다는 뜻은 아니다. 결과·논의와 연구방법·한계 등을 우선해 주제 발굴 시 약 56,000자, 나머지 단계는 약 100,000자 이내의 본문을 자료 수로 나눠 발췌한다. 자료가 길면 비용과 문맥 한도를 확인하고 원문을 직접 대조한다. 본문 없는 자료의 초록은 외부 모델 입력에서 제외한다.

## AI와 외부 검색

[OpenAI Responses API](https://developers.openai.com/api/reference/resources/responses/methods/create)를 사용한다. 프로젝트별 API 키를 워커에만 등록한다. 관리자에서 Responses와 JSON 객체 형식을 지원하는 모델을 선택하고 같은 이름으로 MODEL_RATES를 설정한다. 형식은 아래와 같다. 숫자는 계산 예시이며 실제 단가는 [공식 가격표](https://openai.com/api/pricing/)를 확인하고 적용한다.

```json
{"gpt-4.1-mini":[0.4,1.6]}
```

첫 값은 입력 100만 토큰, 둘째 값은 출력 100만 토큰당 USD다. 여러 단계 합산 입력 100,000 토큰과 출력 10,000 토큰을 가정하면 예시 단가에서 약 0.056달러, 월 30편에 1.68달러다. 실제 비용은 문헌 길이, 모델, 탈락, 재시도, X 초안 등에 따라 달라진다. 초기 일일 예산은 1달러로 30일간 모델 예약 한도 합계는 30달러다. 호스팅, 저장·전송량, Actions 시간, X, 검색 서비스는 별도다. 사용 요금제에 따라 무료 할당량을 넘을 수 있다. [Supabase](https://supabase.com/pricing), [Vercel](https://vercel.com/pricing), [GitHub](https://github.com/pricing) 요금제를 확인한다.

키·단가가 없거나 자동화가 꺼져 있으면 AI 호출을 거부한다. 호출 전 입력 UTF-8 바이트 수와 여유 1,024토큰, 최대 출력 토큰으로 예산을 예약한다. 사용량이 반환되면 실제 토큰에 설정 단가를 적용하고, 불확실한 호출은 예약액을 유지한다. 캐시 할인이나 추가 요금은 반영하지 않는다. 실제 청구 금액의 보증 한도가 아니므로 공급자 측 사용량 알림과 프로젝트별 제한도 설정한다.

선택 사항인 SEARCH_ENDPOINT에는 운영자가 신뢰하는 HTTPS 검색 어댑터를 설정한다. GET 요청의 q에 미발행 질문을 보내고 선택적인 Bearer SEARCH_TOKEN을 사용한다. 응답은 title, url, snippet 문자열을 가진 객체 배열로 최대 20개다. 미설정과 결과 없음, 요청 실패를 구분한다. 미설정 시 기존 기사와 주제 비교만 수행한다.

## X

독립 게시물의 작성과 예약, 승인, 반응 분석은 [X 운영 가이드](X.md)를 따른다.

[게시 API](https://docs.x.com/x-api/posts/create-post), [글자 수 규칙](https://docs.x.com/fundamentals/counting-characters), [과금](https://docs.x.com/x-api/pricing)을 확인한다. 개발자 콘솔에서 해당 계정의 쓰기 권한, 사용 가능한 크레딧과 한도를 확인한 뒤 [X 계정 연결 안내](X.md)를 따라 계정을 인증한다.

일반 게시물 기준 twitter-text 가중치 280, URL 23을 적용한다. 한글은 대체로 두 단위다. 스레드는 직전 성공 ID를 답글 대상으로 사용한다. 2xx와 숫자 ID를 모두 확인한 뒤 링크를 저장한다. API를 사용하지 못하면 복사로 수동 발행한다. 403 등 명시적인 실패는 권한을 확인한 후 원고에서 다시 발행 요청한다. 타임아웃 또는 5xx는 실제 게시됐을 가능성이 있으므로 채널별 발행에서 원격 계정을 확인한다. 누락된 게시물이 있으면 ID를 입력하고, 없으면 비워 둔 뒤 결과를 반영한다. 남은 글만 재요청한다. 수동으로 따로 게시했다면 API로 같은 글을 다시 요청하지 않는다.

## 검증 기록과 남은 일

- Node 24, 로컬 PostgreSQL, Chromium에서 npm run build와 npx tsc --noEmit을 통과했다. npm test는 55432 로컬 클러스터에 임시 테스트 DB를 만들며 종료 시 해당 DB만 삭제한다. 테스트 DB에는 운영 데이터가 없다.
- 21개 통합 테스트가 통과했다. 수집 실패, 중복과 원문 접근 불가, EPUB/XML 추출, 신뢰성 부족, 익명 접근 거부, AI 응답 오류, 팩트체크 실패, 버전별 승인과 수정, 예약, 출처 변경, 단계 재실행, 중복 발행, X 403·503, 예산 초과를 다룬다. 외부 HTTP는 고정 응답을 사용했다.
- 빌드 후 npm test -- --browser는 3117 포트에서 운영자 로그인, 승인 전 접근 차단, 승인과 발행, 독자 열람, 수정 후 비공개 전환을 확인한다. npm run screens는 로컬 미리보기 서버가 3000 포트에 있을 때 1440×920과 390×920에서 각 24개 경로를 검사한다. 두 검사 모두 통과했다. Chromium 경로는 CHROME 변수로 바꿀 수 있다.
- 공식 문서 웹사이트 및 실제 학술 검색 요청이 이 환경에서 HTTP 403으로 차단됐다. 공식 GitHub의 OpenAI Node, Supabase Auth, XDK 사용법과 twitter-text v3 설정을 확인했다. 학술 API 응답 규격, 라이선스 필드, X 최신 요금과 계정 권한은 배포 환경에서 재확인해야 한다.
- 실제 최신 논문 수집부터 한국어 원고 품질까지의 실서비스 검증, Supabase Auth·Storage 실계정과 Storage 정책 적용, 실제 모델 비용, 외부 검색, X 전송, Vercel과 GitHub 예약 실행은 미검증이다. 실제 유료 호출이나 외부 발행을 수행하지 않았다.
- 우선 개선 대상은 허가된 논문으로 만든 회귀 평가 세트, 문헌별 전체 섹션 분할 검색과 인용 범위 표시, 외부 서지·철회 정보 교차 확인, 파일 보존 기간 자동 관리다. 현재 AI 시각화는 개념 비교와 목록 중심이며 수치 차트는 운영자가 입력한다. X는 텍스트와 스레드를 지원한다. 차트 첨부와 추가 발행 채널은 후속 과제다. 전문가 감수는 운영자가 실제 검토한 사람과 범위를 버전별로 등록한다.
