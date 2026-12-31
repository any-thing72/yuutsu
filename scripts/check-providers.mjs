import {adapters} from "../lib/sources.ts"
const results=await adapters.Crossref("Japanese manga",3)
if(!results.length)throw Error("Crossref 응답 확인 필요")
console.log("Crossref metadata",results.length)
import {load} from "cheerio"
const headers={"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}
const get=async url=>{let r=await fetch(url,{headers,signal:AbortSignal.timeout(12000)});if(!r.ok)return load("");return load(new TextDecoder(/euc-kr/i.test(r.headers.get("content-type"))?"euc-kr":"utf8").decode(await r.arrayBuffer()))}
for(const url of ["https://shonenmagazine.com/comics/smaga/","https://websunday.net/comics/","https://www.shonenjump.com/j/rensai/_list/sakamoto/"]){
 try{
 const $=await get(url)
 console.log(url,$("title").first().text().trim(),$("main").text().trim().replace(/\s+/g," ").slice(0,175))
 let a=$("a[href*='isbn'],a[href*='kodansha.co.jp/'],a[href*='shogakukan.co.jp/books/']").first()
 console.log(a.attr("href"),a.parents().slice(0,5).map((_,e)=>e.tagName+"."+$(e).attr("class")+" "+$(e).text().trim().replace(/\s+/g," ").slice(0,85)).get())
 console.log($("a[href*='comics/']").map((_,e)=>$(e).attr("href")).get().slice(0,8))
 }catch{}
}
for(const term of ["우스이 쇼이치","키요시 군","야마노에이","사무완","테라사카 켄토"]){
try{let $=await get("https://www.yes24.com/Product/Search?domain=BOOK&query="+encodeURIComponent(term));console.log(term,$(".gd_name").slice(0,2).map((_,e)=>$(e).text().trim()+" "+$(e).attr("href")+" "+$(e).closest(".itemUnit").find(".info_auth").text().trim().slice(0,30)).get())}catch{}
await new Promise(r=>setTimeout(r,1000))
}
