import { auditSchema, contrasts, kind, items } from "./statistics";
import { z } from "zod";
import { zodTextFormat } from "openai/helpers/zod";
const str = z.string(),
  bool = z.boolean();
const article = z.object({
  title: str,
  category: str,
  blocks: z.array(
    z.object({ type: z.enum(["문단", "정의", "소제목"]), text: str }),
  ),
  refs: z.array(z.object({ id: str, location: str })),
});
export const protectedEdit = z.object({
  review: str,
  edits: z.array(z.object({ target: str, text: str })),
});
export const improvement = z.object({
  diagnosis: str,
  revision: z
    .object({
      question: str,
      knowledge: str,
      value: str,
      difference: str,
      search: str,
      opening: str,
      takeaway: str,
      limitation: str,
      evidence: z
        .array(z.object({ passage: str, supports: str }))
        .min(1)
        .max(6),
    })
    .nullable(),
});
export const visualPlan = z.object({
  reason: str,
  visual: z
    .union([
      z.object({
        type: z.enum(["비교", "과정도"]),
        after: z.number().int().min(1),
        rows: z
          .array(z.object({ label: str, detail: str }))
          .min(2)
          .max(4),
        sources: z.array(str).min(1),
      }),
      z.object({
        type: z.enum(["막대그래프", "선그래프"]),
        after: z.number().int().min(1),
        sources: z.array(str).min(1).max(1),
        unit: str,
        direction: str,
        rows: z
          .array(
            z.object({
              label: str,
              value: z.number(),
              low: z.number().nullable(),
              high: z.number().nullable(),
            }),
          )
          .min(2)
          .max(8),
      }),
    ])
    .nullable(),
});
const finding = z.object({
  observation: str,
  meaning: str,
  unknown: str,
  statistics: str,
});
export const researchPlan = z.object({
  finding: finding.optional(),
  analysis: str.trim().min(1),
  limitations: str.trim().min(1),
  sufficient: bool,
  selected: z.array(z.object({ id: str, contribution: str.trim().min(1) })),
});
export const comparison = z.object({
  closest: str,
  overlap: str,
  newFinding: str,
  repeatsCore: bool,
});
const forms: Record<number, z.ZodObject> = {
  13: z.object({
    choices: z
      .array(
        z.object({
          text: str,
          safe: bool,
          novel: bool,
          claim: bool,
          reason: str,
          link: z.enum(["none", "web", "naver"]),
          source: str,
        }),
      )
      .min(3)
      .max(3),
  }),
  15: improvement,
  2: z.object({
    category:z.enum(["뉴스","비평 이론","창작","산업","작품 발견"]),
    question: str,
    knowledge: str,
    value: str,
    difference: str,
    search: str,
    ids: z.array(str),
  }),
  3: z.object({
    comparison,
    ratings: z.array(z.number()),
    fatal: bool,
    duplicate: bool,
    reason: str,
  }),
  4: researchPlan,
  5: article.extend({ comparison }),
  6: z.object({ review: str, article }),
  7: visualPlan,
  8: z.object({
    focused: bool,
    answersTitle: bool,
    sensitive: bool,
    help: bool,
    readability: str,
    reason: str,
    claims: z.array(
      z.object({
        sentence: str,
        id: str,
        location: str,
        quote: str,
        supported: bool,
      }),
    ),
    issues: z.array(
      z.object({ sentence: str, reason: str, evidence: str, suggestion: str }),
    ),
    pass: bool,
  }),
};
export type Anchors = {
    categories?: string[];
    sentences: string[];
    passages: string[];
    sources?: string[];
    readerTerms?: boolean;
    compareInterests?: boolean;
};
export function outputFormat(
  stage: number,
  anchors?: Anchors,
) {
  if ((stage === 5 || stage === 6) && anchors?.categories?.length && anchors.sources?.length) {
    const scoped = article.extend({
      category: z.enum(anchors.categories),
      refs: z.array(article.shape.refs.element.extend({ id: z.enum(anchors.sources) }))
        .min(1).max(anchors.sources.length),
    });
    return stage === 5
      ? zodTextFormat(scoped.extend({ comparison }), "editorial_5")
      : zodTextFormat(forms[6].extend({ article: scoped }), "editorial_6");
  }
  if (stage === 6 && anchors)
    return zodTextFormat(protectedEdit, "protected_edit");
  // Discovery can decline when the available texts cannot support a good question.
  if (stage === 2 && anchors?.sources?.length) {
    return zodTextFormat(
      forms[2].extend({
        ...(anchors.categories?.length ? { category: z.enum(anchors.categories) } : {}),
        ...(anchors.compareInterests
          ? {
              interestPlans: z
                .array(
                  z.object({
                    days: z.number().int(),
                    analysis: str,
                    acquisition: str,
                    retention: str,
                  }),
                )
                .max(3),
            }
          : {}),
        ...(anchors.readerTerms
          ? { readerTerms: z.array(z.string()).max(5) }
          : {}),
        ids: z.array(z.enum(anchors.sources)).min(1).max(3).nullable(),
      }),
      "library_question",
    );
  }
  if (stage === 4 && anchors?.sources?.length) {
    const selected = z.array(
      z.object({
        id: z.enum(anchors.sources),
        contribution: str,
      }),
    );
    return zodTextFormat(
      researchPlan.extend({ selected, finding }),
      "article_research",
    );
  }
  if ((stage === 8 || stage === 14) && anchors) {
    const schema = forms[8].extend({
      claims: z.array(
        z.object({
          sentence: z.enum(anchors.sentences),
          quote: z.enum([...anchors.passages, "NONE"]),
          supported: bool,
        }),
      ),
    });
    if (stage === 14)
      return zodTextFormat(
        schema.omit({ focused: true, answersTitle: true }),
        "post_evidence",
      );
    return zodTextFormat(
      schema.extend({
        checks: z.object(Object.fromEntries(items.map(item => [
          item, auditSchema.element.omit({ item: true }),
        ]))),
        contrasts,
        comparison,
        titleClaim: schema.shape.claims.element.extend({ sentence: z.literal("T"), kind }),
        claims: z.array(schema.shape.claims.element.extend({ kind })),
      }),
      "article_evidence",
    );
  }
  return forms[stage]
    ? zodTextFormat(forms[stage], "editorial_" + stage)
    : { type: "json_object" as const };
}
