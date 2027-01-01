import {adapters} from "../lib/sources.ts"
const results=await adapters.Crossref("Japanese manga",3)
if(!results.length)throw Error("Crossref 응답 확인 필요")
console.log("Crossref metadata",results.length)

// Only request public URLs on the production domain. Do not follow feed links off-site.
import { load } from "cheerio"
import assert from "node:assert/strict"
const origin = "https://yuutsu.vercel.app"
async function read(path) {
  const response = await fetch(origin + path, {redirect:"error",signal:AbortSignal.timeout(20000)})
  assert.equal(response.status,200)
  return response.text()
}
const rss = load(await read("/rss.xml"),{xml:true})
const sitemap = load(await read("/sitemap.xml"),{xml:true})
const paths = new Set(sitemap("loc").map((_,e)=>sitemap(e).text()).get())
const news = await read("/articles?category=" + encodeURIComponent("뉴스"))
const seen = new Set()
for(const item of rss("item").toArray()){
  const body=rss(item).find("description").text()
  if(!body.includes("자동으로 등록한 일본판 소식"))continue
  const link=rss(item).find("link").text()
  const path=new URL(link).pathname
  assert.match(path,/^\/article\/[a-f0-9-]{36}$/)
  assert.ok(paths.has(origin+path))
  const isbn=body.match(/ISBN\s+(97[89]\d{10})/)?.[1]
  assert.ok(isbn&&!seen.has(isbn))
  if(seen.size===0){
    assert.ok(news.includes(path))
    const html=await read(path)
    assert.ok(html.includes(isbn)&&html.includes("www.shonenjump.com"))
  }
  seen.add(isbn)
}
console.log("Public RSS and sitemap, unique upcoming edition notices",seen.size)
