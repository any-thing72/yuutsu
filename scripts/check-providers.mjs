import {adapters} from "../lib/sources.ts"
const results=await adapters.Crossref("Japanese manga",3)
if(!results.length)throw Error("Crossref 응답 확인 필요")
console.log("Crossref metadata",results.length)

// Only request public URLs on the production domain. Do not follow feed links off-site.
import { load } from "cheerio"
import assert from "node:assert/strict"
const origin = "https://yuutsu.vercel.app"
async function read(path) {
  console.log("Checking",path)
  const response = await fetch(origin + path, {redirect:"error",signal:AbortSignal.timeout(45000)})
  assert.equal(response.status,200)
  return response.text()
}
const headers={"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}
const get=async url=>{let r=await fetch(url,{headers,signal:AbortSignal.timeout(12000)});if(!r.ok)return load("");return load(new TextDecoder(/euc-kr/i.test(r.headers.get("content-type"))?"euc-kr":"utf8").decode(await r.arrayBuffer()))}
const $=await get("https://shonenmagazine.com/comics/smaga/")
console.log("official fields",$(".term-set").last().find(".comic").first().children().map((_,e)=>e.tagName+"."+$(e).attr("class")+" "+$(e).text().trim().slice(0,40)).get())
for(const term of ["여친 빌리겠습니다","블루 록","쿠로이와 메다카","샹그릴라 프론티어","유메네코 커넥트","드림 점보 걸"]){
try{let $=await get("https://www.yes24.com/Product/Search?domain=BOOK&query="+encodeURIComponent(term));console.log(term,$(".gd_name").slice(0,2).map((_,e)=>$(e).text().trim()+" "+$(e).attr("href")+" "+$(e).closest(".itemUnit").find(".info_auth").text().trim().slice(0,30)).get())}catch{}
await new Promise(r=>setTimeout(r,1000))
}
const rss = load(await read("/rss.xml"),{xml:true})
const sitemap = load(await read("/sitemap.xml"),{xml:true})
const paths = new Set(sitemap("loc").map((_,e)=>sitemap(e).text()).get())
const news = await read("/articles?category=" + encodeURIComponent("뉴스"))
const seen = new Set()
for(const item of rss("item").toArray()){
  const body=rss(item).find("description").text()
  if(!body.includes("자동으로 등록한 일본판 소식"))continue
  const link=rss(item).find("link").text()
  const path=new URL(link).pathname
  assert.match(path,/^\/article\/[a-f0-9-]{36}$/)
  assert.ok(paths.has(origin+path))
  const isbn=body.match(/ISBN\s+(97[89]\d{10})/)?.[1]
  const key=isbn||rss(item).find("title").text()
  assert.ok(key&&!seen.has(key))
  if(seen.size===0){
    assert.ok(news.includes(path))
    const html=await read(path)
    assert.ok((!isbn||html.includes(isbn))&&/shonenjump[.]com|shonenmagazine[.]com/.test(html))
  }
  seen.add(key)
}
console.log("Public RSS and sitemap, unique upcoming edition notices",seen.size)
