import {adapters} from "../lib/sources.ts"
const results=await adapters.Crossref("Japanese manga",3)
if(!results.length)throw Error("Crossref 응답 확인 필요")
console.log("Crossref metadata",results.length)
import { load } from "cheerio"
const headers={"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}
await Promise.all(["https://natalie.mu/comic/feed/news","https://shonenmagazine.com/feed/","https://websunday.net/feed/","https://www.shueisha.co.jp/news/pressrelease/","https://blog.www.sunday-webry.com/terms_of_service","https://blog.www.sunday-webry.com/feed","https://www.shonenjump.com/j/","https://shonenmagazine.com/info/"].map(async url=>{
 try{
 const res=await fetch(url,{headers,signal:AbortSignal.timeout(12000),redirect:"error"})
 let html=await res.text(), xml=url.includes('/feed'),$=load(html,{xml})
 console.log(url,res.status,res.headers.get("content-type"),$("title").first().text().slice(0,40))
 if(url.includes("terms"))console.log("terms",$("body").text().replace(/\s+/g,' ').match(/.{0,12}(?:収集|転載|複製|クローラ|ロボット|リンク|商用|営利).{0,30}/g)?.slice(-13))
 if(xml)console.log("feed",url,$("entry,item").slice(0,3).map((_,e)=>$(e).find("title").text().trim().slice(0,45)+" "+($(e).find("link").attr('href')||$(e).find("link").text())+" "+$(e).find("published,pubDate").text()).get())
 if(url.includes("shonenjump"))console.log("jump",$(".c-newInfoCard__title").first().closest("li").html()?.replace(/\s+/g,' ').slice(0,750),$("a[href*='notice/']").slice(0,2).map((_,x)=>$(x).attr('href')+$(x).text().trim().replace(/\s+/g,' ').slice(0,65)).get())
 if(url.includes("/info/")||url.includes("pressrelease"))console.log("links",url, $("a").filter((_,e)=>/2026[.年\/\-]/.test($(e).text())).slice(0,4).map((_,e)=>$(e).attr("href")+" "+$(e).text().replace(/\s+/g," ").slice(0,80)).get())
 }catch(e){console.log(url,e.message)}
}))
