import Link from "next/link";
import { cookies } from "next/headers";
import { sql } from "../lib/db";
import { visitorCookie } from "../lib/visitor";
import { media } from "../lib/model";

const notices: Record<string, string> = {
  allow: "이 브라우저에서 일반 방문 분석을 허용했습니다.",
  deny: "이 브라우저에서 방문 분석을 중단했습니다.",
  consent: "회원 이용 분석에 동의했습니다.",
  withdraw: "동의를 철회하고 회원 분석 기록을 삭제했습니다.",
  erase: "회원 분석 이력을 삭제했습니다. 동의 상태는 유지됩니다.",
  login: "다시 로그인한 후 시도해 주세요.",
};
export async function Privacy({
  uid,
  result,
}: {
  uid: string | null;
  result?: string;
}) {
  const off = (await cookies()).get(visitorCookie)?.value === "off";
  const contact = process.env.PRIVACY_CONTACT?.trim();
  const [stats] = uid
    ? await sql`select views,clicks,consented_at from member_analytics where user_id=${uid}`
    : [];
  return (
    <article className="privacy-page">
      <h1>개인정보처리방침</h1>
      <p>
        {media}는 회원 계정과 서재를 제공하고, 독자가 어떤 글에 관심을 보이는지
        파악하기 위해 아래 정보를 처리합니다. 로그인 없이도 글을 읽고{" "}
        <a href="#settings">분석 설정</a>을 바꿀 수 있습니다.
      </p>
      <h2>방문 통계와 외부 서비스</h2>
      <p>
        기본적으로 기사와 기획물의 조회, 네이버로 이동한 클릭을
        콘텐츠별·날짜별로 합산합니다. 이 통계에는 회원 ID를 저장하지 않습니다.
        이미 합산된 통계에서는 특정인의 기록만 분리해 지울 수 없습니다.
      </p>
      <p>
        Google 애널리틱스 4(GA4) 연동 시 Google에서 기사 경로별 조회 수와 참여
        시간을 가져와 기간별로 합산합니다. 웹 측정 ID가 설정되면 일반 방문 분석을 허용한 브라우저에서 Google에
        공개 화면 경로(기사 식별자 포함), 유입 출처 분류와 브라우저 정보를 보내며
        방문 구분용 쿠키를 최대 1년으로 설정합니다. Google은 요청 처리 시 IP 주소를
        받습니다. 기사 제목, 검색 입력값, URL 매개변수와 회원 ID는 보내지 않습니다.
        아래에서 거부하면 이 브라우저의 GA 쿠키도 삭제합니다. Google Search Console은 검색어별 노출과 클릭
        집계를 제공합니다. 검색 수요 분석에 쓰는 네이버 API에는 주제별 검색어를
        보내며 회원 정보는 보내지 않습니다.
      </p>
      <p>
        이 브라우저에서 분석을 거부하면 자체 방문·클릭 집계와 회원 분석을
        멈추고, 독자 페이지에서 외부 분석 서버로 직접 보내는 요청을 차단합니다.
        이미 생성된 통계, Google 검색 결과에서 발생한 활동, 외부 사이트로 이동한
        뒤의 처리는 이 설정으로 바뀌지 않습니다.
      </p>
      <h2>회원 정보와 내 서재</h2>
      <p>
        가입과 로그인에는 이메일과 비밀번호를 사용합니다. Supabase Auth가 인증을
        처리하며 서비스 DB에는 회원 식별자와 이메일, 가입 시각을 보관합니다.
        로그인하면 이어 읽기를 위해 기사와 읽은 위치, 방문 시각을 저장합니다.
        북마크는 직접 선택할 때 저장합니다. 이 기능은 분석 동의와 별개입니다.
      </p>
      <h2>보관 기간과 이용자 권리</h2>
      <p>
        로그인 쿠키는 최대 1시간, 방문 분석 선택 쿠키는 365일 동안 유지합니다.
        접속 남용을 막기 위해 IP 주소와 시각을 해시한 값으로 분당 요청을
        제한하며, 해당 기록은 2분 뒤 만료되어 이후 요청 시 정리됩니다.
      </p>
      <p>
        회원 분석은 동의한 경우에만 회원별 누적 조회·클릭 수와 동의 시각을
        저장합니다. 철회하면 이 기록을 삭제합니다. 서재 기록은 직접 삭제할 수
        있습니다. 계정 정보, 남아 있는 서재 기록, 집계 통계에는 현재 일괄 자동
        삭제 기한이 설정되어 있지 않습니다.
      </p>
      <p>
        <Link prefetch={false} href="/account">
          내 서재
        </Link>
        에서 이메일과 최근 읽은 기사, 북마크를 확인하고 읽기 기록과 북마크를
        삭제할 수 있습니다. 추가 열람·정정·삭제·처리정지 및 회원 탈퇴는 개인정보
        문의처로 요청할 수 있습니다.
      </p>
      <p>
        개인정보 문의 ·{" "}
        {contact ? (
          /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact) ? (
            <a href={"mailto:" + contact}>{contact}</a>
          ) : (
            contact
          )
        ) : (
          "아직 등록된 문의처가 없습니다."
        )}
      </p>
      <section id="settings" tabIndex={-1}>
        <h2>개인정보 설정</h2>
        {result && Object.hasOwn(notices, result) && (
          <p role="status">{notices[result]}</p>
        )}
        <h3>일반 방문 분석 · {off ? "거부" : "허용"}</h3>
        <p>
          이 브라우저에만 적용됩니다. 쿠키를 삭제하면 기본값인 허용으로
          돌아갑니다.
        </p>
        <form method="post" action="/api/privacy">
          <button name="op" value={off ? "allow" : "deny"}>
            {off ? "방문 분석 허용" : "방문 분석 거부"}
          </button>
        </form>
        <h3>회원 이용 분석 (선택)</h3>
        {!uid ? (
          <p>
            <Link prefetch={false} href="/account">
              로그인
            </Link>
            하면 회원 분석 동의와 이력 삭제를 관리할 수 있습니다.
          </p>
        ) : stats ? (
          <>
            <p>
              동의일{" "}
              {stats.consented_at.toLocaleDateString("ko-KR", {
                timeZone: "Asia/Seoul",
              })}{" "}
              · 조회 {stats.views}회 · 네이버 이동 {stats.clicks}회
            </p>
            <p>
              이력 삭제 후에도 동의는 유지됩니다. 철회하면 이력과 동의가 함께
              삭제됩니다. 서재에는 영향을 주지 않습니다.
            </p>
            <form method="post" action="/api/privacy">
              <button name="op" value="erase">
                내 분석 이력 삭제
              </button>
              <button name="op" value="withdraw">
                동의 철회 및 이력 삭제
              </button>
            </form>
          </>
        ) : (
          <>
            <p>
              현재 미동의 상태입니다. 동의하지 않아도 회원 기능을 이용할 수
              있습니다.
            </p>
            <form method="post" action="/api/privacy">
              <label>
                <input type="checkbox" name="agree" value="yes" required />{" "}
                서비스 이용 분석을 위해 회원별 조회·클릭 합계와 동의 시각을
                철회할 때까지 보관하는 데 동의합니다.
              </label>
              <button name="op" value="consent">
                회원 분석 동의
              </button>
            </form>
          </>
        )}
        {off && uid && (
          <p>
            현재 이 브라우저에서는 회원 동의 여부와 관계없이 분석이 중단됩니다.
          </p>
        )}
      </section>
    </article>
  );
}
