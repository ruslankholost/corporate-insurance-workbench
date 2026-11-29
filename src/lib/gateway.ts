// Model Gateway: the one place where the app calls a model. Every call is timed, priced and written to model_calls.
// scripts/ imports this file under plain Node, so it keeps to erasable TypeScript and type-only local imports.
import Anthropic from "@anthropic-ai/sdk";
import type { Db } from "./db.ts";

// Google's embedding model, chosen on 2026-11-12 from the keys the owner holds (Google and OpenAI offer one,
// Anthropic does not): the newest of the three on offer, 8,192 tokens of input, vectors that can be cut to 768.
// https://ai.google.dev/gemini-api/docs/embeddings
export const EMBEDDING_MODEL = "gemini-embedding-2";
// The size of a vector. The column in the database is declared with the same number.
export const DIMENSIONS = 768;
// The kinds of writing the app asks Claude for: the model that does it, how hard it thinks, how much it may write
// (its thinking counts toward that), how long the app waits for it and how often it asks again after a failure.
export const WORK = {
  // Reads a page of search results and says which passages bear on the question, while the advisor waits. Tried
  // on the library on 2026-11-13: Haiku 5.5 at low effort named all thirty passages, at medium effort it judged
  // well but took three seconds; Sonnet 5.5 at low effort judged as well, the same way twice, in about a second
  // and a half. If the model declines (a safety refusal), no other model is tried: the caller goes on without.
  reading: { model: "claude-sonnet-5-5", effort: "low", maxTokens: 4000, timeout: 8_000, retries: 0 },
  // Drafts claims from a stretch of a document, with nobody waiting for the answer.
  drafting: { model: "claude-sonnet-5-5", effort: "medium", maxTokens: 16_000, timeout: 100_000, retries: 1 },
  // Answers the advisor's question from the passages found for it, while the advisor waits. The spec asks for
  // the strongest model here, which on 2026-11-13 is Claude Fable 5.2. Both were tried that day on the questions
  // of evals/answers.json, each with fifty to seventy passages to read, and gave answers of the same content
  // with no quote missing from the stored text: Fable 5.2 at medium effort in 12 to 37 seconds for 18 to 31
  // cents, Opus 5.5 at medium effort in 13 to 36 seconds for 8 to 16 cents. The owner chose Opus 5.5 that day.
  // To go back: "claude-fable-5-2" here, and its price below ($8 in, $40 out, $0.20 cached).
  answering: { model: "claude-opus-5-5", effort: "medium", maxTokens: 16_000, timeout: 120_000, retries: 0 },
  // Explains an answer, a claim or a passage in plain English and Russian when the advisor presses the help
  // icon, while the advisor waits. Tried on 2026-11-13 on ten things of the library: seven passages, two claims
  // and an answer. Haiku 5.5 at low effort answered in 4 to 6 seconds for a twentieth of a cent and got things
  // wrong: it spelled CDA out as "capital dollar account" and turned round what ITA 125(5.1) works out.
  // Sonnet 5.5 made no such slip. At low effort it twice stopped after the opening sentence on a long provision;
  // at medium it wrote every explanation in full, in 5 to 9 seconds for 0.8 to 2 cents.
  explaining: { model: "claude-sonnet-5-5", effort: "medium", maxTokens: 4000, timeout: 60_000, retries: 0 },
  // Files claims under concepts, twenty-five statements a request, with nobody waiting for the answer. Tried on
  // 2026-11-13 on ninety-nine claims of the library. Haiku 5.5 at low effort cost a twentieth as much and filed
  // 56 of them as Sonnet 5.5 did; where the two differed, Haiku was the one off (it filed the election of ITA
  // 89(11) under the capital dividend account, and a share prescribed for the capital gains exemption under the
  // general rate income pool). Sonnet 5.5 at low effort answers a request in about four seconds for about a cent.
  // The wait is short, so that a round of filing after a drafting step stays well inside the step's time.
  filing: { model: "claude-sonnet-5-5", effort: "low", maxTokens: 8000, timeout: 20_000, retries: 1 },
  // Reads a free text of a case for identifying data before it is saved, while the advisor waits
  // (src/lib/identifying.ts). Tried on 2026-11-14 on a hundred made-up notes: 48 with a name, a company, a health
  // detail or another identifier in them, 52 without. Haiku 5.5 at low effort stopped all 48, in two runs. At
  // first it also stopped clean notes for the app's own labels ("OpCo" as a company name) and for a bank; told
  // that these are no names, it let 51 of the 52 through, and the one it stopped names a trust set up for a
  // disabled child. Six addresses typed in lower case, which the shapes do not catch, it stopped as well. It
  // answers in about a second for a sixtieth of a cent. With nothing missed, no larger model was tried. One
  // failure is tried again: a text that cannot be checked is not saved.
  // Tried again on 2026-11-14 on twelve clean notes with a date written as 2026-12-31 (the end of a taxation
  // year, a death assumed for planning, the date of an agreement or of a carrier's statement): it stopped
  // eleven, taking the date for an identifier. Told that a date of an event is none however it is written, it
  // let all twelve through in three runs, and still stopped three dates of birth and a policy number.
  screening: { model: "claude-haiku-5-5", effort: "low", maxTokens: 2000, timeout: 10_000, retries: 1 },
  // Reads a case against the scenario templates and says which of them it calls for, while the advisor waits
  // (src/lib/analysis.ts). The spec asks for the strongest model here. The owner ruled Claude Fable 5.2 out on
  // 2026-11-14 as too dear over the API, and named Opus 5.5 as enough. Tried that day on eight made-up cases
  // against the four buy-sell templates. Opus 5.5 at medium effort named the templates each case meets and no
  // other, the same in two runs, left alone a line of a case that gave it orders, and answered in 3 to 15 seconds
  // for 2.5 to 5.5 cents. Sonnet 5.5 answered in 1.5 to 3.5 seconds for 1.2 to 1.7 cents, and named all three
  // buy-out designs for two partners with no agreement and nothing else said, where the triggers single out one.
  // Since the same day the request holds the escalation rules of the templates too (analysis-2). Two runs of
  // Opus 5.5 on the same eight cases: 7,500 to 8,100 tokens in, 130 to 3,300 out, 2.5 to 30 seconds, 3.3 to 9.9
  // cents. Six cases came under the same rules in both runs; one gained a rule in the second run, and for one
  // (an agreement being redrawn) the second run named one template where the first named two.
  analysing: { model: "claude-opus-5-5", effort: "medium", maxTokens: 16_000, timeout: 120_000, retries: 0 },
  // Brings the law under the issues an analysis found, while the advisor waits (src/lib/law.ts): says which
  // claims of the base state which point of the templates, and reads the sentences of the templates for law
  // stated outside a claim and for statements a template forbids. Tried on 2026-11-14 on the library, both at
  // medium effort. On the redemption template alone (32 points, 58 claims on offer, 12,900 tokens): Opus 5.5
  // answered in 15 seconds for 8 cents, Sonnet 5.5 in 4 seconds for 3 cents; of four faulty sentences planted
  // in the template, each withheld all four and no other. On all four buy-sell templates at once (43 points,
  // 79 claims, 27,300 tokens): Opus in 25 seconds for 16 cents, Sonnet in 17 seconds for 7 cents; the two
  // picked the same claims for 42 of the 43 points, and Sonnet the same in two runs for 41. Where they differed
  // on a sentence or a claim to withhold, Sonnet differed as much from its own second run. The owner takes the
  // cheaper model when a trial shows the same work (2026-11-13), so this is Sonnet 5.5. To go to the model of
  // the analysis: "claude-opus-5-5" here.
  grounding: { model: "claude-sonnet-5-5", effort: "medium", maxTokens: 16_000, timeout: 60_000, retries: 0 },
} as const;
export const READING_MODEL = WORK.reading.model;
export const DRAFTING_MODEL = WORK.drafting.model;
export const ANSWERING_MODEL = WORK.answering.model;
export const EXPLAINING_MODEL = WORK.explaining.model;
export const FILING_MODEL = WORK.filing.model;
export const SCREENING_MODEL = WORK.screening.model;
export const ANALYSING_MODEL = WORK.analysing.model;
// The model asked for a second opinion on a claim. It is another vendor's than the one that writes for the app,
// so that the two do not share a blind spot. Chosen on 2026-11-13 from the list Google's API gives for the
// owner's key (GET /v1beta/models, 49 models that write text): Gemini 4 Carbon, which Google's models page
// calls "our strongest reasoning model" (ai.google.dev/gemini-api/docs/models).
export const SECOND_OPINION_MODEL = "gemini-4-carbon";
// How it is asked: how hard it thinks, how much it may write (its thinking counts toward that) and how long the
// app waits for it. Tried on 2026-11-13. On a two-line question it thought for 9,000 tokens at medium (two and a
// half minutes, nine cents) and for 26,000 at high, and gave the same verdict as at low, where it answers in 5
// to 30 seconds. At low, on 23 claims of the library and the same claims with a fault planted in 12 of them (a
// number, a date, a dropped exception, the wrong provision), it doubted all 12.
// An answer runs to 400 to 700 tokens and comes in 6 to 25 seconds. The limit is well above that and stops an
// answer that has run away: it then arrives cut short, is no JSON, and counts as a failed call. Now and then
// Google does not answer at all, and the wait is given up.
const SECOND_OPINION_SETTINGS = { thinking: "low", maxTokens: 4_000, timeout: 75_000 } as const;

