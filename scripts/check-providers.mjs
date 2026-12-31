import {adapters} from "../lib/sources.ts"
const results=await adapters.Crossref("Japanese manga",3)
if(!results.length)throw Error("Crossref 응답 확인 필요")
console.log("Crossref metadata",results.length)
import {load} from "cheerio"
const headers={"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}
const get=async url=>{let r=await fetch(url,{headers,signal:AbortSignal.timeout(12000)});if(!r.ok)return load("");return load(new TextDecoder(/euc-kr/i.test(r.headers.get("content-type"))?"euc-kr":"utf8").decode(await r.arrayBuffer()))}
const $=await get("https://shonenmagazine.com/comics/smaga/")
const a=$("main a").filter((_,x)=>$(x).text().includes("購入")).first()
console.log(a.attr("href"),a.parents().slice(0,6).map((_,e)=>e.tagName+"."+$(e).attr("class")+" "+$(e).text().trim().replace(/\s+/g," ").slice(0,45)).get())
console.log("card",a.closest("li").html()?.replace(/\s+/g," ").slice(0,675))
console.log("upcoming",$("main").text().trim().replace(/\s+/g," ").match(/2027.{0,300}/)?.[0])
const w=await get("https://websunday.net/comics/")
console.log("sunday",w(".p2s1-banner-v__box2").first().html()?.replace(/\s+/g," ").slice(0,400))
for(const term of ["썸원 헤르츠","섬원 헤르츠","야마노 에이","할 포뮬러","테라사카 겐토"]){
try{let $=await get("https://www.yes24.com/Product/Search?domain=BOOK&query="+encodeURIComponent(term));console.log(term,$(".gd_name").slice(0,2).map((_,e)=>$(e).text().trim()+" "+$(e).attr("href")+" "+$(e).closest(".itemUnit").find(".info_auth").text().trim().slice(0,30)).get())}catch{}
await new Promise(r=>setTimeout(r,1000))
}
