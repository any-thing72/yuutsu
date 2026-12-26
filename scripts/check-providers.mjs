// Public, open-access sample. Log only status and XML metadata, never response text.
import * as cheerio from "cheerio";
const id = "PMC9691107",
  n = id.slice(3);
const urls = [
  "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/efetch.fcgi?db=pmc&retmode=xml&id=" +
    n,
  "https://www.ebi.ac.uk/europepmc/webservices/rest/" + id + "/fullTextXML",
  "https://pmc.ncbi.nlm.nih.gov/api/oai/v1/mh/?verb=GetRecord&identifier=oai:pubmedcentral.nih.gov:" +
    n +
    "&metadataPrefix=pmc",
  "https://pmc-oa-opendata.s3.amazonaws.com/" + id + ".1/" + id + ".1.xml",
  "https://pmc.ncbi.nlm.nih.gov/tools/cloud/",
  "https://pmc.ncbi.nlm.nih.gov/tools/oai/",
  "https://www.ncbi.nlm.nih.gov/books/NBK25499/",
];
for (const url of urls) {
  const host = new URL(url).hostname;
  try {
    const response = await fetch(url, { signal: AbortSignal.timeout(12500) });
    const raw = await response.text();
    const $ = cheerio.load(raw, { xml: !url.endsWith("/") });
    const data = url.endsWith("/")
      ? $("code,pre")
          .toArray()
          .map((el) => $(el).text())
          .filter((t) =>
            /pmc-oa-opendata|metadataPrefix=pmc|efetch.fcgi/.test(t),
          )
          .slice(0, 5)
          .map((t) => t.slice(0, 200))
      : {
          ids: $("article-meta article-id")
            .slice(0, 6)
            .toArray()
            .map((el) => [
              $(el).attr("pub-id-type"),
              $(el).text().slice(0, 40),
            ]),
          license: $("permissions license").first().attr("xlink:href"),
          body: $("body p").length,
          err: $("error,ERROR").first().text().slice(0, 80),
        };
    console.log(host, response.status, raw.length, JSON.stringify(data));
  } catch (e) {
    console.log(host, e.name, e.cause?.code);
  }
}
