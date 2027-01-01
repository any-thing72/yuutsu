import Link from "next/link";
import { cookies } from "next/headers";
import { sql } from "../lib/db";
import { gaSettings } from "../lib/ga-settings";
import { googleCookie, memberCookie, visitorCookie } from "../lib/visitor";
import { media } from "../lib/model";

const notices: Record<string, string> = {
  allow: "일반 방문 통계를 허용했습니다.",
  deny: "일반 방문 통계를 거부했습니다.",
  googleOn: "Google 분석과 국외 이전에 동의했습니다.",
  googleOff: "Google 분석과 국외 이전 동의를 철회했습니다.",
  all: "이 브라우저의 모든 분석을 거부했습니다. 로그인한 계정의 회원 분석 기록도 삭제했습니다.",
  unavailable: "Google 분석을 켤 수 없습니다.",
  consent: "회원 이용 분석에 동의했습니다.",
  withdraw: "회원 분석 동의를 철회하고 기록을 삭제했습니다.",
  erase: "누적 횟수를 지웠습니다. 동의는 유지됩니다.",
  login: "로그인 후 다시 시도하세요.",
};
export async function Privacy({
  uid,
  result,
}: {
  uid: string | null;
  result?: string;
}) {
  const jar = await cookies(),
    off = jar.get(visitorCookie)?.value === "off";
  const { reason, transfer } = gaSettings();
  const google = !reason && jar.get(googleCookie)?.value === "on";
  const [stats] = uid
    ? await sql`select views,clicks,consented_at from member_analytics where user_id=${uid}`
    : [];
  const personal = !!stats && jar.get(memberCookie)?.value === "on";
  const contact = process.env.PRIVACY_CONTACT?.trim() || "sogo34@naver.com";
  return (
    <article className="privacy-page">
      <h1>개인정보처리방침</h1>
      <h2>댓글과 신고</h2><p>닉네임·본문·작성 시각이 공개됩니다. 회원 ID와 비회원 비밀번호의 소금값을 포함한 scrypt 해시는 권한 확인에만 쓰며 삭제 시 제거합니다. 탈퇴하면 회원 연결을 해제하며 게시물과 표시 이름은 남습니다. IP 원문은 댓글에 저장하지 않습니다. 도배 방지용 가명값과 공감·신고는 30일, 차단은 7일 후 정기 정리하며 요청 제한용 키는 2분간 유지합니다. 댓글 본문과 작성자 정보는 AI에 보내지 않고 글별 질문 수와 반응 수만 활용합니다.</p>
      <p>
        {media}는 계정과 내 서재를 운영하고 콘텐츠를 개선하기 위해 아래 정보를
        처리합니다. 모든 분석을 거부해도 기사 열람과 회원 서비스 이용에는 제한이
        없습니다.
      </p>
      <section id="settings" tabIndex={-1}>
        <h2>개인정보 설정</h2>
        {result && Object.hasOwn(notices, result) && (
          <p role="status">{notices[result]}</p>
        )}
        <form method="post" action="/api/privacy">
          <button name="op" value="all">
            모든 분석 거부
          </button>
        </form>
        <p>
          이 브라우저의 선택은 최대 365일간 유지됩니다. 쿠키를 지우거나 다른
          브라우저를 쓰면 기본값이 적용됩니다. 로그인 후 모든 분석을 거부하면
          계정에 쌓인 회원 분석 기록도 삭제합니다.
        </p>
        <h3>일반 방문 통계 · {off ? "거부" : "허용"}</h3>
        <p>
          기본 허용입니다. 운영자 로그인 및 편집국에서 통계 제외를 설정한 브라우저에서는 자체 분석과 Google 분석을 중단합니다. 제외 쿠키는 로그아웃 후에도 최대 1년 유지됩니다. 서비스 개선을 위해 기사와 기획물의 조회수, 활성 체류
          시간, 스크롤 도달 현황, 유입 출처와 외부 링크 클릭을 콘텐츠별·날짜별
          통계로 집계합니다.
        </p>
        <form method="post" action="/api/privacy">
          <button name="op" value="allow">
            허용
          </button>
          <button name="op" value="deny">
            거부
          </button>
        </form>
        <h3>Google Analytics · {google ? "동의" : "거부"}</h3>
        <p>
          기본 거부입니다. 별도로 동의한 경우에만 홈과 소개 화면의 방문을 Google
          Analytics 4로 측정할 수 있습니다. 두 화면은 하나의 일반 페이지로
          표시됩니다.
        </p>
        {reason ? (
          <p>현재 이 사이트는 Google 방문 태그를 사용하지 않습니다.</p>
        ) : (
          <p>{transfer}</p>
        )}
        <form method="post" action="/api/privacy">
          {!reason && (
            <>
              <label>
                <input type="checkbox" name="google" value="yes" required />{" "}
                아래에 안내한 Google 방문 분석에 동의합니다.
              </label>
              <label>
                <input type="checkbox" name="transfer" value="yes" required />{" "}
                안내된 국외 이전에 동의합니다.
              </label>
            </>
          )}
          <button name="op" value="googleOn" disabled={!!reason}>
            동의
          </button>
          <button name="op" value="googleOff" formNoValidate>
            거부 및 철회
          </button>
        </form>
        <h3>회원 이용 분석 · {personal ? "동의" : "꺼짐"}</h3>
        <p>
          기본 거부입니다. 회원 서비스 개선을 위해 동의 시각과 기사·기획물 누적
          조회 및 네이버 이동 횟수만 계정에 저장합니다. 어떤 글을 읽었는지는 이
          분석에 기록하지 않습니다.
        </p>
        {!uid ? (
          <p>
            <Link href="/account" prefetch={false}>
              로그인
            </Link>
            하면 동의와 삭제를 관리할 수 있습니다.
          </p>
        ) : (
          <>
            {stats && (
              <p>
                동의일{" "}
                {stats.consented_at.toLocaleDateString("ko-KR", {
                  timeZone: "Asia/Seoul",
                })}{" "}
                · 조회 {stats.views}회 · 네이버 이동 {stats.clicks}회
              </p>
            )}
            <form method="post" action="/api/privacy">
              {!personal && (
                <>
                  <label>
                    <input type="checkbox" name="agree" value="yes" required />{" "}
                    철회 또는 탈퇴까지 누적 횟수를 보관하는 데 동의합니다.
                  </label>
                  <button name="op" value="consent">
                    동의
                  </button>
                </>
              )}
              <button name="op" value="withdraw" formNoValidate>
                거부 및 기록 삭제
              </button>
              {stats && (
                <button name="op" value="erase" formNoValidate>
                  횟수만 삭제
                </button>
              )}
            </form>
          </>
        )}
      </section>
      <h2>방문 통계에 남는 정보</h2>
      <p>
        일반 방문 통계에는 회원 ID, 이메일, IP 주소, 개인별 열람 이력이나 방문
        분석용 영구 식별자를 저장하지 않습니다. 개인별 관심사를 분석하거나
        광고에 활용하지 않습니다. 이미 합산된 통계에서 특정인의 기록만 찾아
        삭제할 수는 없습니다.
      </p>
      <p>
        유입 출처는 검색엔진이나 소셜미디어 등으로만 구분합니다. 전체 주소와
        검색어는 저장하지 않으며 직접 방문과 출처를 확인할 수 없는 방문은 함께
        셉니다. 화면 끝까지 내렸어도 실제로 다 읽었는지는 알 수 없습니다.
      </p>
      <h2>선택적 Google 분석</h2>
      <p>
        활성화하면 Google은 요청을 처리하는 과정에서 IP 주소를 받으며
        브라우저·기기 정보, 일반 페이지 조회, 방문 구분용 쿠키를 처리할 수
        있습니다. 방문 쿠키는 최대 30일로 설정합니다. 회원 정보, 내부 검색어,
        기사 제목·식별자·본문, 읽기 기록, 북마크와 댓글은 전송하지
        않습니다.
      </p>
      <p>
        철회하면 새 요청을 중단하고 이 사이트에서 지울 수 있는 Google 분석
        쿠키를 삭제합니다. 이미 전달된 자료가 자동으로 삭제되지는 않습니다. 삭제
        가능 여부는 아래 문의처 또는{" "}
        <a href="https://policies.google.com/privacy" rel="noreferrer">
          Google 개인정보처리방침
        </a>
        을 통해 확인할 수 있습니다.
      </p>
      <h2>외부 검색 통계</h2>
      <p>
        Google Search Console에서 Google 검색 결과의 검색어별 노출과 클릭 집계를
        받을 수 있습니다. 네이버 검색 수요 분석에는 주제별 검색어를 보낼 수
        있습니다. 회원 정보나 개인별 검색 이력은 보내지 않으며, 검색엔진 집계는
        사이트 방문 분석 설정과 별개입니다.
      </p>
      <h2>회원 계정과 내 서재</h2>
      <p>
        이메일과 비밀번호로 가입하고 로그인합니다. Supabase Auth가 인증을
        처리하고 계정에는 회원 식별자, 이메일과 가입 시각을 보관합니다.
        로그인하면 이어 읽기를 위해 읽은 기사와 위치, 시각을 저장합니다.
        북마크는 직접 선택한 글만 저장합니다. 분석을 거부하거나 철회해도 서재는
        유지됩니다.
      </p>
      <h2>보관과 파기</h2>
      <p>
        계정은 탈퇴하거나 처리 목적이 끝날 때까지, 북마크와 읽기 기록은 직접
        지우거나 탈퇴할 때까지 보관합니다. 회원 분석은 동의를 철회하거나
        탈퇴하면 삭제합니다. 해당 기록은 서비스 데이터베이스에서 삭제하며 합산
        통계는 서비스 운영에 필요한 동안 유지합니다.
      </p>
      <p>
        로그인 쿠키는 최대 1시간 유지됩니다. 요청 남용을 막기 위해 IP 주소와 분
        단위 시각으로 만든 해시를, 중복 방지를 위해 한 요청에만 쓰는 임의 값의
        해시를 방문 통계와 따로 관리합니다. 두 값은 2분 후 만료되며 매분 만료
        자료를 정리합니다.
      </p>
      <h2>처리위탁과 국외 이전</h2>
      <p>
        웹사이트 제공에는 Vercel, 계정 인증과 데이터 보관에는 Supabase를
        이용합니다. 접속 과정에서 통신 주소와 요청 정보가 처리될 수 있습니다.
        선택적 Google 분석은 위 설정에서 국외 이전까지 동의한 경우에만
        사용합니다. 거부하거나 철회할 때는 같은 설정을 이용하세요.
      </p>
      <h2>이용자 권리와 보호 조치</h2>
      <p>
        <Link prefetch={false} href="/account">
          내 서재
        </Link>
        에서 이메일 확인, 읽기 기록·북마크 삭제와 회원 탈퇴를 할 수 있습니다.
        열람·정정·삭제·처리정지 요청이나 직접 탈퇴가 어려운 경우 아래로 문의해
        주세요. 계정 확인과 접근 권한 제한을 적용하고 방문 통계와 회원 자료를
        구분해 관리합니다.
      </p>
      <p>
        개인정보 문의 · <a href={"mailto:" + contact}>{contact}</a>
      </p>
      <p>
        2026년 12월 30일 시행 · 방문 통계, Google 분석과 회원 분석 선택을
        분리하고 탈퇴 및 삭제 방법을 개정했습니다.
      </p>
    </article>
  );
}
