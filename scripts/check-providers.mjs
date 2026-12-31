import {adapters} from "../lib/sources.ts"
const results=await adapters.Crossref("Japanese manga",3)
if(!results.length)throw Error("Crossref 응답 확인 필요")
console.log("Crossref metadata",results.length)
import { load } from "cheerio"
const headers={"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}
const headers={"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}
await Promise.all(["https://natalie.mu/comic","https://blog.www.sunday-webry.com/feed","https://blog.www.sunday-webry.com/terms_of_service","https://www.shonenjump.com/j/","https://shonenmagazine.com/","https://websunday.net/","https://www.shueisha.co.jp/"].map(async url=>{
 try{
 const res=await fetch(url,{headers,signal:AbortSignal.timeout(12000),redirect:"error"})
 let html=await res.text(), $=load(html)
 console.log(url,res.status,$('title').first().text().slice(0,55),$("footer a,link[rel='alternate'],a[href*='feed'],a[href*='rss']").map((_,e)=>$(e).attr('href')+" "+$(e).text().trim().slice(0,12)).get().filter(s=>!s.includes("twitter")&&!s.includes("x.com")).slice(-22).join(" | ").slice(0,820))
 if(url.includes("terms"))console.log("terms",$("body").text().replace(/\s+/g,' ').match(/.{0,20}(?:自動|収集|転載|複製|クロー|ロボット|リンク|商用|営利).{0,40}/g)?.slice(0,10))
 if(url.endsWith("/feed"))console.log("atom",load(html,{xml:true})("entry").slice(0,6).map((_,e)=>$(e).find("title").text().trim().slice(0,52)).get())
 if(url.includes("shonenjump"))console.log("url",$(".c-newInfoCard__title").slice(0,2).map((_,x)=>$(x).closest("a").attr("href")).get(),$("a").map((_,x)=>$(x).attr("href")+" "+$(x).text().trim().slice(0,22)).get().slice(-13))
 if(url.includes("shonenmagazine")||url.includes("websunday"))console.log("newslinks",url, $("a[href*='news']").slice(0,4).map((_,e)=>$(e).attr("href")+" "+$(e).text().replace(/\s+/g," ").slice(0,65)).get())
 }catch(e){console.log(url,e.message)}
}))
