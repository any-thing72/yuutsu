import {adapters} from "../lib/sources.ts"
const results=await adapters.Crossref("Japanese manga",3)
if(!results.length)throw Error("Crossref 응답 확인 필요")
console.log("Crossref metadata",results.length)

// Check public bibliographic metadata only. Never download artwork or story pages.
import {load} from "cheerio"
const request=async url=>fetch(url,{headers:{"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"},signal:AbortSignal.timeout(12000)})
for(const url of ["https://www.shonenjump.com/j/","https://www.mangataisho.com/","https://www.mangataisho.com/archives/2026.html","https://www.shonenmagazine.com/","https://www.sunday-webry.com/"]){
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
    console.log("Catalog", $("a[href]").map((_,e)=>{const a=$(e),href=a.attr("href");return /news|topics|information|jumpnext|jump\/|serial|202[67]/.test(href)?href+" "+a.text().trim().replace(/\s+/g," ").slice(0,75):null}).get().filter(x=>x.length>12).slice(0,8))
    if(url.includes("mangataisho"))console.log("Award",$("body").text().trim().replace(/\s+/g," ").slice(0,415))
  }catch{console.log(url,"unavailable")}
}
const api="https://www.ebi.ac.uk/europepmc/webservices/rest/"
const result=await request(api+"search?query=DOI:10.3389/fpsyg.2013.00186&format=json")
if(result.ok){
 const m=(await result.json()).resultList.result[0]
 console.log("Publication",m.pmcid,m.authorString,m.isOpenAccess)
 if(m.isOpenAccess==="Y"){
   const $=load(await (await request(api+m.pmcid+"/fullTextXML")).text(),{xml:true})
   console.log("License",$("license").first().text().slice(0,200))
   if(/creativecommons.org\/licenses\/by\//.test($("license").first().attr("xlink:href")||""))
     console.log("Findings",$("abstract").first().text().slice(-850))
 }
}
