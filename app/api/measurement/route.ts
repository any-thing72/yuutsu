import { optedOut } from "../../../lib/visitor";

export function GET(req: Request) {
  const id = process.env.GA4_MEASUREMENT_ID;
  const headers = {
    "Content-Type": "text/html; charset=utf-8",
    "Cache-Control": "private, no-store",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy":
      "default-src 'none'; frame-ancestors 'self'; script-src 'unsafe-inline' https://www.googletagmanager.com; connect-src https://*.google-analytics.com https://*.analytics.google.com https://www.googletagmanager.com; img-src https://*.google-analytics.com https://www.googletagmanager.com",
  };
  if (
    !id ||
    !/^G-[A-Z0-9]{6,16}$/.test(id) ||
    optedOut(req.headers.get("cookie") || "") ||
    new URL(req.url).search
  )
    return new Response(null, { status: 204, headers });
  // Keep the tag away from the reader DOM, title, forms and History API.
  return new Response(
    [
      "<!doctype html><html><head><title>Reader</title></head><body><script>",
      "const id=" + JSON.stringify(id) + ";",
      "window.dataLayer=[];function gtag(){dataLayer.push(arguments)}",
      'function denied(){return document.cookie.split(";").some(c=>c.trim()==="yuutsu_analytics=off")}',
      'function stop(){if(denied()) window["ga-disable-"+id]=true}',
      'window.cookieStore?.addEventListener("change",stop);',
      "let started=false;",
      "window.view=function(path,ref,source){",
      "if(denied() || parent===window)return;",
      'const fields={page_location:location.origin+path,page_title:path.startsWith("/article/")?"Article":"Reader",page_referrer:ref};',
      "if(!started){started=true;",
      'gtag("consent","default",{analytics_storage:"granted",ad_storage:"denied",ad_user_data:"denied",ad_personalization:"denied"});',
      'gtag("js",new Date());',
      'gtag("config",id,{...fields,send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false,cookie_domain:"none",cookie_expires:31536000});',
      'const tag=document.createElement("script");tag.src="https://www.googletagmanager.com/gtag/js?id="+id;document.head.append(tag);}',
      'gtag("event","page_view",{...fields,send_to:id,entry_source:source})}',
      "</script></body></html>",
    ].join("\n"),
    { headers },
  );
}
