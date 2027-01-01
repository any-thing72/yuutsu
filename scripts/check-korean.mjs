import {load} from "cheerio"
async function get(url) {
 const r=await fetch(url,{signal:AbortSignal.timeout(13000),headers:{"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}})
 const b=await r.arrayBuffer()
 const html=new TextDecoder(/euc-kr|ks_c_5601/i.test(r.headers.get('content-type')+Buffer.from(b).toString().slice(0,900))?'euc-kr':'utf8').decode(b)
 return {code:r.status,url:r.url,html,$:load(html)}
}
const clean=s=>s.replace(/\s+/g," ").trim()
const pause=()=>new Promise(r=>setTimeout(r,850))
for (const name of ["소미미디어","에이케이커뮤니케이션즈","서울미디어코믹스","학산문화사","대원씨아이"]){
try{
const {$}=await get("https://www.yes24.com/Product/Search?domain=BOOK&query="+encodeURIComponent(name)+"&dispNo2=001001008&order=RECENT")
const items=$(".gd_name").toArray().map(e=>$(e).closest(".itemUnit")).filter(x=>x.text().includes("예약판매"))
console.log(name,"예약",items.length,items.slice(0,6).map(x=>clean(x.find(".gd_name").text())+" "+clean(x.find(".info_pub").text())+" "+x.find(".gd_name").attr("href")))
if(name==="소미미디어"&&items.length){console.log("fields",items[0].find(".info_pubGrp").html()?.slice(0,500),items[0].find("*").filter((_,e)=>$(e).text().trim()==="예약판매").last().prop("outerHTML")?.slice(0,180),items[0].find(".gd_name").parent().html()?.slice(0,300))}
}catch(e){console.log(e.name)}
await pause()
}
const {$}=await get("https://www.yes24.com/product/goods/208180045")
console.log("details",clean($(".gd_infoTop").text()).slice(0,250),clean($("#infoset_specific").text()).slice(0,440),clean($("#infoset_goodsCate").text()).slice(0,220))
console.log("other",clean($("body").text()).match(/.{0,30}(2027년 01월 .{3}|원제|출간 예정|발매 예정|출판사 제공).{0,46}/g)?.slice(0,7))

