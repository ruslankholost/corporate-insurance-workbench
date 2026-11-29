import { describe, expect, it } from "vitest";
import { ASKS } from "../app/cases/[id]/wording";
import { NOT_SURE, QUESTIONS, type Asked } from "./interview";
import { LANGUAGES, WORDS, fill, languageOf, written, raisedNothing } from "./words";

// A number is never broken between its groups or before its sign: the gaps in it are no-break spaces.
const unbroken = (text: string) => text.replaceAll(" ", String.fromCharCode(0xa0));

describe("the dictionary of the plain layer", () => {
  it("has the same keys in both languages, and no word is empty", () => {
    const keys = Object.keys(WORDS.en).sort();
    for (const lang of LANGUAGES) {
      expect(Object.keys(WORDS[lang]).sort()).toEqual(keys);
      for (const [key, word] of Object.entries(WORDS[lang])) expect(word.trim(), `${lang}.${key}`).not.toBe("");
    }
  });

  it("has words for every question of every topic: the question, why it is asked, and every answer that is a button", () => {
    for (const topic of Object.keys(QUESTIONS) as Asked[]) {
      for (const q of QUESTIONS[topic]) {
        const asks = ASKS[topic][q.id];
        expect(asks, `${topic} ${q.id}`).toBeDefined();
        // “Not sure” has one wording for every question, and an amount is written as money.
        const buttons = q.digits ? [] : q.answers.filter((a) => a.value !== NOT_SURE).map((a) => asks!.answers[a.value]);
        for (const key of [asks!.question, asks!.why, ...buttons]) expect(WORDS.en[key], `${topic} ${q.id} ${key}`).toEqual(expect.any(String));
      }
      // And none for a question the topic does not ask.
      expect(Object.keys(ASKS[topic]).sort(), topic).toEqual(QUESTIONS[topic].map((q) => q.id).sort());
    }
  });

  // A review is preliminary: no screen of the plain layer sells. Every label a screen puts on a button comes
  // from here, and none of them opens as a call to buy or to apply.
  it("holds no label that tells anybody to buy or to apply", () => {
    const sells = { en: /^(buy|apply|order|purchase|sign up|get a quote)\b/i, ru: /^(купить|оформить|подать заявку|заказать|получить расчёт)/i };
    for (const lang of LANGUAGES) expect(Object.entries(WORDS[lang]).filter(([, word]) => sells[lang].test(word)).map(([key]) => key), lang).toEqual([]);
  });

  it("leaves the same gaps for figures in both languages, and a sentence takes its figures", () => {
    const gaps = (sentence: string) => (sentence.match(/\{\w+\}/g) ?? []).sort();
    for (const [key, sentence] of Object.entries(WORDS.en)) expect(gaps(WORDS.ru[key as keyof typeof WORDS.ru]), key).toEqual(gaps(sentence));
    expect(fill("Problems: {n} of {all}", { n: 3, all: 5 })).toBe("Problems: 3 of 5");
    expect(fill(WORDS.ru.problems, { n: 3 })).toBe("Проблемы: 3");
  });

  it("counts a noun as each language counts it, and the line of a recommendation that waits reads as a sentence", () => {
    const [en, ru] = [written("en"), written("ru")];
    expect([0, 1, 2, 21].map((n) => en.count(n, WORDS.en.countAnswers))).toEqual(["0 answers", "1 answer", "2 answers", "21 answers"].map(unbroken));
    expect([0, 1, 2, 4, 5, 11, 12, 21, 22, 25].map((n) => ru.count(n, WORDS.ru.countAnswers)))
      .toEqual(["0 ответов", "1 ответ", "2 ответа", "4 ответа", "5 ответов", "11 ответов", "12 ответов", "21 ответ", "22 ответа", "25 ответов"].map(unbroken));
    expect(fill(WORDS.en.stillMissing, { answers: en.count(6, WORDS.en.countAnswers), reviews: en.count(5, WORDS.en.countReviews) })).toBe(`Still missing: ${unbroken("6 answers")} and ${unbroken("5 reviews")}.`);
    expect(fill(WORDS.en.stillMissing, { answers: en.count(1, WORDS.en.countAnswers), reviews: en.count(1, WORDS.en.countReviews) })).toBe(`Still missing: ${unbroken("1 answer")} and ${unbroken("1 review")}.`);
    expect(fill(WORDS.ru.stillMissing, { answers: ru.count(6, WORDS.ru.countAnswers), reviews: ru.count(3, WORDS.ru.countReviews) })).toBe(`Ещё нужно: ${unbroken("6 ответов")} и 3${unbroken(" ")}проверки специалистов.`);
  });

  it("does not call a case settled when its review raised nothing and its drawing shows gaps", () => {
    // Two partners with no agreement, no insurance, no price and no figure for the shares, 2026-11-16: the
    // review raised nothing, and the page said there was nothing to settle beside a drawing with four gaps.
    expect(raisedNothing(WORDS.en, 4)).toEqual({ title: "What is missing is on the drawing", lead: "The drawing shows what is missing or out of date: 4. The review adds nothing to it yet: the case fits none of the situations it has a checklist for." });
    expect(raisedNothing(WORDS.ru, 4).lead).toContain("4");
    expect(raisedNothing(WORDS.en, 0)).toEqual({ title: "Nothing stands out yet", lead: "The review found nothing to settle in what the case holds so far." });
  });

  it("is in English until Russian is chosen", () => {
    expect(languageOf(undefined)).toBe("en");
    expect(languageOf("")).toBe("en");
    expect(languageOf("fr")).toBe("en");
    expect(languageOf("en")).toBe("en");
    expect(languageOf("ru")).toBe("ru");
  });
});

