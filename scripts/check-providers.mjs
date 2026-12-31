import {adapters} from "../lib/sources.ts"
const results=await adapters.Crossref("Japanese manga",3)
if(!results.length)throw Error("Crossref 응답 확인 필요")
console.log("Crossref metadata",results.length)

import {load} from "cheerio"
// Public bibliographic lookup. No paid content, reviews or image downloads.
for (const term of ["고지마 아오","本なら売るほど","코지마 아오"]) {
  const query=encodeURIComponent(term)
  for(const url of ["https://www.aladin.co.kr/search/wsearchresult.aspx?SearchTarget=Book&SearchWord="+query,"https://www.yes24.com/Product/Search?domain=BOOK&query="+query]){
    try{
      const res=await fetch(url,{signal:AbortSignal.timeout(10000)})
      const $=load(new TextDecoder(/euc-kr/i.test(res.headers.get('content-type'))?"euc-kr":"utf-8").decode(await res.arrayBuffer()))
      console.log(term,res.status,$('title').text().trim().slice(0,65))
      $(".bo3, .gd_name").slice(0,6).each((_,e)=>{
        const a=$(e)
        console.log(a.text().trim(),a.attr("href")?.split("&")[0],a.closest(".ss_book_box,.itemUnit").find(".info_auth,.info_pub,.info_date,.ss_book_list li:nth-child(3)").text().trim().replace(/\s+/g," ").slice(0,100))
      })
    }catch{console.log("metadata unavailable")}
  }
}
