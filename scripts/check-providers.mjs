import {adapters} from "../lib/sources.ts"
const results=await adapters.Crossref("Japanese manga",3)
if(!results.length)throw Error("Crossref 응답 확인 필요")
console.log("Crossref metadata",results.length)
import { load } from "cheerio"
const headers={"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}
async function inspect(url) {
 const u=new URL(url)
 const get=async x=>fetch(x,{headers,signal:AbortSignal.timeout(12000),redirect:"error"})
 try{
 const r=await get(new URL('/robots.txt',url))
 const rules=r.ok?await r.text():""
 console.log("robots",u.host,r.status,rules.split("\n").filter(x=>/^(User-agent|Disallow|Allow):/i.test(x)).slice(0,16).join(" ").slice(0,380))
 if(!r.ok&&r.status!==404)return
 if(/User-agent:\s*\*\s+Disallow:\s*\/\s*(?:\n|$)/i.test(rules))return
 const res=await get(url)
 const $=load(await res.text())
 const links=$('a[href],link[rel=alternate]').map((_,e)=>{let a=$(e),h=a.attr('href'),t=a.text().replace(/\s+/g,' ').trim();return /rss|feed|atom|terms|policy|copyright|利用規約|著作権|当サイト|サイトポリシー|ご利用|リンクについて/i.test(h+" "+t)?h+" "+t.slice(0,28):null}).get()
 console.log("page",url,res.status,$("title").text().slice(0,45),[...new Set(links)].slice(0,14).join(" | "))
 if(u.host==="www.shonenjump.com"){
  const e=$("h2,h3,h4").filter((_,x)=>/【\d+】/.test($(x).text())).first()
  console.log("book",e.parent().parent().html()?.slice(0,700),e.closest("ul").prev().text().trim().slice(0,65),e.closest("ul").parent()[0]?.tagName)
  console.log("days",$("ul").filter((_,x)=>$(x).text().includes("【")).map((_,x)=>$(x).prev().text().trim().slice(0,25)).get().slice(0,8))
 }
 }catch(e){console.log("unavailable",url,e.name)}
}
await Promise.all(["https://natalie.mu/comic","https://www.shonenjump.com/j/","https://shonenmagazine.com/","https://blog.www.sunday-webry.com/","https://www.kadokawa.co.jp/","https://websunday.net/"].map(inspect))
