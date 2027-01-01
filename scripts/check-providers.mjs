import {load} from "cheerio"
const get=async url=>{const r=await fetch(url,{signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error(String(r.status));return [load(new TextDecoder(/euc-kr/i.test(r.headers.get("content-type"))?"euc-kr":"utf8").decode(await r.arrayBuffer())),r.url]}
const wait=()=>new Promise(r=>setTimeout(r,850))
const [m]=await get("https://shonenmagazine.com/comics/smaga/")
for(const title of ["アイドラトリィ","黙示録の四騎士"]){
const el=m(".comic").filter((_,e)=>m(e).text().includes(title)).last()
const links=el.find("a").map((_,e)=>m(e).attr("href")).get()
console.log(title,links)
for(const url of links.filter(h=>h.startsWith("https://pocket.shonenmagazine.com/"))){
try{const [$,page]=await get(url);console.log(page,$("meta[name=description]").attr("content")?.slice(0,230))}catch{}
}
}
const [s]=await get("https://shonenmagazine.com/smaga/")
console.log(s("main").text().trim().replace(/\s+/g," ").slice(170,630))
const [search]=await get("https://shonenmagazine.com/search/?keyword="+encodeURIComponent("アイドラトリィ"))
console.log(search("a").filter((_,e)=>search(e).text().includes("アイドラ")).map((_,e)=>search(e).attr("href")).get().slice(0,9))
