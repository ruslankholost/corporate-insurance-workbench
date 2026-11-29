#!/usr/bin/env node
// The screen check: opens the named addresses of the running preview (pnpm preview) in a real browser, in both
// languages, in work mode and in presenting mode, at three widths. It saves a picture of each in .screens/, and
// fails when a page did not open, is not in the language asked for, scrolls sideways, cuts a label, shows a
// tool while presenting, or moves for longer than half a second. A path of the money (anything marked
// data-plays) is the one thing that moves longer: it plays once, three to five seconds from its first step to
// its last, its button plays it again, and its picture is taken on the frame it stops on. Where a page shows
// one panel of several at a time, each is opened and looked at. Each address is opened once more as a machine
// that was asked for less motion shows it, and there nothing may move at all. A cut label is words that do not fit where they stand: they stick out of their box, or
// a box around them clips them. Words in a box that scrolls on purpose (a wide table, a block of code) are not
// cut, and neither are words a box hides whole (a label for screen readers, a folded section). A tool is
// anything marked data-tool: the screens draw such a thing in work mode only.
// A page a client takes away (anything marked data-paper) is looked at once more as the browser prints it on
// Letter paper: nothing but the sheet is printed and no tool, no ground on it is dark, nothing on it is cut
// or runs off the side, and no block that is to stay whole is taller than a sheet. What it prints is saved
// beside the pictures as a PDF, and the line of the page says how many sheets it takes.
// It needs a browser, so it is not part of pnpm test. The browser once: pnpm exec playwright install chromium
// Usage: pnpm screens [--lang=ru] [--present | --work] [--height=768] /cases /cases/1 …
//   --lang keeps the check to one language, --present or --work to one mode. The language and the mode are
//   asked for with the cookies the two switches of the header set (src/lib/shell.ts).
//   --height makes the window that high and, on the two wide windows, fails a page that does not fit it
//   without scrolling: a step of a case is shown on a laptop, whole. A phone may scroll.
//   --waiting holds back what a page sends by itself as it opens, so that a screen which asks for something
//   on its own (the review of a case) is looked at while it waits for the answer.
//   --sheets fails a page for paper that prints on more sheets than this: --sheets=1 for a summary that is to
//   fit one sheet.
//   --self-test: checks the check on made-up pages; needs no preview.
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { chromium, type BrowserContext, type Page } from "playwright";
import { KEPT, PRESENTING } from "../src/lib/shell.ts";
import { LANGUAGES, type Language } from "../src/lib/words.ts";

const BASE = "http://localhost:3100";
const OUT = ".screens";
const WIDTHS = [1366, 1024, 390];
// A window as high as this unless --height says otherwise, and the widths at which a page then has to fit it.
const HEIGHT = 900;
const WIDE = 1024;

