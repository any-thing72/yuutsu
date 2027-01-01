import {load} from "cheerio"
async function get(url) {
 const r=await fetch(url,{signal:AbortSignal.timeout(13000),headers:{"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}})
 const b=await r.arrayBuffer()
 const html=new TextDecoder(/euc-kr|ks_c_5601/i.test(r.headers.get('content-type')+Buffer.from(b).toString().slice(0,900))?'euc-kr':'utf8').decode(b)
 return {code:r.status,url:r.url,html,$:load(html)}
}
const clean=s=>s.replace(/\s+/g," ").trim()
const pause=()=>new Promise(r=>setTimeout(r,850))
const sites=["www.akitashoten.co.jp/books/upcoming","www.hakusensha.co.jp/shinkan","shogakukan-comic.jp/release","www.kadokawa.co.jp/calendar/?target=&largeGenre=12","magazine.jp.square-enix.com/top/calendar/","www.shueisha.co.jp/books/newcomics/","www.kodansha.co.jp/comic/calendar","www.amusementkorea.co.kr/bbs/board.php?bo_table=m04_03&wr_id=295"]
await Promise.all(sites.map(async(site,i)=>{
try{const {code,url,$,html}=await get("https://"+site)
$("script,style,svg").remove()
const root=$("main").length?$("main"):$("body")
console.log(i,code,url,$("title").first().text().trim().slice(0,45),clean(root.text()).slice(0,275))
console.log(i,"a",root.find("a[href]").map((_,e)=>{let h=$(e).attr("href");return /book|comic|product|item|isbn|detail|volume|calendar/.test(h)?h:null}).get().slice(-7),root.find("tr").eq(1).prop("outerHTML")?.replace(/\s+/g," ").slice(0,410))
if(i===7)console.log("ak",$("#bo_v").length,root.find("img").map((_,e)=>$(e).attr("src")).get().slice(-12))
if(i===3)console.log("genre",$("a[href*=largeGenre]").map((_,e)=>$(e).attr("href").slice(-5)+" "+clean($(e).parent().parent().parent().text()).slice(0,22)).get().slice(0,13))
}catch(e){console.log(site,e.name)}}))

