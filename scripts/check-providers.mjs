import {adapters} from "../lib/sources.ts"
const results=await adapters.Crossref("Japanese manga",3)
if(!results.length)throw Error("Crossref 응답 확인 필요")
console.log("Crossref metadata",results.length)
import { load } from "cheerio"
const headers={"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}
// Check the public Japanese news index for syndicated links, never fetch the target article.
for (const query of ["site:natalie.mu/comic/news when:14d","コミックナタリー when:14d"]) {
 const u=new URL("https://news.google.com/rss/search")
 u.search=new URLSearchParams({q:query,hl:"ja",gl:"JP",ceid:"JP:ja"}).toString()
 const r=await fetch(u,{headers,redirect:"manual",signal:AbortSignal.timeout(15000)})
 const $=load(await r.text(),{xml:true})
 console.log("Index",r.status,$("item").length,$("item").slice(0,5).map((_,x)=>[$(x).find("source").attr("url"),$(x).find("source").text(),$(x).find("title").text().slice(0,50)].join(" ")).get())
}
