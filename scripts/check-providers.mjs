import {load} from "cheerio"
for(const path of ["special_page/kanokari/","special_page/monaxmedaka/","special_page/shanfro/","special_page/bluelock/","info/entry/202610_zureboku_cp","pocket:robots.txt","pocket:title/03245/episode/441037","pocket:title/02758/episode/418285","pocket:red/content/402635"]){
try{
const target=path.startsWith("pocket:")?"https://pocket.shonenmagazine.com/"+path.slice(7):"https://shonenmagazine.com/"+path
const r=await fetch(target,{signal:AbortSignal.timeout(8000)})
if(!r.ok){console.log(r.status,path);if(path.endsWith("robots.txt"))break;continue}
const html=await r.text()
if(path.endsWith("robots.txt")){console.log(html.slice(0,280));if(/Disallow:\s*\/(?:\s|title|red|\*)/.test(html))break;continue}
const $=load(html)
console.log(r.url,$("meta[name=description]").attr("content")?.slice(0,160),$("p").filter((_,e)=>$(e).text().length>50).first().text().trim().slice(0,85))
}catch{console.log("unavailable",path);if(path.endsWith("robots.txt"))break}
await new Promise(r=>setTimeout(r,700))
}
