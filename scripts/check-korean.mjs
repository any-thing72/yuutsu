import {load} from "cheerio"
async function get(url) {
 const r=await fetch(url,{signal:AbortSignal.timeout(13000),headers:{"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}})
 const b=await r.arrayBuffer()
 const html=new TextDecoder(/euc-kr|ks_c_5601/i.test(r.headers.get('content-type')+Buffer.from(b).toString().slice(0,900))?'euc-kr':'utf8').decode(b)
 return {code:r.status,url:r.url,html,$:load(html)}
}
const clean=s=>s.replace(/\s+/g," ").trim()
const pause=()=>new Promise(r=>setTimeout(r,850))
import {chromium} from "playwright-core"
const browser=await chromium.launch({executablePath:process.env.CHROME,args:['--no-sandbox']})
async function pageInfo(url){
const p=await browser.newPage()
await p.route("**/*",r=>["image","font","media"].includes(r.request().resourceType())?r.abort():r.continue())
try{
await p.goto(url,{waitUntil:"domcontentloaded",timeout:18000})
await p.waitForTimeout(4600)
const html=await p.content()
const $=load(html)
console.log(p.url(),(await p.locator("body").innerText()).replace(/\s+/g," ").slice(0,880))
console.log("links",[...new Set($("a").map((_,e)=>{const s=clean($(e).text())+" "+$(e).attr("href");return /신간|출간|발매|출시|만화|일정|예정|swork|comics|약관/.test(s)?s.slice(0,105):null}).get())].slice(-10))
if(url.includes("haksan")) console.log("elements",$("main").html()?.slice(-730),$("button").map((_,e)=>clean($(e).text()).slice(0,30)).get().slice(-20))
}catch(e){console.log(url,e.message.slice(0,90))}finally{await p.close()}
}
await Promise.all(["https://www.haksanpub.co.kr/ko/community/2101_swork","https://www.dwci.co.kr/","https://www.dncmedia.co.kr/","https://www.daewonmedia.com/"].map(pageInfo))
await browser.close()
const yes=await get("https://www.yes24.com/robots.txt");console.log("yes",yes.html.slice(0,1000))