describe("money and days, as each language writes them", () => {
  it("writes the insurance money of the stage case as $2,000,000 and as 2 000 000 $", () => {
    expect(written("en").money("2000000")).toBe("$2,000,000");
    expect(written("ru").money("2000000")).toBe(unbroken("2 000 000 $"));
  });

  it("keeps the cents when there are some, after a point in English and a comma in Russian", () => {
    expect(written("en").money("9500.50")).toBe("$9,500.50");
    expect(written("ru").money("9500.50")).toBe(unbroken("9 500,50 $"));
    expect(written("en").money("1990500.00")).toBe("$1,990,500");
    expect(written("ru").money("1990500.00")).toBe(unbroken("1 990 500 $"));
    expect(written("ru").money("950")).toBe(unbroken("950 $"));
  });

  it("writes a day as 15 Nov 2026 and as 15 ноября 2026", () => {
    expect(written("en").day("2026-11-15")).toBe("15 Nov 2026");
    expect(written("ru").day("2026-11-15")).toBe("15 ноября 2026");
    expect(written("en").day("2027-03-05")).toBe("5 Mar 2027");
    expect(written("ru").day("2027-03-05")).toBe("5 марта 2027");
  });

  it("writes a share with a point in English and a comma in Russian", () => {
    expect(written("en").percent(50)).toBe("50%");
    expect(written("ru").percent(50)).toBe("50%");
    expect(written("en").percent(33.33)).toBe("33.33%");
    expect(written("ru").percent(33.33)).toBe("33,33%");
  });

  it("writes a moment as the day it is in Toronto", () => {
    // Half past three in the morning of the 16th by the world clock is still the evening of the 15th in Toronto.
    const moment = new Date("2026-11-16T03:30:00Z");
    expect(written("en").day(moment)).toBe("15 Nov 2026");
    expect(written("ru").day(moment)).toBe("15 ноября 2026");
  });

  it("refuses what is not a day, and writes no nonsense in its place", () => {
    for (const not of ["2026-11-15T10:00", "", "15 Nov 2026", "2026-02-31"]) expect(() => written("en").day(not), not).toThrow(/not a day/);
  });
});
