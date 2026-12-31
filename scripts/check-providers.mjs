import {adapters} from "../lib/sources.ts"
const results=await adapters.Crossref("Japanese manga",3)
if(!results.length)throw Error("Crossref 응답 확인 필요")
console.log("Crossref metadata",results.length)
import {load} from "cheerio"
const headers={"User-Agent":"MANAZASHI/1.0 (+https://yuutsu.vercel.app)"}
const get=async url=>{let r=await fetch(url,{headers,signal:AbortSignal.timeout(12000)});if(!r.ok)return load("");return load(new TextDecoder(/euc-kr/i.test(r.headers.get("content-type"))?"euc-kr":"utf8").decode(await r.arrayBuffer()))}
await Promise.all(["https://www.shueisha.co.jp/books/comics/","https://www.shonenjump.com/j/rensai/_list/sakamoto/","https://www.shonenjump.com/j/rensai/_list/someone/","https://websunday.net/","https://shonenmagazine.com/"].map(async url=>{
try{let $=await get(url); console.log(url,$("title").first().text().trim(),$("a[href]").map((_,e)=>{let t=$(e).text().trim().replace(/\s+/g," "),h=$(e).attr("href");return /新刊|発売予定|コミックス|ISBN|^https:.*(s-book|books\/items|books-manga|books\/search)/i.test(t+h)?h+" "+t.slice(0,32):null}).get().slice(0,6),$("body").text().replace(/\s+/g," ").match(/.{0,12}(?:2027年1月|2027年01月|2027.01.04).{0,62}/)?.[0])}catch{}
}))
for(const term of ["悪祓士のキヨシくん","さむわんへるつ","HAL FORMULA","ウラのレポート","グレイキースの魔界語訳録","カノンマスター","SAKAMOTO DAYS"]){
try{let $=await get("https://www.yes24.com/Product/Search?domain=BOOK&query="+encodeURIComponent(term));console.log("KOR",term,$(".gd_name").slice(0,2).map((_,e)=>$(e).text().trim()+" "+$(e).attr("href")+" "+$(e).closest(".itemUnit").find(".info_auth").text().trim().slice(0,30)).get())}catch{}
await new Promise(r=>setTimeout(r,900))
}
