import {load} from "cheerio"
async function get(url) {
 const r=await fetch(url,{signal:AbortSignal.timeout(13000),headers:{"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}})
 const b=await r.arrayBuffer()
 const html=new TextDecoder(/euc-kr|ks_c_5601/i.test(r.headers.get('content-type')+Buffer.from(b).toString().slice(0,900))?'euc-kr':'utf8').decode(b)
 return {code:r.status,url:r.url,html,$:load(html)}
}
const clean=s=>s.replace(/\s+/g," ").trim()
const pause=()=>new Promise(r=>setTimeout(r,850))
async function inspect(host,path="/"){
try{
const r=await get("https://"+host+"/robots.txt")
console.log(host,r.code,r.html.trim().startsWith("<")?"html":r.html.slice(0,260))
if(r.code!==404&&(r.code!==200||/User-agent:\s*\*\s+Disallow:\s*\/(\s|$)/i.test(r.html)))return
const {code,$,url}=await get("https://"+host+path)
console.log(url,code,$("title").text().trim().slice(0,60),[...new Set($('a[href]').map((_,e)=>{const txt=clean($(e).text())+" "+$(e).attr("href");return /発売|新刊|予定|calendar|新着コミック/.test(txt)&&txt.length<120?txt:null}).get())].slice(0,10))
}catch(e){console.log(host,e.name,e.cause?.code)}
}
await Promise.all(["www.akitashoten.co.jp","www.hakusensha.co.jp","shogakukan-comic.jp","www.kadokawa.co.jp","magazine.jp.square-enix.com","www.shueisha.co.jp","www.kodansha.co.jp","bookclub.kodansha.co.jp","www.shogakukan.co.jp"].map(x=>inspect(x,x.startsWith('magazine.')?"/top/":"/")))
for(const id of [295,293]){
 const {$}=await get("https://www.amusementkorea.co.kr/bbs/board.php?bo_table=m04_03&wr_id="+id)
 console.log("AK",id,clean($("#bo_v_con").text()).slice(0,500),$("#bo_v_con img").map((_,e)=>$(e).attr("src")).get().slice(0,3))
 await pause()
}