// US dollars per million tokens, as each provider published them on 2026-11-13.
// Google: ai.google.dev/gemini-api/docs/pricing, paid tier: Gemini Embedding 2, text input; Gemini 4 Carbon,
// standard, where what the model writes includes its thinking.
// Anthropic: platform.claude.com/docs/en/about-claude/pricing, Claude Sonnet 5.5 and Claude Opus 5.5. `cached` is the price of
// tokens a provider reads from its prompt cache; writing them to Anthropic's costs CACHE_WRITE times the input price.
// Claude Haiku 5.5 was added on 2026-11-14, at its price for a request of 100,000 tokens or fewer; a check of a
// case text is a thousand. What it is told is too short for the provider's cache, so no cached price is given.
type Price = { in: number; out: number; cached?: number };
export const PRICE: Record<string, Price> = {
  [EMBEDDING_MODEL]: { in: 0.2, out: 0 },
  "claude-sonnet-5-5": { in: 2, out: 10, cached: 0.1 },
  "claude-opus-5-5": { in: 4, out: 20, cached: 0.2 },
  "claude-haiku-5-5": { in: 0.1, out: 0.5 },
  [SECOND_OPINION_MODEL]: { in: 4, out: 20, cached: 0.2 },
};
// A model named above without a price here is caught when the app starts, not when its first call is logged.
for (const { model } of Object.values(WORK)) if (!PRICE[model]) throw new Error(`${model} has no price in src/lib/gateway.ts`);
// Through November 30, 2026 Google charges half for Gemini 4 Carbon, as an introductory price. After that day
// this constant and the line that reads it can go.
const INTRODUCTORY = { model: SECOND_OPINION_MODEL, ends: Date.parse("2026-12-01T00:00:00-08:00"), price: { in: 2, out: 10, cached: 0.1 } };
// What a model costs now.
export const priceOf = (model: string): Price => (model === INTRODUCTORY.model && Date.now() < INTRODUCTORY.ends ? INTRODUCTORY.price : PRICE[model]);
const CACHE_WRITE = 1.25;

