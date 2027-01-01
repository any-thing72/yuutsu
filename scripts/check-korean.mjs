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
await Promise.all([0,2,3,4,6].map(async i=>{
const {url,$,html}=await get("https://"+sites[i]);$("script,style,svg").remove()
const selector=['a[href^="/books/978"]','','a[href^="/book?isbn="]','a[href^="/product/0"],a[href^="/product/3"]','*','','a[href*="/comic/products/"]'][i]
let a=$(selector).eq(2)
if(i===4)a=$("*").filter((_,e)=>!$(e).children().length&&/2027\.1\.\d+/.test($(e).text())).eq(2)
console.log("html"+i,html.length,$('title').text().trim().slice(0,42),a.parents().map((_,e)=>e.tagName+"."+$(e).attr("class")?.slice(0,35)+" "+clean($(e).prev().text()).slice(0,15)).get().slice(0,6),clean(a.parent().prop("outerHTML")||"").slice(0,700))
if(i===3)console.log("kado",$('a[href*="/product/"]').map((_,e)=>$(e).attr('href')).get().slice(-6),clean($("body").text()).slice(-700,-230))
if(i===4)console.log("sq",clean(a.parent().parent().html()||"").slice(0,530))
if(i===0)console.log("aki",clean(a.parent().parent().html()).slice(0,355))
if(i===2)console.log("sho",clean(a.parent().parent().html()).slice(0,370),$("a[href*=release]").map((_,e)=>$(e).attr("href")).get().slice(0,6))
if(i===6)console.log("kod",clean(a.parent().parent().html()).slice(0,560))
}))
