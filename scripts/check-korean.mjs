import {load} from "cheerio"
async function get(url) {
 const r=await fetch(url,{signal:AbortSignal.timeout(13000),headers:{"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}})
 const b=await r.arrayBuffer()
 const html=new TextDecoder(/euc-kr|ks_c_5601/i.test(r.headers.get('content-type')+Buffer.from(b).toString().slice(0,900))?'euc-kr':'utf8').decode(b)
 return {code:r.status,url:r.url,html,$:load(html)}
}
const clean=s=>s.replace(/\s+/g," ").trim()
const pause=()=>new Promise(r=>setTimeout(r,850))
async function inspect(url){
try{
const {code,html,$,url:landing}=await get(url)
console.log(landing,code,$("title").text().slice(0,48))
if(url.includes("robots")){console.log(html.slice(0,320));return}
$("script,style").remove()
console.log(clean($("body").text()).slice(0,445),[...new Set($("a").map((_,e)=>{const s=clean($(e).text()).slice(0,37)+" "+$(e).attr("href");return /발매|발행|코믹스|신간|출간|예정|공지|blog.naver|책|만화/.test(s)?s.slice(0,115):null}).get())].slice(0,16))
}catch(e){console.log(url,e.name)}
}
await Promise.all([inspect("https://www.amusementkorea.co.kr/"),inspect("https://www.amusementkorea.co.kr/robots.txt"),inspect("https://www.ismg.co.kr/robots.txt")])
const r=await get("https://www.ismg.co.kr/robots.txt")
if(r.code===404||r.code===200&&!/Disallow:\s*\/(\s|$)/i.test(r.html))await inspect("https://www.ismg.co.kr/")
