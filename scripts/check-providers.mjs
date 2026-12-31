import {adapters} from "../lib/sources.ts"
const results=await adapters.Crossref("Japanese manga",3)
if(!results.length)throw Error("Crossref 응답 확인 필요")
console.log("Crossref metadata",results.length)

// Check public bibliographic metadata only. Never download artwork or story pages.
import {load} from "cheerio"
const request=async url=>fetch(url,{headers:{"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"},signal:AbortSignal.timeout(12000)})
for(const url of ["https://www.shonenjump.com/j/comics/","https://www.mangataisho.com/","https://www.shueisha.co.jp/books/","https://www.viz.com/one-piece"]){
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
    console.log("Catalog", $("a[href]").map((_,e)=>{const a=$(e),href=a.attr("href");return /books|isbn|comics\/|award|archives|product/.test(href)?href+" "+a.text().trim().replace(/\s+/g," ").slice(0,55):null}).get().slice(0,7))
  }catch{console.log(url,"unavailable")}
}
for(const doi of ["10.3389/fpsyg.2013.00186","10.3389/fpsyg.2014.00680"]){
  const res=await request("https://api.crossref.org/works/"+doi)
  if(res.ok){const {message:m}=await res.json();console.log(doi,m.title,m.license?.[0]?.URL);if(/creativecommons.org\/licenses\/by\//.test(m.license?.[0]?.URL)) console.log(m.abstract?.slice(0,650))}
}