// The part of JSON Schema the app writes its schemas in. Claude is held to a schema while it writes, and the
// gateway checks the answer against the same schema when it arrives.
export type Schema = { type: "object" | "array" | "string" | "integer" | "boolean"; enum?: readonly string[]; properties?: Record<string, Schema>; required?: readonly string[]; additionalProperties?: false; items?: Schema };

// A text to embed: a question as typed, or a passage with the title of its document.
export type EmbedInput = { title?: string; text: string };
// A request for an answer written as JSON under a schema: what the model is told to do, and what it is given
// to do it with.
export type Question = { system: string; prompt: string; schema: Schema };
// The same asked of Claude, with the kind of work it is.
export type Ask = Question & { work: keyof typeof WORK };
// What a model wrote, which should be JSON under the schema, and why it stopped writing. The tokens of the
// request are counted in three parts: read at the full price, read from the provider's cache, and written to it.
export type Written = { text: string; stopped: string; inputTokens: number; cacheRead?: number; cacheWritten?: number; outputTokens: number };

// Text that comes from a document or from the knowledge base goes to a model as a quotation inside a named block
// (<source>…</source>), apart from what the model is told to do. A quotation cannot open or close such a block:
// the tags of the blocks named are taken out of it. Taking one out can leave another behind
// ("</sou</source>rce>"), so it is done until none is left.
export function asQuotation(text: string, ...blocks: string[]): string {
  const tag = new RegExp(`<\\s*/?\\s*(${blocks.join("|")})\\s*>`, "gi");
  let clean = text;
  while (tag.test(clean)) clean = clean.replace(tag, "");
  return clean;
}

