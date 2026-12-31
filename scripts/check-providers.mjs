import {adapters} from "../lib/sources.ts"
const results=await adapters.Crossref("Japanese manga",3)
if(!results.length)throw Error("Crossref 응답 확인 필요")
console.log("Crossref metadata",results.length)

// Check public bibliographic metadata only. Never download artwork or story pages.
import {load} from "cheerio"
const request=async url=>fetch(url,{headers:{"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"},signal:AbortSignal.timeout(12000)})
for(const url of ["https://www.shonenjump.com/j/","https://www.frontiersin.org/journals/psychology/articles/10.3389/fpsyg.2013.00186/full","https://shonenmagazine.com/"]){
  try{
    const robots=await request(new URL("/robots.txt",url))
    if(robots.status!==404&&!robots.ok)continue
    if(robots.ok){
      const rules=(await robots.text()).split(/\r?\n/).map(x=>x.split("#")[0].trim()).filter(x=>/^disallow:/i.test(x)).map(x=>x.split(":")[1].trim().split("*")[0]).filter(Boolean)
      if(rules.some(path=>new URL(url).pathname.startsWith(path))){console.log(url,"excluded");continue}
    }
    const res=await request(url)
    if(!res.ok||res.url!==url){console.log(url,res.status,res.url);continue}
    const $=load(await res.text())
    const titles=$("h1,h2,h3,h4,time").map((_,e)=>$(e).text().replace(/\s+/g," ").trim().slice(0,70)).get().filter(Boolean)
    console.log("Metadata",url,$("title").text().trim(),titles.slice(0,10))
    if(url.includes("shonenjump")){
      const el=$("h3,h4,h2").filter((_,e)=>$(e).text().includes("ONE PIECE【")).first()
      for(const e of el.parents().slice(0,5))console.log("Release",e.tagName,$(e).attr("class"),$(e).text().trim().replace(/\s+/g," ").slice(0,150))
      console.log("Schedule",$("body").text().replace(/\s+/g," ").match(/.{0,65}ONE PIECE【.{0,290}/)?.[0])
    }
    if(url.includes("frontiersin")){
      const txt=$("body").text().trim().replace(/\s+/g," ")
      console.log("Bibliography",$("meta[name=citation_author]").attr("content"),txt.match(/.{0,95}Creative Commons Attribution.{0,60}/i)?.[0])
      if(/Creative Commons Attribution/i.test(txt))console.log("Findings",txt.match(/.{0,250}blockage.{0,250}/i)?.[0],txt.match(/.{0,190}Z-path.{0,260}/i)?.[0])
    }
  }catch{console.log(url,"unavailable")}
}