// What is wrong on the page as it stands in the browser. It runs inside the page.
function faults(presenting: boolean): string[] {
  const found = new Set<string>();
  const root = document.documentElement;
  const said = (words: string | null) => (words ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  if (presenting) for (const tool of document.querySelectorAll("[data-tool]")) found.add(`a tool while presenting: "${said(tool.textContent)}" (in ${tool.tagName.toLowerCase()})`);
  if (root.scrollWidth > root.clientWidth + 1) found.add(`the page scrolls sideways: ${root.scrollWidth} px of content in ${root.clientWidth} px`);
  const clips = (way: string) => way === "hidden" || way === "clip";
  const scrolls = (way: string) => way === "auto" || way === "scroll";
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  words: for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const holder = node.parentElement!;
    if (!node.textContent!.trim() || holder.closest("script, style, noscript, option, textarea") || !holder.checkVisibility({ visibilityProperty: true })) continue;
    // Where the words are drawn, clipped or not.
    const range = document.createRange();
    range.selectNodeContents(node);
    const drawn = [...range.getClientRects()].filter((r) => r.width > 0 && r.height > 0);
    if (drawn.length === 0) continue;
    const left = Math.min(...drawn.map((r) => r.left)), right = Math.max(...drawn.map((r) => r.right));
    const top = Math.min(...drawn.map((r) => r.top)), bottom = Math.max(...drawn.map((r) => r.bottom));
    // The box the words stand in: the nearest one that is not part of a line of text.
    let box = holder;
    while (getComputedStyle(box).display === "inline" && box.parentElement) box = box.parentElement;
    // Out of that box sideways, or out of any box above it that clips, as far up as one that scrolls.
    let cut = false, sideways = true, down = true;
    for (let around: HTMLElement | null = box; around && around !== document.body && (sideways || down); around = around.parentElement) {
      const style = getComputedStyle(around), edge = around.getBoundingClientRect();
      const clipsAny = clips(style.overflowX) || clips(style.overflowY);
      // A box that hides everything in it hides these words on purpose.
      if (clipsAny && (edge.width <= 1 || edge.height <= 1)) continue words;
      if (scrolls(style.overflowX)) sideways = false;
      if (scrolls(style.overflowY)) down = false;
      if (sideways && (around === box || clips(style.overflowX)) && (left < edge.left - 1 || right > edge.right + 1)) cut = true;
      if (down && clips(style.overflowY) && (top < edge.top - 1 || bottom > edge.bottom + 1)) cut = true;
    }
    if (cut) found.add(`a cut label: "${said(node.textContent)}" (in ${box.tagName.toLowerCase()}${typeof box.className === "string" && box.className ? "." + box.className.split(/\s+/)[0] : ""})`);
  }
  return [...found];
}

// What is wrong with how the page moves: a movement lasts half a second at most, and where less motion was
// asked for (`still`) there is none. A movement that has ended and holds its last frame is still on the page's
// list, so one that ran while the page was loading is seen too. A path of the money is held to its own rule:
// from the start of its first step to the end of its last it takes three to five seconds, and then it stops.
const LONGEST_MOVE = 500;
const PATH_PLAYS = [3000, 5000];
async function moving(page: Page, still: boolean): Promise<string[]> {
  const moves = await page.evaluate(() => document.getAnimations().map((a) => {
    const timing = a.effect?.getComputedTiming();
    return { lasts: Number(timing?.activeDuration ?? 0), ends: Number(timing?.endTime ?? 0), path: (a.effect as KeyframeEffect | null)?.target?.closest("[data-plays]") != null };
  }));
  if (still) return moves.length > 0 ? ["something moves, though less motion was asked for"] : [];
  const [ofPaths, others] = [moves.filter((m) => m.path), moves.filter((m) => !m.path).map((m) => m.lasts)];
  const played = Math.max(...ofPaths.map((m) => m.ends));
  return [
    ...(others.some((ms) => ms > LONGEST_MOVE) ? [`something moves for ${Math.max(...others)} ms: longer than half a second`] : []),
    ...(ofPaths.length > 0 && !(played >= PATH_PLAYS[0] && played <= PATH_PLAYS[1]) ? [`a path of the money plays for ${played} ms: it is to play once, for three to five seconds`] : []),
  ];
}

// Letter paper inside the margins the app prints with (src/app/globals.css), in the pixels a page is measured in.
const MARGIN = (10 / 25.4) * 96;
const SHEET = { width: Math.floor(8.5 * 96 - 2 * MARGIN), height: Math.floor(11 * 96 - 2 * MARGIN) };