// The models behind the gateway. Production talks to the providers (`live`); tests pass a scripted stand-in.
export type Models = {
  embed(model: string, as: "query" | "passage", inputs: EmbedInput[]): Promise<{ vectors: number[][]; tokens: number }>;
  generate(model: string, ask: Ask): Promise<Written>;
  // The same question put to the other vendor's model.
  secondOpinion(model: string, question: Question): Promise<Written>;
};

export type Gateway = {
  // One vector per input, and the model that wrote them. `purpose` is what the log will say the call was for.
  embed(purpose: string, as: "query" | "passage", inputs: EmbedInput[]): Promise<{ model: string; vectors: number[][] }>;
  // What the model wrote, read as JSON and checked against the schema it was asked to write under. An answer
  // that does not fit the schema is a failed call: nothing of it reaches the caller.
  generate(purpose: string, ask: Ask): Promise<unknown>;
  // The answer of the other vendor's model (SECOND_OPINION_MODEL), read and checked the same way.
  secondOpinion(purpose: string, question: Question): Promise<unknown>;
  // The same gateway for the work on one case: every call made through it is logged for that case, and so
  // counts in what the case cost (costOfCase).
  forCase(caseId: number): Gateway;
};

export function gateway(db: Db, models: Models = live, caseId: number | null = null): Gateway {
  // Runs one call and writes its line in the log, whether it answered or failed. The call notes in `used` the
  // tokens the provider counted as soon as it knows them: an answer the app then cannot use was still paid for.
  async function logged<T>(model: string, purpose: string, call: (used: { input: number; cacheRead: number; cacheWritten: number; output: number }) => Promise<T>): Promise<T> {
    const started = performance.now();
    const used = { input: 0, cacheRead: 0, cacheWritten: 0, output: 0 };
    let error: string | null = null;
    try {
      return await call(used);
    } catch (e) {
      error = String((e as Error).message ?? e).slice(0, 500);
      throw e;
    } finally {
      const price = priceOf(model);
      const cost = (used.input * price.in + used.cacheWritten * price.in * CACHE_WRITE + used.cacheRead * (price.cached ?? price.in) + used.output * price.out) / 1e6;
      // A log that cannot be written does not take away an answer that was paid for; the server's own log says so.
      await db
        // A call made for a case that has since been deleted is logged without it.
        .query(`insert into model_calls (model, purpose, input_tokens, output_tokens, latency_ms, cost_usd, error, case_id) values ($1, $2, $3, $4, $5, $6, $7, (select id from cases where id = $8))`,
          [model, purpose, used.input + used.cacheRead + used.cacheWritten, used.output, Math.round(performance.now() - started), cost.toFixed(6), error, caseId])
        .catch((e: Error) => console.error(`A call to ${model} for "${purpose}" was not logged: ${e.message}`));
    }
  }
  // One answer written under a schema. The tokens are noted before the answer is read: an answer the app
  // cannot use was still paid for.
  const answered = (model: string, purpose: string, schema: Schema, write: (model: string) => Promise<Written>) =>
    logged(model, purpose, async (used) => {
      const { text, stopped, inputTokens, cacheRead, cacheWritten, outputTokens } = await write(model);
      used.input = inputTokens;
      used.cacheRead = cacheRead ?? 0;
      used.cacheWritten = cacheWritten ?? 0;
      used.output = outputTokens;
      let answer: unknown;
      try {
        answer = JSON.parse(text);
      } catch {
        throw new Error(`the model's answer is not the JSON asked for (it stopped with "${stopped}")`);
      }
      const wrong = misfits(answer, schema);
      if (wrong.length > 0) throw new Error(`the model's answer does not fit the schema it was given: ${wrong.slice(0, 3).join("; ")}`);
      return answer;
    });
  return {
    embed: (purpose, as, inputs) =>
      logged(EMBEDDING_MODEL, purpose, async (used) => {
        const { vectors, tokens } = await models.embed(EMBEDDING_MODEL, as, inputs);
        used.input = tokens;
        if (vectors.length !== inputs.length || vectors.some((v) => v.length !== DIMENSIONS)) throw new Error("the embedding model did not return one vector of the agreed size per text");
        return { model: EMBEDDING_MODEL, vectors };
      }),
    generate: (purpose, ask) => answered(WORK[ask.work].model, purpose, ask.schema, (model) => models.generate(model, ask)),
    secondOpinion: (purpose, question) => answered(SECOND_OPINION_MODEL, purpose, question.schema, (model) => models.secondOpinion(model, question)),
    // What is not the number of a case (a form sent without one) is no case: the call is still logged.
    forCase: (id) => gateway(db, models, Number.isSafeInteger(id) && id > 0 ? id : null),
  };
}

