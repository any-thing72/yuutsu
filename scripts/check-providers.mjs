import {load} from 'cheerio'
async function get(url){
const r=await fetch(url,{signal:AbortSignal.timeout(12000),redirect:"error"})
if(!r.ok)throw Error(String(r.status))
return load(await r.text())
}
for(const k of ["roboko","nueno","exorcistkiyoshi","someone","halformula","uranoreport","glaykeith","cannonmaster","sakamoto"]){
try{
const $=await get("https://www.shonenjump.com/j/rensai/_list/"+k+"/")
console.log(k,$("meta[name=description]").attr("content")?.slice(0,90),$("p").filter((_,e)=>$(e).text().trim().length>50).first().text().trim().slice(0,105))
}catch{console.log("no",k)}
await new Promise(r=>setTimeout(r,700))
}
for(const path of ["/smaga/","/"]){
try{
const $=await get("https://shonenmagazine.com"+path)
console.log("magazine",path,$("a[href]").filter((_,e)=>/彼女、お借|メダカ|シャングリラ|ズレた解釈|ジャンボ|ブルーロック|ゆめねこ/.test($(e).text()+$(e).find("img").attr("alt"))).map((_,e)=>$(e).attr("href")).get().slice(0,16))
}catch{console.log("no",path)}
}
const mag=await get("https://shonenmagazine.com/smaga/")
console.log("links",mag('a').map((_,e)=>mag(e).attr("href")).get().filter(x=>x&&!/search|info|x\.com/.test(x)).slice(0,48))
console.log("story",mag("main").text().trim().replace(/\s+/g," ").slice(0,180))
const jump=await get("https://www.shonenjump.com/j/rensai/_list/halformula/")
console.log("jump",jump("main").text().trim().replace(/\s+/g," ").slice(0,245),jump("a").map((_,e)=>jump(e).attr("href")).get().filter(x=>x.includes("halformula")).slice(0,5))
