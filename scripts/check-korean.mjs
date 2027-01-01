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
async function haksan(){
 const b=await chromium.launch({executablePath:process.env.CHROME,args:["--no-sandbox"]})
 try{
 const p=await b.newPage()
 await p.route("**/*",r=>["image","font","media"].includes(r.request().resourceType())?r.abort():r.continue())
 await p.goto("https://www.haksanpub.co.kr/ko/community/2101_swork",{waitUntil:"domcontentloaded"})
 const first=p.locator("main a[href*='2101_swork/']").first()
 console.log("haksan",await first.getAttribute("href",{timeout:18000}))
 await first.click()
 await p.waitForTimeout(4500)
 const $=load(await p.content())
 console.log("haksan data",p.url(),clean(await p.locator("main").innerText()).slice(0,640),$("main img").map((_,e)=>$(e).attr("alt")+" "+$(e).attr("src")?.slice(0,155)).get().slice(-8),$("main table").first().html()?.slice(0,400))
 }finally{await b.close()}
}
async function yes(){
 const r=await get("https://www.yes24.com/robots.txt")
 console.log("allowed",r.html.split("\n").filter(x=>/Search|Category|[Uu]ser-agent/.test(x)).slice(0,18))
 const page=await get("https://www.yes24.com/Product/Category/Display/001001008")
 const $=page.$
 console.log("yes",page.code,$("title").text().trim(),[...new Set($("a").map((_,e)=>{const s=clean($(e).text())+" "+$(e).attr("href");return /예약판매|만화\/라이트노벨|새로 나온 상품|신상품|출간예정/.test(s)?s.slice(0,90):null}).get())].slice(0,13))
 const bk=await get("https://www.bookculture.co.kr/product/detail.html?product_no=148276&cate_no=1&display_group=8")
 console.log("book",bk.$("title").text().trim(),clean(bk.$(".xans-product-detail").text()).slice(0,380))
 for(const u of ["https://blog.naver.com/robots.txt","https://www.aladin.co.kr/robots.txt"]){
 const z=await get(u);console.log(u,z.html.slice(0,130),z.html.split(/User-agent: \*/i).at(-1).slice(0,300))
 }
}
await Promise.allSettled([yes(),haksan()]).then(r=>console.log(r.map(x=>x.reason?.message?.slice(0,120))))
