import {load} from "cheerio"
const get=async url=>{const r=await fetch(url,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error(String(r.status));return [load(new TextDecoder(/euc-kr/i.test(r.headers.get("content-type"))?"euc-kr":"utf8").decode(await r.arrayBuffer())),r.url]}
const wait=()=>new Promise(r=>setTimeout(r,850))
async function series(){
const [m]=await get("https://shonenmagazine.com/smaga/")
for(const w of ["よわよわ","黙示録","真夜中","魔法使い","千仙","ゼロと","スルガ","カッコウ","ガチアクタ","灰仭","青のミブロ","アイドラ"]){
const el=m("main *").filter((_,e)=>!m(e).children().length&&m(e).text().includes(w)).first()
const href=el.parents().filter((_,e)=>m(e).find("a").length>0).first().find("a").map((_,e)=>m(e).attr("href")).get().find(h=>h.startsWith("https://pocket.shonenmagazine.com/"))
if(!href){console.log("missing",w);continue}
try{const [$,url]=await get(href);console.log(w,el.text().trim(),url,$('meta[name="description"]').attr("content")?.slice(0,165))}catch{console.log("error",href)}
await wait()
}}
async function books(){
for(const term of ["요와요와 선생","약해 빠진 선생","묵시록의 4기사","한밤중 하트튠","뻐꾸기 커플","가치아쿠타","오구레 이토","푸른 미부로","스루가 메테오","제로와 햐쿠","아이돌래트리","마법사의 밤 만화"]){
try{let [$]=await get("https://www.yes24.com/Product/Search?domain=BOOK&query="+encodeURIComponent(term));console.log(term,$(".gd_name").slice(0,2).map((_,e)=>$(e).text().trim()+" "+$(e).attr("href")+" "+$(e).closest(".itemUnit").find(".info_auth").text().trim().slice(0,28)).get())}catch{}
await wait()
}}
await Promise.all([series(),books()])
