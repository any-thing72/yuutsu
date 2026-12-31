import {adapters} from "../lib/sources.ts"
const results=await adapters.Crossref("Japanese manga",3)
if(!results.length)throw Error("Crossref 응답 확인 필요")
console.log("Crossref metadata",results.length)

import {load} from "cheerio"
// Confirm Korean edition details via public book metadata.
for (const isbnPage of ["https://www.yes24.com/product/goods/193184519","https://www.yes24.com/product/goods/199436574","https://www.aladin.co.kr/shop/wproduct.aspx?ItemId=397412056"]) {
  try{
    const res=await fetch(isbnPage,{signal:AbortSignal.timeout(9000)})
    const $=load(new TextDecoder(/euc-kr/i.test(res.headers.get('content-type'))?"euc-kr":"utf-8").decode(await res.arrayBuffer()))
    console.log(res.status,$("title").text().trim(),$(".gd_date").first().text(),$("meta[property='og:description']").attr("content")?.slice(0,190))
    console.log($("#infoset_specific").text().replace(/\s+/g," ").trim().slice(0,150))
  }catch{console.log("metadata unavailable")}
}
