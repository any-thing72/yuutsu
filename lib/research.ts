import * as cheerio from "cheerio";
import { unzipSync } from "fflate";
import { extractText } from "unpdf";
import { createHash } from "node:crypto";
import { sql, json } from "./db";
import { storage } from "./auth";
import { check, invalidateReferences } from "./editor";
const europe = "https://www.ebi.ac.uk/europepmc/webservices/rest/";
const ncbi = "https://eutils.ncbi.nlm.nih.gov/entrez/eutils/";
async function get(url: string, xml = false, timeout = 25000) {
  const host = new URL(url).hostname;
  let r: Response;
  try {
    r = await fetch(url, { signal: AbortSignal.timeout(timeout) });
  } catch (e) {
    throw Error(
      host +
        (e instanceof Error && e.name === "TimeoutError"
          ? " 응답 시간 초과"
          : " 연결 실패"),
    );
  }
  if (!r.ok) throw Error(host + " HTTP " + r.status);
  return xml ? r.text() : r.json();
}
// A missing optional record does not imply permission to reuse the article.
async function optionalRecord(url: string, warnings: string[], xml = false) {
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      return await get(url, xml, url.endsWith("/fullTextXML") ? 60000 : 25000);
    } catch (error) {
      const message =
        error instanceof Error &&
        error.message.startsWith(new URL(url).hostname + " ")
          ? error.message
          : new URL(url).hostname + " 응답 읽기 실패";
      warnings.push(message);
      if (attempt || / HTTP (?!408|5[0-9]{2})/.test(message)) break;
      await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  return null;
}
export async function collect(query: string, limit: number) {
  const term = encodeURIComponent(query);
  const pm = await get(
    ncbi +
      "esearch.fcgi?db=pubmed&retmode=json&retmax=" +
      limit +
      "&term=" +
      term +
      "&sort=relevance",
  );
  const ids: string[] = pm.esearchresult.idlist;
  const search = async (q: string) => {
    const r = await get(
      europe +
        "search?format=json&resultType=core&pageSize=" +
        limit +
        "&query=" +
        encodeURIComponent(q),
    );
    return r.resultList.result as Record<string, any>[];
  };
  const open = "(" + query + ") AND OPEN_ACCESS:Y AND IN_PMC:Y";
  const [recent, relevant, ranked] = await Promise.allSettled([
    search(open + " sort_date:y"),
    search(open),
    ids.length
      ? search(
          "SRC:MED AND (" + ids.map((i) => "EXT_ID:" + i).join(" OR ") + ")",
        )
      : Promise.resolve([]),
  ]);
  const lists = [relevant, recent, ranked].flatMap((r) =>
    r.status === "fulfilled" ? [r.value] : [],
  );
  if (!lists.some((l) => l.length) && relevant.status === "rejected")
    throw relevant.reason;
  const priority = (p: Record<string, any>) =>
    Number(
      Boolean(
        p.pmcid &&
        p.isOpenAccess === "Y" &&
        /^cc[- ]?(by|0)$/i.test(p.license) &&
        !/retract|erratum|correction|concern/i.test(
          JSON.stringify([p.pubTypeList, p.commentCorrectionList, p.title]),
        ),
      ),
    );
  const records = [
    ...new Map(
      Array.from({ length: limit }, (_, i) => lists.map((l) => l[i]))
        .flat()
        .filter((p) => p?.title && (p.pmid || p.pmcid || p.doi))
        .map((p) => [p.pmid || p.pmcid || p.doi, p]),
    ).values(),
  ]
    .sort((a, b) => priority(b) - priority(a))
    .slice(0, limit);
  check(records.length, "검색 결과가 없습니다. 영문 검색식을 확인하세요.");
  const saved = [];
  for (const p of records) saved.push(await remember(p));
  return [...new Set(saved)];
}
export async function remember(p: Record<string, any>) {
  const doi = p.doi?.toLowerCase().trim() || null,
    pmid = p.pmid || null,
    pmcid = p.pmcid || null;
  check(doi || pmid || pmcid, "식별자가 없습니다.");
  const flags = JSON.stringify([
    p.pubTypeList,
    p.commentCorrectionList,
    p.title,
  ]);
  const meta = {
    authors: p.authorString,
    journal: p.journalInfo?.journal?.title,
    date: p.firstPublicationDate,
    abstract: cheerio.load(p.abstractText || "").text(),
    type: p.pubTypeList,
    license: p.license,
    open: p.isOpenAccess === "Y",
    url: p.fullTextUrlList,
    flagged: /retract|erratum|correction|concern/i.test(flags),
    notices: p.commentCorrectionList,
  };
  return sql.begin(async (t) => {
    await t`select pg_advisory_xact_lock(2034)`;
    const [old] =
      await t`select *,metadata->>'authors' authors from sources where doi=${doi} or pmid=${pmid} or pmcid=${pmcid}`;
    if (old) {
      if (
        old.title !== p.title ||
        old.authors !== (meta.authors ?? null) ||
        old.metadata.flagged !== meta.flagged ||
        old.metadata.license !== meta.license ||
        (!old.doi && doi) ||
        (!old.pmid && pmid)
      )
        await invalidateReferences(t, old.id);
      if (old.metadata.flagged) meta.flagged = true;
      await t`update sources set title=${p.title},metadata=${json(meta)}::text::jsonb,doi=coalesce(doi,${doi}),pmid=coalesce(pmid,${pmid}),pmcid=coalesce(pmcid,${pmcid}),acquired=now() where id=${old.id}`;
      return String(old.id);
    }
    const [s] =
      await t`insert into sources(doi,pmid,pmcid,title,metadata) values(${doi},${pmid},${pmcid},${p.title},${json(meta)}::text::jsonb) returning id`;
    return String(s.id);
  });
}
export function sections(text: string) {
  return text
    .replace(/\r/g, "")
    .split(
      /\n(?=(?:methods?|materials and methods|results?|discussion|limitations?|conclusions?|방법|결과|논의|한계)\b)/i,
    )
    .map((s) => s.trim())
    .filter(Boolean)
    .map((s) => ({ heading: s.split("\n")[0].slice(0, 70), text: s }));
}
export function markup(raw: string, xml: boolean) {
  const $ = cheerio.load(raw, { xml });
  $("script,style,nav,footer,ref-list,back").remove();
  const body = $("body").first();
  const parts = body
    .find("sec")
    .toArray()
    .map((el) => ({
      heading: $(el).children("title").text(),
      text: $(el)
        .children("p")
        .toArray()
        .map((p) => $(p).text())
        .join("\n"),
    }))
    .filter((p) => p.text);
  if (xml && body.length) {
    // Capture captions, list items, footnotes and unsectioned paragraphs as well.
    for (const el of body.find("p").toArray()) {
      const node = $(el);
      const value = node.text();
      if (!value.trim() || parts.some((p) => p.text.includes(value))) continue;
      parts.push({
        heading: node.closest("fig,table-wrap").children("label").first().text() || node.closest("sec").children("title").first().text() || "본문",
        text: value,
      });
    }
    for(const caption of body.find("fig > caption,table-wrap > caption,table-wrap-foot").toArray()){
      const text=$(caption).text().trim();
      if(text&&!parts.some(p=>p.text===text))parts.push({heading:$(caption).parent().children("label").text()||"표·그림 설명",text});
    }
    for (const table of body.find("table").toArray()) {
      const text = $(table)
        .find("tr")
        .toArray()
        .map((row) =>
          $(row)
            .children("td,th")
            .toArray()
            .map((cell) => $(cell).text())
            .join(" | "),
        )
        .join("\n");
      if (text.trim())
        parts.push({
          heading:
            $(table).closest("table-wrap").children("label").text() || "표",
          text,
        });
    }
  }
  if (parts.length) return parts;
  $("p,h1,h2,h3,title").each((_, el) => {
    $(el).before("\n");
  });
  return sections(body.length ? body.text() : $.root().text());
}
export async function acquire(id: string) {
  const [s] = await sql`select * from sources where id=${id}`;
  if (s.metadata.upload) return;
  let rights = String(s.metadata.license || "미확인").toLowerCase(),
    url = null;
  const warnings: string[] = [];
  const [cached] =
    await sql`select access,rights from source_documents where source_id=${id} and access='전문 확보' and acquired>now()-interval '7 days' and jsonb_array_length(sections)>0 and rights like 'https%creativecommons.org/%'`;
  if (
    cached &&
    s.metadata.open &&
    !s.metadata.flagged &&
    /^cc[- ]?(by|0)$/.test(rights)
  )
    return {
      id,
      access: cached.access,
      rights: cached.rights,
      url,
      warnings,
      cached: true,
    };
  const email = process.env.UNPAYWALL_EMAIL;
  if (email && s.doi) {
    const u = await optionalRecord(
      "https://api.unpaywall.org/v2/" +
        encodeURI(s.doi) +
        "?email=" +
        encodeURIComponent(email),
      warnings,
    );
    url = u?.best_oa_location?.url || null;
    if (u)
      await sql`update sources set metadata=metadata||${json({ oaUrl: url, oaLicense: u?.best_oa_location?.license })}::text::jsonb where id=${id}`;
  }
  let parts: ReturnType<typeof sections> = [],
    access = s.metadata.abstract ? "초록만 확보" : "원문 접근 불가";
  if (
    s.pmcid &&
    s.metadata.open &&
    /^cc[- ]?(by|0)$/.test(rights) &&
    !s.metadata.flagged
  ) {
    const number = String(s.pmcid).replace(/^PMC/i, "");
    check(/^\d+$/.test(number), "PMC 식별자 확인 필요");
    const flagSource = async () => {
      await sql.begin(async (t) => {
        await invalidateReferences(t, id);
        await t`update sources set metadata=metadata||'{"flagged":true}'::jsonb where id=${id}`;
      });
    };
    const providers = [
      ncbi + "efetch.fcgi?db=pmc&retmode=xml&id=" + number,
      "https://pmc-oa-opendata.s3.amazonaws.com/" +
        s.pmcid +
        ".1/" +
        s.pmcid +
        ".1.xml",
      europe + encodeURIComponent(s.pmcid) + "/fullTextXML",
      "https://pmc.ncbi.nlm.nih.gov/api/oai/v1/mh/?verb=GetRecord&identifier=oai:pubmedcentral.nih.gov:" +
        number +
        "&metadataPrefix=pmc",
    ];
    for (const provider of providers) {
      const xml = await optionalRecord(provider, warnings, true);
      if (!xml) continue;
      const $ = cheerio.load(xml, { xml: true });
      const article = $("article").first();
      const meta = article.children("front").children("article-meta");
      const pmc = meta
        .find(
          'article-id[pub-id-type="pmc"],article-id[pub-id-type="pmcid"],article-id[pub-id-type="pmcaid"]',
        )
        .first()
        .text()
        .trim();
      const matches =
        pmc && pmc.replace(/^PMC/i, "") === s.pmcid.replace(/^PMC/i, "");
      const flagged =
        /retract|correction|concern/i.test(
          article.attr("article-type") || "",
        ) ||
        meta
          .find("related-article")
          .toArray()
          .some((el) =>
            /retract|correction|concern/i.test(
              $(el).attr("related-article-type") || "",
            ),
          );
      if (!matches) {
        warnings.push(new URL(provider).hostname + " 원문 식별자 미확인");
        continue;
      }
      if (flagged) {
        await flagSource();
        break;
      }
      const permissions = meta.children("permissions");
      const licenseUrls = [
        ...new Set(
          ($.xml(permissions) + " " + permissions.text()).match(
            /https?:\/\/creativecommons\.org\/(?:licenses|publicdomain)\/[a-z-]+\/[0-9.]+\/?/gi,
          ) ?? [],
        ),
      ];
      const allowed =
        /^https?:\/\/creativecommons\.org\/(licenses\/by|publicdomain\/zero)\//i;
      if (licenseUrls.some((link) => !allowed.test(link))) {
        warnings.push("재사용 제한");
        break;
      }
      const license = licenseUrls.find((link) => allowed.test(link));
      if (!license) {
        warnings.push(new URL(provider).hostname + " 이용허락 미확인");
        if (permissions.length) break;
        continue;
      }
      if (article.children("body").length) {
        rights = license;
        url = provider;
        parts = markup($.xml(article), true);
        if (parts.length && article.find("body p").length)
          access = article
            .find("body p")
            .toArray()
            .every((el) => parts.some((p) => p.text.includes($(el).text())))
            ? "전문 확보"
            : "일부 본문 확보";
        if (parts.length) break;
      }
    }
  }
  // Keep prior evidence intact if the service is temporarily unavailable.
  if (
    !parts.length &&
    s.metadata.open &&
    !s.metadata.flagged &&
    /^cc[- ]?(by|0)$/.test(rights) &&
    warnings.some((w) => !/ HTTP (404|410)$/.test(w))
  ) {
    const [prior] =
      await sql`select access, rights from source_documents where source_id=${id} and jsonb_array_length(sections)>0`;
    if (prior)
      return { id, access: prior.access, rights: prior.rights, url, warnings };
  }
  await sql.begin(async (t) => {
    const [prior] =
      await t`select 1 from source_documents where source_id=${id} and (sections<>${json(parts)}::text::jsonb or rights<>${rights}) for update`;
    if (prior) await invalidateReferences(t, id);
    await t`insert into source_documents(source_id,access,sections,rights) values(${id},${access},${json(parts)}::text::jsonb,${rights}) on conflict(source_id) do update set access=excluded.access,sections=excluded.sections,rights=excluded.rights,acquired=now()`;
  });
  return { id, access, rights, url, warnings };
}
export async function extract(bytes: Uint8Array, ext: string) {
  const decode = (b: Uint8Array) => new TextDecoder().decode(b);
  if (ext === "pdf")
    return sections((await extractText(bytes, { mergePages: true })).text);
  if (ext === "epub") {
    let size = 0;
    const files = unzipSync(bytes, {
      filter: (f) => {
        size += f.originalSize;
        check(size <= 20000000, "압축 해제 용량이 너무 큽니다.");
        check(
          !/META-INF\/encryption.xml/i.test(f.name),
          "암호화된 EPUB은 처리하지 않습니다.",
        );
        return /\.x?html?$/i.test(f.name);
      },
    });
    return Object.values(files).flatMap((f) => markup(decode(f), false));
  }
  return ext === "txt"
    ? sections(decode(bytes))
    : markup(decode(bytes), ext === "xml");
}
export async function upload(
  file: File,
  title: string,
  rights: string,
  complete: boolean,
) {
  const ext = file.name.split(".").pop()!.toLowerCase();
  check(
    title &&
      rights &&
      file.size <= 3500000 &&
      ["html", "xml", "epub", "pdf", "txt"].includes(ext),
    "자료명과 형식, 용량(3.5MB)을 확인하세요.",
  );
  const b = new Uint8Array(await file.arrayBuffer()),
    parts = await extract(b, ext);
  check(parts.length, "텍스트 추출 실패");
  const path = createHash("sha256").update(b).digest("hex") + "." + ext;
  const bucket = storage();
  const { error } = await bucket.upload(path, b, {
    contentType: "application/octet-stream",
  });
  if (error) throw Error("Storage 저장 실패 또는 중복 파일 · " + error.message);
  try {
    await sql.begin(async (t) => {
      const [s] =
        await t`insert into sources(title,metadata) values(${title},'{"upload":true}') returning id`;
      await t`insert into source_documents(source_id,access,path,sections,rights) values(${s.id},${complete ? "전문 확보" : "일부 본문 확보"},${path},${json(parts)}::text::jsonb,${rights})`;
    });
  } catch (e) {
    await bucket.remove([path]);
    throw e;
  }
}
