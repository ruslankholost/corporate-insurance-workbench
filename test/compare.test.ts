import { describe, expect, it } from "vitest";
import { compare, type Compared } from "@/lib/versions";

// A copy written out a line to a passage: the indent is the depth, "(a)" or "15" a label, "#" a heading, the rest
// the passage's words.
function copy(...lines: string[]): Compared[] {
  return lines.map((line) => {
    const [, indent, label, text] = /^( *)(\([a-z0-9.]+\) |\d+ |# )?(.*)$/.exec(line)!;
    const heading = label === "# ";
    return { depth: indent.length / 2, kind: heading ? "heading" : label ? "paragraph" : "provision", label: heading ? null : label?.trim() ?? null, note: null, term: null, text, table: null, notInForce: false };
  });
}
// What compare found, in the lines' own words.
const told = (older: Compared[], newer: Compared[]) => {
  const found = compare(older, newer);
  const words = (list: Compared[], i: number | null) => (i === null ? null : `${list[i].label ?? ""}${list[i].label ? " " : ""}${list[i].text}`);
  return { same: found.same, changes: found.changes.map((c) => [words(older, c.was), words(newer, c.now)]) };
};

describe("two copies of a document, passage by passage", () => {
  it("finds nothing changed in a copy that reads the same", () => {
    const text = ["A will is revoked by", "  (a) another will;", "  (b) a writing."];
    expect(told(copy(...text), copy(...text))).toEqual({ same: [0, 1, 2], changes: [] });
  });

  it("knows a passage that only moved down the page: a new paragraph above it changes nothing in it", () => {
    const found = told(copy("First.", "Second.", "Third."), copy("First.", "A new paragraph.", "Second.", "Third."));
    expect(found).toEqual({ same: [0, 2, 3], changes: [[null, "A new paragraph."]] });
  });

  it("sets a changed passage beside what it became, and a removed one beside nothing", () => {
    const found = told(
      copy("15 A will is revoked by", "  (a) another will;", "  (b) a writing signed by the testator;", "  (c) burning it."),
      copy("15 A will is revoked by", "  (a) another will;", "  (b) a writing signed by the testator and two witnesses;"),
    );
    expect(found.same).toEqual([0, 1, -1, -1]);
    expect(found.changes).toEqual([
      ["(b) a writing signed by the testator;", "(b) a writing signed by the testator and two witnesses;"],
      ["(c) burning it.", null],
    ]);
  });

  it("counts a passage as changed when the words it stands under changed, though its own are the same", () => {
    const found = told(
      copy("15 A will is revoked by", "  (a) another will;", "16 Nothing else."),
      copy("15 A will is not revoked by", "  (a) another will;", "16 Nothing else."),
    );
    expect(found.same).toEqual([-1, -1, 2]);
    expect(found.changes).toEqual([["15 A will is revoked by", "15 A will is not revoked by"], ["(a) another will;", "(a) another will;"]]);
  });

  it("leaves the passages under a reworded heading as they were: a heading names them and is not their sentence", () => {
    const found = told(copy("# Note", "  Income cannot exceed taxable income.", "After."), copy("# Important", "  Income cannot exceed taxable income.", "After."));
    expect(found).toEqual({ same: [-1, 1, 2], changes: [["Note", null], [null, "Important"]] });
    // What a headed box stands under still counts.
    const boxed = told(copy("The rule applies when", "  # Conditions", "    (a) the corporation is private;"), copy("The rule does not apply when", "  # Conditions", "    (a) the corporation is private;"));
    expect(boxed.same).toEqual([-1, -1, -1]);
  });

  it("sets a numbered paragraph beside the paragraph of that number under the same words, not under other words", () => {
    const found = told(
      copy("5 S", "  (1) one", "    (a) a one", "  (2) two", "    (a) a two"),
      copy("5 S2", "  (1) one", "  (2) two", "    (a) a two"),
    );
    expect(found.same).toEqual([-1, -1, -1, -1, -1]);
    expect(found.changes).toEqual([["5 S", "5 S2"], ["(1) one", "(1) one"], ["(a) a one", null], ["(2) two", "(2) two"], ["(a) a two", "(a) a two"]]);
  });

  it("counts what stood under a passage that is gone as gone with it", () => {
    const found = told(copy("Intro.", "15 Old rule:", "  (a) the first case;", "Outro."), copy("Intro.", "16 New rule:", "  (a) the first case;", "Outro."));
    expect(found.changes).toEqual([["15 Old rule:", null], ["(a) the first case;", null], [null, "16 New rule:"], [null, "(a) the first case;"]]);
  });

  it("counts a provision as changed when it comes into force, or gets another number", () => {
    const [older, newer] = [copy("15 A will is revoked by marriage.", "16 Nothing else."), copy("15 A will is revoked by marriage.", "17 Nothing else.")];
    older[0].notInForce = true;
    expect(told(older, newer)).toEqual({
      same: [-1, -1],
      changes: [["15 A will is revoked by marriage.", "15 A will is revoked by marriage."], ["16 Nothing else.", null], [null, "17 Nothing else."]],
    });
  });

  it("pairs a reworded paragraph that has no number with the new paragraph nearest to it in words", () => {
    const found = told(
      copy("Intro.", "Premiums paid by the corporation are not deductible.", "Outro."),
      copy("Intro.", "This article was updated in 2027.", "Premiums paid by the corporation are generally not deductible.", "Outro."),
    );
    expect(found.changes).toEqual([
      ["Premiums paid by the corporation are not deductible.", "Premiums paid by the corporation are generally not deductible."],
      [null, "This article was updated in 2027."],
    ]);
  });

  it("does not pair a removed paragraph with an unrelated new one", () => {
    // Two words of eight in common is not the same paragraph reworded.
    const found = told(copy("Intro.", "Premiums paid by the corporation are not deductible.", "Outro."), copy("Intro.", "Call the corporation today.", "Outro."));
    expect(found.changes).toEqual([["Premiums paid by the corporation are not deductible.", null], [null, "Call the corporation today."]]);
  });

  it("keeps passages that say the same words under the same words apart, in their order", () => {
    const found = told(copy("List:", "  Repealed.", "  Repealed.", "End."), copy("List:", "  Repealed.", "  Repealed.", "  Repealed.", "End."));
    expect(found).toEqual({ same: [0, 1, 2, 4], changes: [[null, "Repealed."]] });
  });
});