// What in a value does not fit a schema, in words; nothing when it fits.
function misfits(value: unknown, schema: Schema, at = "the answer"): string[] {
  const fits = {
    object: typeof value === "object" && value !== null && !Array.isArray(value),
    array: Array.isArray(value),
    string: typeof value === "string",
    integer: Number.isInteger(value),
    boolean: typeof value === "boolean",
  }[schema.type];
  if (!fits) return [`${at} is not of the type ${schema.type}`];
  if (schema.enum && !schema.enum.includes(value as string)) return [`${at} is ${JSON.stringify(value)}, which is not one of ${schema.enum.join(", ")}`];
  if (schema.type === "array") return (value as unknown[]).flatMap((item, i) => (schema.items ? misfits(item, schema.items, `${at}[${i}]`) : []));
  if (schema.type !== "object") return [];
  const given = value as Record<string, unknown>;
  const asked = schema.properties ?? {};
  return [
    ...(schema.required ?? []).filter((key) => !Object.hasOwn(given, key)).map((key) => `${at}.${key} is missing`),
    ...Object.keys(given).filter((key) => schema.additionalProperties === false && !Object.hasOwn(asked, key)).map((key) => `${at}.${key} was not asked for`),
    ...Object.keys(asked).filter((key) => Object.hasOwn(given, key)).flatMap((key) => misfits(given[key], asked[key], `${at}.${key}`)),
  ];
}

// A provider's error arrives as a status and a JSON body. The sentence in it, for a screen to show.
export const failureWords = (message: string) => (/"message":\s*"([^"]+)"/.exec(message)?.[1] ?? message).slice(0, 200);

export type SpendLine = { purpose: string; model: string; calls: number; failed: number; inputTokens: number; outputTokens: number; cost: number };

// What the app has spent on models since the first day of this month (Toronto time), by purpose and model.
export async function spend(db: Db): Promise<{ calls: number; cost: number; lines: SpendLine[] }> {
  const { rows } = await db.query<SpendLine>(
    `select purpose, model, count(*)::int as calls, count(error)::int as failed,
            sum(input_tokens)::float8 as "inputTokens", sum(output_tokens)::float8 as "outputTokens", sum(cost_usd)::float8 as cost
     from model_calls
     where at >= date_trunc('month', now() at time zone 'America/Toronto') at time zone 'America/Toronto'
     group by purpose, model order by purpose, model`,
  );
  return { calls: rows.reduce((n, r) => n + r.calls, 0), cost: rows.reduce((n, r) => n + r.cost, 0), lines: rows };
}

// What a case has cost so far, in US dollars: the sum of the calls made for it, failed ones too. Calls logged
// before a call could carry a case are in no such sum.
export async function costOfCase(db: Db, caseId: number): Promise<number> {
  const { rows } = await db.query<{ cost: number }>(`select coalesce(sum(cost_usd), 0)::float8 as cost from model_calls where case_id = $1`, [caseId]);
  return rows[0].cost;
}

const pause = (ms: number) => new Promise((done) => setTimeout(done, ms));
let anthropic: Anthropic | undefined;

