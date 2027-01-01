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
 await p.goto("https://www.haksanpub.co.kr/ko/community/2101_swork/1296",{waitUntil:"domcontentloaded"})
 const btn=p.getByText("작품 검색",{exact:true}).first()
 console.log("search",await btn.evaluate(el=>el.parentElement.outerHTML.slice(0,400),undefined,{timeout:12000}))
 await btn.click({timeout:5000})
 await p.waitForTimeout(2100)
 console.log("clicked",clean(await p.locator("body").innerText()).slice(-780))
 }finally{await b.close()}
}
async function yes(){
 for(const path of ["/Product/Search?domain=BOOK&query="+encodeURIComponent("소미미디어")+"&dispNo2=001001008&order=RECENT","/product/category/attentionnewproduct?categoryNumber=001001008","/Product/Search?domain=BOOK&query="+encodeURIComponent("구룡 제네릭 로맨스 12")]){
 const {$,code,url}=await get("https://www.yes24.com"+path)
 console.log("yes",code,url,clean($('title').text()).slice(0,38),$(".gd_name").slice(0,4).map((_,e)=>clean($(e).closest(".itemUnit").find(".info_pubGrp").text()).slice(0,90)+clean($(e).text()).slice(0,52)+" "+$(e).attr("href")).get())
 console.log($("a").filter((_,e)=>/발매일순|최신순|출간일순|예약판매/.test(clean($(e).text()))).slice(0,5).map((_,e)=>$(e).prop("outerHTML").slice(0,180)).get())
 if(path.includes("Search"))console.log(clean($(".gd_name").first().closest(".itemUnit").text()).slice(0,215))
 await pause()
 }
}
await Promise.allSettled([yes(),haksan()]).then(r=>console.log(r.map(x=>x.reason?.message?.slice(0,120))))
