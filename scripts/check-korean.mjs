import {load} from "cheerio"
async function get(url) {
 const r=await fetch(url,{signal:AbortSignal.timeout(13000),headers:{"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}})
 const b=await r.arrayBuffer()
 const html=new TextDecoder(/euc-kr|ks_c_5601/i.test(r.headers.get('content-type')+Buffer.from(b).toString().slice(0,900))?'euc-kr':'utf8').decode(b)
 return {code:r.status,url:r.url,html,$:load(html)}
}
const clean=s=>s.replace(/\s+/g," ").trim()
const pause=()=>new Promise(r=>setTimeout(r,850))
for(const path of ["/ko/community/2101_swork","/ko/product/1111_comics","/ko/policy/terms"]){
const {$,code,url,html}=await get("https://www.haksanpub.co.kr"+path)
$("script,style,svg").remove()
console.log(code,url,clean($("body").text()).slice(0,740))
console.log("links",$("a[href]").map((_,e)=>$(e).attr("href")).get().filter(x=>x.includes("swork")||x.includes("detail")).slice(0,5))
console.log("terms",clean($("body").text()).match(/.{0,24}(자동|수집|복제|크롤|저작권).{0,64}/g)?.slice(-6))
await pause()
}
const dw=await get("https://www.dwci.co.kr/")
console.log("dw",dw.html.slice(0,420))
for(const host of ["www.smgcomic.com","www.somymedia.com","www.somy.co.kr","www.daewonmedia.com","www.bookcube.com","www.aniplustv.com","www.sprezzatura.co.kr","www.dncmedia.co.kr","www.jswon.co.kr","www.sbooks.co.kr"]){
try{let r=await fetch("https://"+host+"/robots.txt",{signal:AbortSignal.timeout(3800)});console.log(host,r.status,(await r.text()).slice(0,80))}catch{console.log(host,"n/a")}
}
