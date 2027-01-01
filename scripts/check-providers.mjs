import {load} from 'cheerio'
async function get(url){
const r=await fetch(url,{signal:AbortSignal.timeout(12000),redirect:"error"})
if(!r.ok)throw Error(String(r.status))
return load(await r.text())
}
const mag=await get("https://shonenmagazine.com/smaga/")
for(const title of ["彼女、お借","メダカ","シャングリラ","ズレた解釈","ジャンボ","ブルーロック","ゆめねこ"]){
const element=mag("main *").filter((_,e)=>mag(e).children().length===0&&mag(e).text().includes(title)).first()
console.log(title,element.parent().parent().text().trim().replace(/\s+/g," ").slice(0,115),element.parents().filter((_,e)=>mag(e).find("a").length>0).first().find("a").map((_,e)=>mag(e).attr("href")).get().slice(0,2))
}
const post=await get("https://shonenmagazine.com/info/entry/202610_zureboku_cp")
console.log("zure",post("p").filter((_,e)=>/高校生|恋愛|ラブコメ|同級生|あらすじ/.test(post(e).text())).slice(0,3).map((_,e)=>post(e).text().trim().slice(0,100)).get())
