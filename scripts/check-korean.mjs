import {load} from "cheerio"
async function get(url) {
 const r=await fetch(url,{signal:AbortSignal.timeout(13000),headers:{"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}})
 const b=await r.arrayBuffer()
 const html=new TextDecoder(/euc-kr|ks_c_5601/i.test(r.headers.get('content-type')+Buffer.from(b).toString().slice(0,900))?'euc-kr':'utf8').decode(b)
 return {code:r.status,url:r.url,html,$:load(html)}
}
const clean=s=>s.replace(/\s+/g," ").trim()
const pause=()=>new Promise(r=>setTimeout(r,850))
const dw=await get("https://www.dwci.co.kr/front/event/noticeView?iIdx=120")
const $=dw.$
const row=$("*").filter((_,e)=>$(e).text().includes("겁쟁이 페달")).last()
console.log("rows",row.prop("outerHTML")?.slice(0,220),row.parent().html()?.slice(0,370),row.parents().map((_,e)=>e.tagName+"."+$(e).attr("class")).get().slice(0,7),clean(row.parent().parent().text()).slice(-450))
const s=await get("https://www.seoulmediacomics.com/")
const a=s.$
console.log("seoul",clean(a('body').text()).slice(0,340),[...new Set(a('a').map((_,e)=>clean(a(e).text()).slice(0,25)+" "+a(e).attr("href")).get())].slice(0,42))
const hosts=["www.amusementkorea.co.kr","www.amusementkorea.com","www.somimedia.co.kr","www.somimedia.com","somimedia.com","www.akcommunication.co.kr","www.akbooks.co.kr","www.somymedia.co.kr","www.akcomics.com"]
await Promise.all(hosts.map(async h=>{try{let robot=await get("https://"+h+"/robots.txt");if(robot.code===200&&/Disallow:\s*\/(\s|$)/i.test(robot.html))return
if(h==="www.akcomics.com")await new Promise(r=>setTimeout(r,10100))
const {url,$}=await get("https://"+h+"/");console.log(url,$("title").text().trim(),clean($("body").text()).slice(0,150))}catch{console.log("no",h)}}))
