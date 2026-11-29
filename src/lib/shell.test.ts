import { describe, expect, it } from "vitest";
import { bar, viewOf } from "./shell";

const collecting = { id: 1788, statement: "A statement of law the advisor is collecting evidence for." };

describe("how the screens are shown in a browser", () => {
  it("is in English and in work mode until the advisor chooses otherwise", () => {
    expect(viewOf({})).toEqual({ lang: "en", presenting: false });
  });

  it("follows the two choices kept in the browser", () => {
    expect(viewOf({ lang: "ru", present: "1" })).toEqual({ lang: "ru", presenting: true });
    expect(viewOf({ lang: "ru" })).toEqual({ lang: "ru", presenting: false });
  });

  it("presents only on the value the switch stores", () => {
    for (const present of ["", "0", "true", "yes"]) expect(viewOf({ present }).presenting).toBe(false);
  });
});

describe("the bar at the top of a screen", () => {
  it("names the three things in front in the chosen language", () => {
    expect(bar(viewOf({}), null).front.map((f) => [f.href, f.label])).toEqual([["/", "Cases"], ["/ask", "Ask"], ["/calculations", "Calculations"]]);
    expect(bar(viewOf({ lang: "ru" }), null).front.map((f) => f.label)).toEqual(["Кейсы", "Вопрос", "Расчёты"]);
  });

  it("has the door to the Library and the claim evidence is collected for, in work mode", () => {
    const shown = bar(viewOf({ lang: "ru" }), collecting);
    expect(shown.door).toEqual({ href: "/library", label: "Библиотека" });
    expect(shown.collecting).toEqual(collecting);
  });

  it("holds nothing of the back office while a client is looking: no door, no claim, no number of one", () => {
    const shown = bar(viewOf({ present: "1" }), collecting);
    expect(shown.door).toBeNull();
    expect(shown.collecting).toBeNull();
    expect(JSON.stringify(shown)).not.toMatch(/1788|library/i);
  });
});
