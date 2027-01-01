import {load} from "cheerio"
async function get(url) {
 const r=await fetch(url,{signal:AbortSignal.timeout(13000),headers:{"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}})
 const b=await r.arrayBuffer()
 const html=new TextDecoder(/euc-kr|ks_c_5601/i.test(r.headers.get('content-type')+Buffer.from(b).toString().slice(0,900))?'euc-kr':'utf8').decode(b)
 return {code:r.status,url:r.url,html,$:load(html)}
}
const clean=s=>s.replace(/\s+/g," ").trim()
const pause=()=>new Promise(r=>setTimeout(r,850))
const page=await get("https://www.dwci.co.kr/front")
const links=page.$('a[href*="noticeView"]').map((_,e)=>page.$(e).attr("href")).get()
console.log('dwci',page.code,links.slice(0,4),page.$('a[href*="blog.naver"]').first().attr("href"))
if(links[0]){
 const {url,$}=await get("https://www.dwci.co.kr"+links[0])
 $("script,style").remove()
 console.log(url,clean($("body").text()).slice(0,900),$("img").map((_,e)=>$(e).attr("src")).get().slice(-8))
 console.log("elements",$("p,td").filter((_,e)=>$(e).text().includes("날짜")).first().parent().html()?.slice(0,500))
}
async function check(host){
 try{const b='https://'+host
 const robots=await get(b+'/robots.txt')
 console.log(host,robots.code,robots.html.slice(0,100))
 if(robots.code!==404&&(robots.code!==200||/Disallow:\s*\/(\s|$)/i.test(robots.html)))return
 const {$,url,code}=await get(b+'/')
 console.log(code,url,$("title").text().slice(0,55),$("a").map((_,e)=>{let s=clean($(e).text())+" "+$(e).attr("href");return /출간|발매|예정|신간|코믹스|blog.naver|일정/.test(s)?s.slice(0,115):null}).get().slice(0,7))
 }catch(e){console.log(host,e.cause?.code||e.name)}
}
await Promise.all(['www.somymedia.com','somymedia.com','www.somymedia.co.kr','www.somymedia.kr','www.seoulmedia.co.kr','www.seoulmediacomics.com','www.smgcomics.com','www.smgcomics.co.kr','www.akcomics.co.kr','www.atex.co.kr','www.akbooks.co.kr','www.akplaza.co.kr','www.akcomics.com','www.anibooks.com','www.somy-media.com','www.somymedia.co.kr','www.somy.biz','www.somymedia.net','www.somymedia.com'].filter((x,i,a)=>a.indexOf(x)===i).map(check))
