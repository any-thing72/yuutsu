import {adapters} from "../lib/sources.ts"
const results=await adapters.Crossref("Japanese manga",3)
if(!results.length)throw Error("Crossref 응답 확인 필요")
console.log("Crossref metadata",results.length)
import {feeds,readFeed,jump} from "../lib/manga-feeds.ts"
for(const provider of Object.keys(feeds)){
 try{
 const items=await readFeed(provider)
 console.log(provider,items.length,provider===jump?items.map(x=>[x.date,x.title,x.authors,x.release.seriesUrl]):items.slice(0,2).map(x=>x.title))
 }catch(e){console.warn("::warning::",provider,e.message)}
}