// What is wrong on a page for paper as it is printed. It runs inside the page, while the page is shown as the
// printer gets it. `sheet`: how high the part of a sheet is that is printed on.
function paperFaults(sheet: number): string[] {
  const found = new Set<string>();
  const said = (words: string | null) => (words ?? "").trim().replace(/\s+/g, " ").slice(0, 60);
  const papers = [...document.querySelectorAll("[data-paper]")];
  for (const tool of document.querySelectorAll<HTMLElement>("[data-tool]")) if (tool.checkVisibility()) found.add(`a tool is printed: "${said(tool.textContent)}"`);
  const texts = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let node = texts.nextNode(); node; node = texts.nextNode()) {
    const holder = node.parentElement!;
    if (!node.textContent!.trim() || holder.closest("script, style, noscript, [data-tool]") || !holder.checkVisibility({ visibilityProperty: true })) continue;
    if (!papers.some((paper) => paper.contains(holder))) found.add(`printed around the sheet: "${said(node.textContent)}"`);
  }
  // A ground is dark when it is nearer to black than to white. A filled label is small and may be.
  for (const el of document.querySelectorAll<HTMLElement>("body, [data-paper], [data-paper] *")) {
    const [r, g, b, a = 1] = (getComputedStyle(el).backgroundColor.match(/[\d.]+/g) ?? []).map(Number);
    const box = el.getBoundingClientRect();
    if (a > 0.5 && (r * 299 + g * 587 + b * 114) / 1000 < 128 && box.width * box.height > 20_000) found.add(`a dark ground on paper (in ${el.tagName.toLowerCase()})`);
  }
  for (const el of papers.flatMap((paper) => [...paper.querySelectorAll<HTMLElement>("*")])) {
    if (getComputedStyle(el).breakInside === "avoid" && el.getBoundingClientRect().height > sheet) found.add(`a block that is to stay whole is taller than a sheet: "${said(el.textContent)}"`);
  }
  return [...found];
}

// Looks at a page for paper as the browser prints it, saves what it prints, and says what is wrong there and
// how many sheets it takes. Nothing, and no sheets, for a page that is not for paper.
async function onPaper(page: Page, pdf: string | null, most: number | null): Promise<{ wrong: string[]; sheets: number | null }> {
  if ((await page.locator("[data-paper]").count()) === 0) return { wrong: [], sheets: null };
  const screen = page.viewportSize()!;
  await page.emulateMedia({ media: "print" });
  await page.setViewportSize(SHEET);
  const wrong = [...(await page.evaluate(paperFaults, SHEET.height)), ...(await page.evaluate(faults, false))];
  const printed = await page.pdf({ preferCSSPageSize: true, printBackground: true });
  if (pdf) writeFileSync(pdf, printed);
  const sheets = (printed.toString("latin1").match(/\/Type\s*\/Page\b/g) ?? []).length;
  if (most !== null && sheets > most) wrong.push(`it prints on ${sheets} sheets: it is to fit ${most}`);
  await page.emulateMedia({ media: null });
  await page.setViewportSize(screen);
  return { wrong: wrong.map((fault) => `on paper: ${fault}`), sheets };
}

// What is wrong behind the buttons of the page. A button that says which panel it shows (aria-pressed with
// aria-controls) is pressed, each in its turn, and the page is looked at with that panel open: a panel that is
// not open is not drawn at all, and so a fault in it is not seen until then. The first is pressed again at
// the end, so that the page is left as it opened. A button that plays a path of the money again (data-replay)
// is pressed once the path has stopped, and the path has to move again.
async function behind(page: Page, presenting: boolean, still: boolean): Promise<string[]> {
  const wrong: string[] = [];
  const panels = page.locator("button[aria-pressed][aria-controls]");
  const count = await panels.count();
  const opened = count > 0 ? await panels.evaluateAll((all) => all.findIndex((b) => b.getAttribute("aria-pressed") === "true")) : -1;
  for (const i of [...Array(count).keys()].filter((i) => i !== opened).concat(opened < 0 ? [] : [opened])) {
    await panels.nth(i).click();
    const name = (await panels.nth(i).innerText()).trim().split("\n")[0];
    if (i !== opened) wrong.push(...[...(await page.evaluate(faults, presenting)), ...(await moving(page, still))].map((fault) => `with "${name}" opened: ${fault}`));
  }
  const again = page.locator("[data-replay]").filter({ visible: true });
  if (!still && (await again.count()) > 0) {
    await page.evaluate(() => { for (const a of document.getAnimations()) a.finish(); });
    await again.first().click();
    if (!(await page.evaluate(() => document.getAnimations().some((a) => a.playState === "running")))) wrong.push("the path of the money does not play again when its button is pressed");
  }
  return wrong;
}

