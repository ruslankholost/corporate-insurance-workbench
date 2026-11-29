// Run: node --test scripts/fetch-source.test.mjs
import assert from "node:assert/strict";
import { test } from "node:test";
import { validate } from "./fetch-source.mjs";

const ok = { id: "ca-ita-full", url: "https://laws-lois.justice.gc.ca/eng/XML/I-3.3.xml", title: "Income Tax Act", publisher: "Justice Laws", publisher_group: "Justice Laws (Canada)", covers: "whole Act", authority_level: "A1_STATUTE", status: "CURRENT", jurisdiction: ["CA"], topics: ["general-tax"], currency_note: "", must_contain: ["capital dividend account"] };

test("a complete request passes", () => assert.deepEqual(validate(ok), []));
test("unknown authority, status or topic is refused", () => {
  assert.equal(validate({ ...ok, authority_level: "BLOG" }).length, 1);
  assert.equal(validate({ ...ok, status: "PROBABLY_CURRENT" }).length, 1);
  assert.equal(validate({ ...ok, topics: ["sales-tips"] }).length, 1);
});
test("http, bad id and short check phrases are refused", () => {
  assert.equal(validate({ ...ok, url: "http://example.com/a.html" }).length, 1);
  assert.equal(validate({ ...ok, id: "CA ITA" }).length, 1);
  assert.equal(validate({ ...ok, must_contain: ["cda"] }).length, 1);
});
