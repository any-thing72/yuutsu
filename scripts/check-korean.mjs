import {load} from "cheerio"
async function get(url) {
 const r=await fetch(url,{signal:AbortSignal.timeout(13000),headers:{"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}})
 const b=await r.arrayBuffer()
 const html=new TextDecoder(/euc-kr|ks_c_5601/i.test(r.headers.get('content-type')+Buffer.from(b).toString().slice(0,900))?'euc-kr':'utf8').decode(b)
 return {code:r.status,url:r.url,html,$:load(html)}
}
const clean=s=>s.replace(/\s+/g," ").trim()
const pause=()=>new Promise(r=>setTimeout(r,850))
const sites=["www.akitashoten.co.jp/books/upcoming","www.hakusensha.co.jp/shinkan/","shogakukan-comic.jp/release","www.kadokawa.co.jp/calendar/?target=&largeGenre=13","magazine.jp.square-enix.com/top/calendar/","www.shueisha.co.jp/books/newcomics/","www.kodansha.co.jp/comic/calendar/202701","www.amusementkorea.co.kr/bbs/board.php?bo_table=m04_03&wr_id=295"]
await Promise.all([0,3,7].map(async i=>{
 const {url,$}=await get("https://"+sites[i]);$("script,svg,img,style").remove()
 if(i===0){
 const row=$('a[href^="/books/978"]').eq(2)
 console.log("day",clean(row.parent().parent().html()).slice(0,900),clean(row.html()).slice(-500),$("button").map((_,e)=>clean($(e).text())).get().slice(0,15))
 }
 if(i===3){const row=$('.calendar-book-detail').eq(3);console.log("kado",clean(row.html()).slice(0,1200),clean(row.closest('.calendar-result-list').parent().prev().prop('outerHTML')||"").slice(0,270))}
 if(i===7){
 const q=await get("https://www.amusementkorea.co.kr/bbs/board.php?bo_table=m04_03")
 console.log("ak",q.$("a[href*=wr_id]").map((_,e)=>clean(q.$(e).text()).slice(0,38)+" "+q.$(e).attr("href")).get().slice(0,6))
 }
}))
const { $ }=await get("https://www.dwci.co.kr/front/event/noticeView?iIdx=120")
$(".view-contents br").replaceWith("\n")
console.log("dw", $(".view-contents").text().split("\n").map(clean).filter(x=>/가치|공주|블루|데이즈|소방|누에|도쿄|하트|드림|뻐꾸기|허니|엑소|로보코|카구|킹덤|피스|가족|스파이|주술|하이큐|사랑|프론티어|학원|마법|진격|귀멸|샤먼|묵시록/.test(x)).slice(0,35))