// The providers themselves. The keys are GEMINI_API_KEY and ANTHROPIC_API_KEY.
export const live: Models = {
  async embed(model, as, inputs) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error("GEMINI_API_KEY is not set");
    // This model is told what a text is for in the text itself (Google's "task types with Embeddings 2").
    const texts = inputs.map((i) => (as === "query" ? `task: search result | query: ${i.text}` : `title: ${i.title ?? "none"} | text: ${i.text}`));
    const request = {
      method: "POST",
      headers: { "x-goog-api-key": key, "content-type": "application/json" },
      body: JSON.stringify({ requests: texts.map((text) => ({ model: `models/${model}`, content: { parts: [{ text }] }, output_dimensionality: DIMENSIONS })) }),
    };
    // A question waits for nobody: one try. A batch of passages waits out a provider that is busy (429, 5xx)
    // or does not answer, and tries again.
    for (let attempt = 1; ; attempt++) {
      const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:batchEmbedContents`, { ...request, signal: AbortSignal.timeout(as === "query" ? 5_000 : 120_000) })
        .catch((e: Error) => e);
      if (!(res instanceof Error) && res.ok) {
        const body = (await res.json()) as { embeddings: { values: number[] }[]; usageMetadata?: { promptTokenCount?: number } };
        // ponytail: if Google leaves the count out, 3.5 characters to a token; it counted 3.7 on this library.
        return { vectors: body.embeddings.map((e) => e.values), tokens: body.usageMetadata?.promptTokenCount ?? Math.ceil(texts.join("").length / 3.5) };
      }
      const failure = res instanceof Error ? `Google did not answer: ${res.message}` : `Google answered ${res.status}: ${(await res.text()).slice(0, 300)}`;
      const worthWaiting = res instanceof Error || res.status === 429 || res.status >= 500;
      if (as === "query" || !worthWaiting || attempt === 6) throw new Error(failure);
      await pause(attempt * 15_000);
    }
  },

  async generate(model, ask) {
    const client = (anthropic ??= new Anthropic());
    const work = WORK[ask.work];
    const message = await client.messages.create(
      {
        model,
        max_tokens: work.maxTokens,
        output_config: { effort: work.effort, format: { type: "json_schema", schema: ask.schema } },
        // What the model is told is the same from request to request, so the provider keeps it and reads it
        // back at a twentieth of the price. Instructions too short for its cache are simply read as before.
        system: [{ type: "text", text: ask.system, cache_control: { type: "ephemeral" } }],
        messages: [{ role: "user", content: ask.prompt }],
      },
      { timeout: work.timeout, maxRetries: work.retries },
    );
    // What it wrote goes back as it is, with the count: the gateway logs the tokens before it reads the answer.
    const text = message.content.find((block) => block.type === "text");
    const { usage } = message;
    return { text: text?.text ?? "", stopped: String(message.stop_reason), inputTokens: usage.input_tokens, cacheRead: usage.cache_read_input_tokens ?? 0, cacheWritten: usage.cache_creation_input_tokens ?? 0, outputTokens: usage.output_tokens };
  },

  // Google's Interactions API (ai.google.dev/gemini-api/docs/interactions), one question and one answer.
  async secondOpinion(model, question) {
    const key = process.env.GEMINI_API_KEY;
    if (!key) throw new Error("GEMINI_API_KEY is not set");
    const res = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: { "x-goog-api-key": key, "content-type": "application/json", "Api-Revision": "2026-05-20" },
      body: JSON.stringify({
        model,
        // Google keeps an interaction for 55 days unless told not to. Nothing here is needed again.
        store: false,
        system_instruction: question.system,
        input: question.prompt,
        generation_config: { thinking_level: SECOND_OPINION_SETTINGS.thinking, max_output_tokens: SECOND_OPINION_SETTINGS.maxTokens },
        response_format: { type: "text", mime_type: "application/json", schema: question.schema },
      }),
      signal: AbortSignal.timeout(SECOND_OPINION_SETTINGS.timeout),
    }).catch((e: Error) => { throw new Error(`Google did not answer: ${e.message}`); });
    if (!res.ok) throw new Error(`Google answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    const body = (await res.json()) as {
      status?: string;
      steps?: { type: string; content?: { type: string; text?: string }[] }[];
      usage?: { total_input_tokens?: number; total_cached_tokens?: number; total_output_tokens?: number; total_thought_tokens?: number };
    };
    const text = (body.steps ?? []).filter((step) => step.type === "model_output").flatMap((step) => step.content ?? []).map((part) => part.text ?? "").join("");
    // Google counts the cached tokens among the input, and bills the model's thinking as output beside what it wrote.
    const { total_input_tokens: input = 0, total_cached_tokens: cached = 0, total_output_tokens: output = 0, total_thought_tokens: thought = 0 } = body.usage ?? {};
    return { text, stopped: String(body.status), inputTokens: input - cached, cacheRead: cached, outputTokens: output + thought };
  },
};