// Opens one address at one width, saves its picture, and says what is wrong there.
async function look(page: Page, url: string, width: number, picture: string, lang: Language, presenting: boolean, fits: number | null, still = false): Promise<{ wrong: string[]; sheets: number | null }> {
  await page.emulateMedia({ reducedMotion: still ? "reduce" : "no-preference" });
  await page.setViewportSize({ width, height: fits ?? HEIGHT });
  // A page that is held waiting never falls silent: it is looked at once it has sent what it sends by itself.
  const sent = waiting ? page.waitForRequest((r) => r.method() === "POST", { timeout: 15_000 }).then(() => null, () => "the page sent nothing by itself: there is nothing to wait for here") : null;
  const answer = await page.goto(url, { waitUntil: waiting ? "load" : "networkidle" });
  const wrong: string[] = [];
  const nothingSent = await sent;
  if (nothingSent) wrong.push(nothingSent);
  if (!answer || answer.status() >= 400) wrong.push(`the page answered ${answer?.status() ?? "nothing"}`);
  if (new URL(page.url()).pathname === "/login" && new URL(url).pathname !== "/login") wrong.push("the page led to the sign-in page: is this the preview?");
  await page.evaluate(() => document.fonts.ready);
  const pageLang = await page.evaluate(() => document.documentElement.lang);
  if (pageLang !== lang) wrong.push(`the page says it is in "${pageLang}"; "${lang}" was asked for`);
  wrong.push(...(await page.evaluate(faults, presenting)), ...(await moving(page, still)), ...(await behind(page, presenting, still)));
  const tall = await page.evaluate(() => document.documentElement.scrollHeight);
  if (fits && width >= WIDE && tall > fits + 1) wrong.push(`the page does not fit a screen ${fits} px high: it is ${tall} px`);
  // The picture is of the frame every movement stops on.
  await page.evaluate(() => { for (const a of document.getAnimations()) a.finish(); });
  await page.screenshot({ path: picture, fullPage: true });
  const paper = await onPaper(page, picture.replace(/\.png$/, ".pdf"), mostSheets);
  return { wrong: [...wrong, ...paper.wrong], sheets: paper.sheets };
}

const args = process.argv.slice(2);
const waiting = args.includes("--waiting");
const sheetsAsked = args.find((a) => a.startsWith("--sheets="))?.slice(9);
if (sheetsAsked !== undefined && !/^[1-9]$/.test(sheetsAsked)) {
  console.error(`--sheets takes the most sheets a page for paper may print on, as in --sheets=1; it was given "${sheetsAsked}".`);
  process.exit(1);
}
const mostSheets = sheetsAsked ? Number(sheetsAsked) : null;
const onSheets = (sheets: number | null) => (sheets === null ? "" : `, prints on ${sheets} ${sheets === 1 ? "sheet" : "sheets"}`);
// What a page sends by itself is never answered.
const held = async (context: BrowserContext) => {
  if (waiting) await context.route("**/*", (route) => (route.request().method() === "POST" ? new Promise<void>(() => {}) : route.fallback()));
};

