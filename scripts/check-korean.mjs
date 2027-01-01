import {load} from "cheerio"
async function get(url) {
 const r=await fetch(url,{signal:AbortSignal.timeout(13000),headers:{"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}})
 const b=await r.arrayBuffer()
 const html=new TextDecoder(/euc-kr|ks_c_5601/i.test(r.headers.get('content-type')+Buffer.from(b).toString().slice(0,900))?'euc-kr':'utf8').decode(b)
 return {code:r.status,url:r.url,html,$:load(html)}
}
const clean=s=>s.replace(/\s+/g," ").trim()
const pause=()=>new Promise(r=>setTimeout(r,850))
const check=async(host)=>{
 try{
 const base="https://"+host
 const robots=await get(base+"/robots.txt")
 console.log(host,robots.code,robots.html.startsWith("<")?"html":robots.html.slice(0,300))
 if(robots.code!==404&&(robots.code!==200||/Disallow:\s*\/(\s|$)/i.test(robots.html)))return
 const {$,code,url}=await get(base+"/")
 console.log(url,code,$("title").first().text().trim().slice(0,45),[...new Set($("a").map((_,e)=>{const s=clean($(e).text())+" "+$(e).attr("href");return /신간|출간|발매|출시|만화|일정|블로그|예정|blog.naver|이용약관/.test(s)?s.slice(0,120):null}).get())].slice(0,16))
 }catch(e){console.log(host,e.cause?.code||e.name)}
}
await Promise.all(['www.haksanpub.co.kr','www.dwci.co.kr','www.smge.co.kr','www.somymedia.com','www.bookculture.co.kr','www.yes24.com','www.aladin.co.kr','rss.blog.naver.com','www.daewonci.com'].map(check))