async function selfTest() {
  const narrow = "width:60px;white-space:nowrap";
  // A made-up page, and what the check has to say of it: nothing, or a fault that reads so. The last two are
  // looked at as a client would see them.
  // Two buttons that each show a panel of their own, as the options of a case do.
  const picks = `<script>function pick(n) { document.querySelectorAll("button").forEach((b, i) => { b.setAttribute("aria-pressed", String(i === n)); document.getElementById(b.getAttribute("aria-controls")).hidden = i !== n; }); }</script>`;
  const moves = (how: string) => `<style>@keyframes in { from { opacity: 0 } } .new { animation: in ${how} both } @media (prefers-reduced-motion: reduce) { .calm { animation: none } }</style>`;
  // A sheet as the app prints one, and a block of it as high as this.
  const printed = `<style>@page { size: letter; margin: 10mm } @media print { [data-tool], header { display: none } }</style>`;
  const block = (px: number) => `<div style="break-inside:avoid;height:${px}px">What happens next</div>`;
  const made: [string, string, RegExp | null, presenting?: boolean, still?: boolean, sheets?: number][] = [
    ["a button whose label fits", `<button style="padding:8px"><span>Start a new case</span></button>`, null],
    ["a wide table in a box that scrolls on purpose", `<div style="overflow-x:auto;width:200px"><table><tr><td style="white-space:nowrap">A wide table that scrolls inside its own box</td></tr></table></div>`, null],
    ["a label for screen readers and a folded section", `<span style="position:absolute;width:1px;height:1px;overflow:hidden;white-space:nowrap">Close the menu</span><div style="height:0;overflow:hidden">The rule behind this problem</div>`, null],
    ["a paragraph with a note placed beside it", `<p style="position:relative;width:200px">Who owns what<b style="position:absolute;left:260px;top:0">50%</b></p>`, null],
    ["a page wider than the window", `<div style="width:2000px;height:10px"></div>`, /scrolls sideways/],
    ["a label cut by its button", `<button style="${narrow};overflow:hidden">Went on without insurance</button>`, /a cut label: "Went on/],
    ["a label in a span, cut by its button", `<button style="${narrow};overflow:hidden;text-overflow:ellipsis"><span>Closed without a sale</span></button>`, /a cut label: "Closed/],
    ["a label sticking out of its box", `<div style="${narrow}">What is not right</div>`, /a cut label: "What is/],
    ["a label clipped by a box two levels up", `<div style="width:60px;overflow:hidden"><div style="display:flex"><div style="white-space:nowrap;flex:none">Money left in the company</div></div></div>`, /a cut label: "Money left/],
    ["a text cut after two lines", `<p style="width:120px;line-height:20px;max-height:40px;overflow:hidden">You and your partner own the company in equal parts and nothing says who buys the shares.</p>`, /a cut label: "You and/],
    ["a tool in work mode", `<a data-tool href="/library">Library</a>`, null],
    ["a screen for a client with no tool on it", `<button>Present</button><p>What is not right</p>`, null, true],
    ["a tool left on a screen for a client", `<p>What is not right</p><a data-tool href="/library">Library</a>`, /a tool while presenting: "Library" \(in a\)/, true],
    ["a part that comes in within half a second", `${moves("0.4s")}<p class="new">Your partner</p>`, null],
    ["a part that takes a second to come in", `${moves("1s")}<p class="new">Your partner</p>`, /moves for 1000 ms/],
    ["a part that stays still when less motion is asked for", `${moves("0.4s")}<p class="new calm">Your partner</p>`, null, false, true],
    ["a part that moves though less motion is asked for", `${moves("0.4s")}<p class="new">Your partner</p>`, /less motion was asked for/, false, true],
    ["a path of the money that plays its three steps in four seconds", `${moves("1.3s")}<ol data-plays><li class="new">The insurer pays</li><li class="new" style="animation-delay:1.3s">The company pays</li><li class="new" style="animation-delay:2.6s">The shares</li></ol>`, null],
    ["a path of the money that is over in a second", `${moves("1s")}<ol data-plays><li class="new">The insurer pays</li></ol>`, /a path of the money plays for 1000 ms/],
    ["a path of the money that takes eight seconds", `${moves("4s")}<ol data-plays><li class="new">The insurer pays</li><li class="new" style="animation-delay:4s">The company pays</li></ol>`, /a path of the money plays for 8000 ms/],
    ["a path of the money that never stops", `${moves("1s infinite")}<ol data-plays><li class="new">The insurer pays</li></ol>`, /a path of the money plays for Infinity ms/],
    ["a path of the money that stands still when less motion is asked for", `${moves("1.3s")}<ol data-plays><li class="new calm">The insurer pays</li></ol>`, null, false, true],
    ["a path of the money that its button plays again", `${moves("3s")}<ol data-plays id="p"><li class="new">The insurer pays</li></ol><button data-replay onclick="p.replaceWith(p.cloneNode(true))">Play again</button>`, null],
    ["a path of the money that its button leaves as it stands", `${moves("3s")}<ol data-plays><li class="new">The insurer pays</li></ol><button data-replay>Play again</button>`, /does not play again/],
    ["a panel that is opened by its button and holds a cut label", `${picks}<button aria-pressed="true" aria-controls="a" onclick="pick(0)">No insurance</button><button aria-pressed="false" aria-controls="b" onclick="pick(1)">A mix of the two</button><div id="a">Nothing is bought</div><div id="b" hidden><div style="${narrow}">The company owns the policies</div></div>`, /with "A mix of the two" opened: a cut label: "The company/],
    ["two panels opened by their buttons, both sound", `${picks}<button aria-pressed="true" aria-controls="a" onclick="pick(0)">No insurance</button><button aria-pressed="false" aria-controls="b" onclick="pick(1)">A mix of the two</button><div id="a">Nothing is bought</div><div id="b" hidden>The company owns the policies</div>`, null],
    ["a page for paper that prints its sheet alone, on one sheet", `${printed}<header>Cases</header><a data-tool href="/details">Details</a><article data-paper>${block(300)}${block(300)}</article>`, null, false, false, 1],
    ["a page for paper that prints the bar of the app", `<header>Cases</header><article data-paper>Your situation on one page</article>`, /on paper: printed around the sheet: "Cases"/],
    ["a page for paper that prints a tool", `<article data-paper>Your situation on one page <a data-tool href="/details">Details</a></article>`, /on paper: a tool is printed: "Details"/],
    ["a page for paper with a drawing on a dark ground", `${printed}<article data-paper><figure style="margin:0;width:300px;height:200px;background:#0a0f0d;color:#fff">Who owns what</figure></article>`, /on paper: a dark ground on paper \(in figure\)/],
    ["a page for paper with a block no sheet can hold", `${printed}<article data-paper>${block(1400)}</article>`, /on paper: a block that is to stay whole is taller than a sheet/],
    ["a page for paper with words that run off the side of the sheet", `${printed}<style>@media print { .line { width: 300px; white-space: nowrap } }</style><article data-paper><div class="line">Which Act is the company incorporated under: Ontario or federal?</div></article>`, /on paper: a cut label: "Which Act/],
    ["a summary that is to fit one sheet and takes two", `${printed}<article data-paper>${block(700)}${block(700)}</article>`, /on paper: it prints on 2 sheets: it is to fit 1/, false, false, 1],
  ];
  const browser = await chromium.launch();
  const page = await browser.newPage();
  await page.setViewportSize({ width: 390, height: 900 });
  let failed = 0;
  for (const [name, body, expected, presenting = false, still = false, sheets = null] of made) {
    await page.emulateMedia({ reducedMotion: still ? "reduce" : "no-preference" });
    await page.setContent(`<!doctype html><body style="margin:0;font:16px sans-serif">${body}`);
    const wrong = [...(await page.evaluate(faults, presenting)), ...(await moving(page, still)), ...(await behind(page, presenting, still)), ...(await onPaper(page, null, sheets)).wrong];
    const ok = expected ? wrong.length === 1 && expected.test(wrong[0]) : wrong.length === 0;
    console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `: found ${JSON.stringify(wrong)}`}`);
    failed += Number(!ok);
  }
  await browser.close();
  process.exit(failed ? 1 : 0);
}

if (args.includes("--self-test")) await selfTest();

const paths = args.filter((a) => !a.startsWith("--"));
if (paths.length === 0) {
  console.error("Name the screens to open: pnpm screens /cases /cases/1");
  process.exit(1);
}
const onlyLang = args.find((a) => a.startsWith("--lang="))?.slice(7);
if (onlyLang && !(LANGUAGES as readonly string[]).includes(onlyLang)) {
  console.error(`No such language: ${onlyLang}. The plain layer is in ${LANGUAGES.join(" and ")}.`);
  process.exit(1);
}
if (args.includes("--present") && args.includes("--work")) {
  console.error("--present and --work each keep the check to one mode. Give one of them, or neither for both modes.");
  process.exit(1);
}
const high = args.find((a) => a.startsWith("--height="))?.slice(9);
if (high !== undefined && !/^[1-9]\d{2,3}$/.test(high)) {
  console.error(`--height takes the height of the window in px, as in --height=768; it was given "${high}".`);
  process.exit(1);
}
const fits = high ? Number(high) : null;
const langs = LANGUAGES.filter((l) => !onlyLang || l === onlyLang);
const modes = [false, true].filter((presenting) => !args.includes(presenting ? "--work" : "--present"));
if (!(await fetch(BASE).then(() => true, () => false))) {
  console.error(`Nothing answers at ${BASE}. Start the preview first: pnpm preview`);
  process.exit(1);
}
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch();
let failed = 0, all = 0;
for (const lang of langs) {
  for (const presenting of modes) {
    // A browser of its own for each language and mode, with the two choices as the switches would leave them.
    const context = await browser.newContext();
    await held(context);
    await context.addCookies([{ name: KEPT.lang, value: lang, url: BASE }, ...(presenting ? [{ name: KEPT.present, value: PRESENTING, url: BASE }] : [])]);
    const page = await context.newPage();
    const mode = presenting ? "present" : "work";
    for (const path of paths) {
      for (const width of WIDTHS) {
        const name = [path.replace(/^\//, "").replace(/[^\w-]+/g, "_") || "home", lang, mode, width].join("-");
        const { wrong, sheets } = await look(page, new URL(path, BASE).href, width, join(OUT, `${name}.png`), lang, presenting, fits);
        console.log(`${wrong.length ? "FAIL" : "ok  "} ${path} in ${lang}, ${mode}, at ${width} px${onSheets(sheets)}${wrong.map((w) => `\n       ${w}`).join("")}`);
        failed += Number(wrong.length > 0);
        all++;
      }
    }
    await context.close();
  }
}
// Once more, as a machine that was asked for less motion shows each address: nothing may move there.
{
  const context = await browser.newContext();
  await held(context);
  await context.addCookies([{ name: KEPT.lang, value: langs[0], url: BASE }, ...(modes[0] ? [{ name: KEPT.present, value: PRESENTING, url: BASE }] : [])]);
  const page = await context.newPage();
  for (const path of paths) {
    const name = [path.replace(/^\//, "").replace(/[^\w-]+/g, "_") || "home", langs[0], "still", WIDTHS[0]].join("-");
    const { wrong } = await look(page, new URL(path, BASE).href, WIDTHS[0], join(OUT, `${name}.png`), langs[0], modes[0], fits, true);
    console.log(`${wrong.length ? "FAIL" : "ok  "} ${path} with less motion${wrong.map((w) => `\n       ${w}`).join("")}`);
    failed += Number(wrong.length > 0);
    all++;
  }
  await context.close();
}
await browser.close();
console.log(failed ? `${failed} of ${all} screens failed. Pictures: ${OUT}/` : `All ${all} screens passed. Pictures: ${OUT}/`);
process.exit(failed ? 1 : 0);
