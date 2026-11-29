// The sample's engine: one state, one render. The three looks share the words, the interview and the pictures;
// each look is a skin (its CSS) and a few shape settings for the drawings.

const state = { look: 1, view: "home", qid: null, a: {}, lang: "en", present: false, opt: null, rule: null, sheet: null, fresh: null, play: false, enter: true, reached: 1, read: {} };

// Shape settings of the drawings, by look: corner radii of tags, of the percentage pills, of the company box.
const LK = { 1: { r: 12, pr: 15, cr: 16 }, 2: { r: 0, pr: 0, cr: 0 }, 3: { r: 20, pr: 15, cr: 26 } };

const t = (k, vars) => {
  let s = S[state.lang][k] ?? S.en[k] ?? k;
  if (vars) for (const key of Object.keys(vars)) s = s.replace("{" + key + "}", vars[key]);
  return s;
};
// A space that keeps a figure on one line.
const NB = String.fromCharCode(160);
const money = (n) => {
  const ru = state.lang === "ru";
  const digits = String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ru ? NB : ",");
  return ru ? digits + NB + "$" : "$" + digits;
};

const IC = {
  person: '<circle cx="12" cy="8" r="3.6"/><path d="M4.5 20c.6-4 3.6-6 7.5-6s6.9 2 7.5 6"/>',
  users: '<circle cx="8.5" cy="8.5" r="3"/><path d="M2.5 19.5c.5-3.4 2.9-5 6-5s5.5 1.6 6 5"/><circle cx="16.5" cy="7.5" r="2.5"/><path d="M15.5 13.6c3.2-.4 5.5 1.3 6 4.9"/>',
  users3: '<circle cx="12" cy="7.5" r="2.8"/><path d="M6.8 19.5c.4-3.3 2.4-5 5.2-5s4.8 1.7 5.2 5"/><circle cx="4.8" cy="9.5" r="2"/><path d="M1.5 17.5c.3-2 1.4-3.2 3.2-3.4"/><circle cx="19.2" cy="9.5" r="2"/><path d="M22.5 17.5c-.3-2-1.4-3.2-3.2-3.4"/>',
  building: '<path d="M5 21V5.5L14 3v18M14 9l5 1.5V21M3 21h18M8 8h2M8 12h2M8 16h2"/>',
  shield: '<path d="M12 3l7 2.6v5.2c0 4.6-2.9 8.1-7 9.7-4.1-1.6-7-5.1-7-9.7V5.6z"/><path d="M9 12l2.2 2.2L15.2 10"/>',
  shieldOff: '<path d="M12 3l7 2.6v5.2c0 4.6-2.9 8.1-7 9.7-4.1-1.6-7-5.1-7-9.7V5.6z"/><path d="M9.3 9.3l5.4 5.4M14.7 9.3l-5.4 5.4"/>',
  doc: '<path d="M7 3h7l4 4v14H7zM14 3v4h4M9.5 12h6M9.5 15.5h6"/>',
  docOld: '<path d="M12 21H7V3h7l4 4v5M14 3v4h4"/><circle cx="17" cy="17.5" r="3.5"/><path d="M17 16v1.7l1.1.8"/>',
  tag: '<path d="M3.5 12.5V4.5h8l9 9-8 8z"/><circle cx="8" cy="9" r="1.4"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5.2l3.3 2"/>',
  question: '<circle cx="12" cy="12" r="9"/><path d="M9.3 9.4c.3-1.5 1.4-2.4 2.9-2.4 1.6 0 2.8 1 2.8 2.5 0 2.2-2.9 2.3-2.9 4.4M12.1 17.2v.2"/>',
  equal: '<rect x="4" y="6" width="7" height="12" rx="1"/><rect x="13" y="6" width="7" height="12" rx="1"/>',
  unequal: '<rect x="4" y="6" width="10" height="12" rx="1"/><rect x="16" y="10" width="4" height="8" rx="1"/>',
  mix: '<circle cx="9" cy="12" r="5.5"/><circle cx="15" cy="12" r="5.5"/>',
  arrowR: '<path d="M5 12h14M13 6l6 6-6 6"/>', arrowL: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>', plus: '<path d="M12 5v14M5 12h14"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z"/><circle cx="12" cy="12" r="2.8"/>',
  pencil: '<path d="M4 20l1-4L16.5 4.5l3 3L8 19zM14.5 6.5l3 3"/>',
  calc: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8.5 7.5h7M8.5 12h.1M12 12h.1M15.5 12h.1M8.5 16h.1M12 16h.1M15.5 16h.1"/>',
  chat: '<path d="M4 5h16v11H10l-5 4v-4H4z"/><path d="M8 9h8M8 12h5"/>',
  book: '<path d="M4 5.5C6 4.5 9 4.5 12 6c3-1.5 6-1.5 8-.5V19c-2-1-5-1-8 .5-3-1.5-6-1.5-8-.5zM12 6v13.5"/>',
  bell: '<path d="M6 16.5V11a6 6 0 0112 0v5.5l1.5 2h-15zM10 20.5a2 2 0 004 0"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="M11 12l8.5-8.5M16 7l2.5 2.5"/>',
  coins: '<ellipse cx="12" cy="7" rx="7" ry="3"/><path d="M5 7v5c0 1.7 3.1 3 7 3s7-1.3 7-3V7M5 12v5c0 1.7 3.1 3 7 3s7-1.3 7-3v-5"/>',
  home: '<path d="M3.5 11.5L12 4l8.5 7.5M6 10v10h12V10"/><path d="M10 20v-5h4v5"/>',
  scale: '<path d="M12 4v16M7 20h10M5 7h14M5 7l-2.5 6a3 3 0 005 0zM19 7l-2.5 6a3 3 0 005 0z"/>',
  replay: '<path d="M4 12a8 8 0 108-8M4 5v4.5h4.5"/>',
  square: '<rect x="5" y="5" width="14" height="14" rx="3"/>',
};
const ic = (name, size) => `<svg class="ic" viewBox="0 0 24 24" width="${size || 24}" height="${size || 24}" aria-hidden="true">${IC[name]}</svg>`;

const visibleQs = () => QS.filter((q) => !q.when || q.when(state.a));

// What the answers come to: the open questions, the problems shown (three at most), the specialists, the plan
// the owners have today.
function derive() {
  const a = state.a;
  const insured = a.insurance === "company" || a.insurance === "personal";
  const amount = insured && typeof a.amount === "number" ? a.amount : null;
  const open = [];
  if (a.split === "unequal" || a.split === "unsure") open.push("split");
  if (a.agreement === "no" || a.agreement === "unsure") open.push("agreement");
  if (a.insurance === "unsure") open.push("insurance");
  if (insured && amount === null) open.push("amount");
  if (a.value !== "recent") open.push("value");
  if (a.insurance === "company") open.push("incorporation", "finances", "articles");
  if (a.insurance === "company" && amount !== null) open.push("account", "cost");
  const problems = [];
  if (a.agreement === "no" || a.agreement === "unsure") problems.push("agr");
  if (a.insurance === "none" || a.insurance === "unsure") problems.push("money");
  if (a.value !== "recent") problems.push("price");
  if (a.insurance === "company") problems.push("allow");
  if (a.insurance === "company" && amount !== null) problems.push("cda");
  const specialists = [];
  if (a.insurance === "company" || a.agreement !== "recent") specialists.push("lawyer");
  if (a.value !== "recent" || a.insurance === "company") specialists.push("cpa");
  if (a.insurance === "none" || a.insurance === "unsure") specialists.push("mga");
  const plan = a.insurance === "company" ? "red" : a.insurance === "personal" ? "cross" : a.insurance === "none" ? "ni" : null;
  return { insured, amount, open, problems: problems.slice(0, 3), specialists, plan };
}

// ---------- the drawing of who owns what ----------

const box = (cx, cy, w, h, cls, inner) => `<g transform="translate(${cx - w / 2},${cy - h / 2})"><g class="${cls}">${inner}</g></g>`;
const label = (x, w, h, title, sub) => `<foreignObject x="${x}" y="0" width="${w}" height="${h}"><div class="lb"><b>${title}</b>${sub ? `<span>${sub}</span>` : ""}</div></foreignObject>`;

function diagram() {
  const a = state.a, has = (k) => a[k] !== undefined, n = a.owners === "3" ? 3 : 2, L = LK[state.look];
  const px = n === 3 ? [125, 380, 635] : [170, 590], at = n === 3 ? [310, 380, 450] : [300, 460];
  const names = n === 3 ? ["you", "partner1", "partner2"] : ["you", "partner"];
  const fresh = (k) => (state.fresh === k ? " is-new" : "");
  const ownersSt = has("owners") ? "ok" : "empty";
  const splitSt = !has("split") ? ownersSt : a.split === "equal" ? "ok" : "gap";
  const pct = !has("split") ? "" : a.split === "equal" ? (n === 3 ? "1/3" : "50%") : "?%";
  const agrSt = !has("agreement") ? "empty" : a.agreement === "recent" ? "ok" : a.agreement === "old" ? "stale" : "gap";
  const insured = a.insurance === "company" || a.insurance === "personal";
  const insSt = !has("insurance") ? "empty" : insured ? "ok" : "gap";
  const valSt = !has("value") ? "empty" : a.value === "recent" ? "ok" : a.value === "old" ? "stale" : "gap";
  const amount = typeof a.amount === "number" ? money(a.amount) : "?";
  const tag = (cx, cy, st, k, icon, title, sub, w) => box(cx, cy, w || 210, 54, `nd tg st-${st}${fresh(k)}`,
    `<rect class="bx" width="${w || 210}" height="54" rx="${L.r}"/>` + (st === "empty" ? "" : `<g class="ic gi" transform="translate(12,15)">${IC[st === "gap" ? "question" : st === "stale" ? "clock" : icon]}</g>` + label(44, (w || 210) - 50, 54, title, sub)));
  let s = "";

  // The agreement binds the owners: thin lines from it to each of them.
  px.forEach((x) => { s += `<line class="ln agr st-${agrSt}${fresh("agreement")}" x1="${380 + Math.sign(x - 380) * 70}" y1="73" x2="${x}" y2="150"/>`; });
  // Who owns how much of the company: the percentage sits on the line.
  px.forEach((x, i) => {
    s += `<line class="ln own st-${splitSt}${fresh("split")}${fresh("owners")}" x1="${x}" y1="214" x2="${at[i]}" y2="348"/>`;
    if (pct) s += box((x + at[i]) / 2, 281, 62, 30, `pct st-${splitSt}${fresh("split")}`, `<rect width="62" height="30" rx="${L.pr}"/><text x="31" y="21">${pct}</text>`);
  });

  const agrSub = { recent: "agrOk", old: "agrOld", no: "agrNo", unsure: "agrQ" }[a.agreement];
  s += tag(380, 46, agrSt, "agreement", "doc", t("agrT"), agrSub ? t(agrSub) : "");

  px.forEach((x, i) => {
    s += box(x, 182, 210, 64, `nd ps st-${ownersSt}${fresh("owners")}${i === 0 ? " me" : ""}`,
      `<rect class="bx" width="210" height="64" rx="32"/><circle class="av" cx="32" cy="32" r="21"/><g class="ic gi" transform="translate(20,20)">${IC.person}</g>` + (ownersSt === "empty" ? "" : label(62, 142, 64, t(names[i]))));
  });
  s += box(380, 400, 250, 104, "nd co st-ok",
    `<rect class="bx" width="250" height="104" rx="${L.cr}"/><g class="ic gi" transform="translate(20,28) scale(2)">${IC.building}</g>` + label(84, 160, 104, t("co"), t("coSub")));

  // Insurance: the company's policies hang under it, the owners' own policies beside them.
  if (!has("insurance")) {
    (n === 3 ? [125, 380, 635] : [250, 510]).forEach((x) => { s += tag(x, 516, "empty", "", "shield", "", ""); });
  } else if (a.insurance === "company") {
    const on = n === 3 ? ["polYou", "polP1", "polP2"] : ["polYou", "polPartner"];
    (n === 3 ? [125, 380, 635] : [250, 510]).forEach((x, i) => {
      s += `<line class="ln st-ok${fresh("insurance")}" x1="${Math.max(275, Math.min(485, x))}" y1="452" x2="${x}" y2="489"/>`;
      s += tag(x, 516, "ok", "insurance", "shield", t(on[i]), amount, 230);
    });
  } else if (a.insurance === "personal" && n === 2) {
    [[112, 332, "polPartner", 130], [648, 332, "polYou", 630]].forEach(([x, y, held, from]) => {
      s += `<line class="ln st-ok${fresh("insurance")}" x1="${from}" y1="214" x2="${x}" y2="305"/>`;
      s += tag(x, y, "ok", "insurance", "shield", t(held), amount);
    });
  } else if (a.insurance === "personal") {
    s += `<line class="ln st-ok${fresh("insurance")}" x1="125" y1="214" x2="120" y2="373"/>`;
    s += tag(120, 400, "ok", "insurance", "shield", t("polOwn"), amount);
  } else {
    s += `<line class="ln st-gap${fresh("insurance")}" x1="225" y1="400" x2="255" y2="400"/>`;
    s += tag(120, 400, "gap", "insurance", "shield", t(a.insurance === "none" ? "polNone" : "polQ"), t(a.insurance === "none" ? "polNoneSub" : "polQSub"));
  }

  const valSub = { recent: "valOk", old: "valOld", never: "valNo" }[a.value];
  s += `<line class="ln st-${valSt}${fresh("value")}" x1="505" y1="400" x2="530" y2="400"/>`;
  s += tag(640, 400, valSt, "value", "tag", valSub ? t("valT") : "", valSub ? t(valSub) : "", 220);

  return `<svg class="dg" viewBox="0 0 760 556" role="img" aria-label="${t("s1")}">${s}</svg>`;
}

const legend = () => `<ul class="legend"><li class="lg-ok"><i></i>${t("legendOk")}</li><li class="lg-gap"><i></i>${t("legendGap")}</li><li class="lg-stale"><i></i>${t("legendStale")}</li></ul>`;

// ---------- the path of the money in an option ----------

function flow(o) {
  const d = derive(), L = LK[state.look], amt = d.amount ? money(d.amount) : "?";
  const station = (cx, cy, h, cls, icon, text, sub) => box(cx, cy, 160, h, `fs ${cls}`,
    `<rect class="bx" width="160" height="${h}" rx="${L.r}"/><g class="ic gi" transform="translate(12,${h / 2 - 12})">${IC[icon]}</g><foreignObject x="42" y="0" width="114" height="${h}"><div class="lb"><b>${text}</b>${sub ? `<span>${sub}</span>` : ""}</div></foreignObject>`);
  const stream = (step, x1, x2, text, cls) =>
    `<g class="sm f${step} ${cls || ""}"><path class="band" pathLength="1" d="M${x1 + 8},150 L${x2 - 16},150"/><path class="head" d="M${x2 - 18},138 L${x2 - 4},150 L${x2 - 18},162z"/><circle class="coin" r="7" style="offset-path:path('M${x1 + 8},150 L${x2 - 10},150')"/><text class="amt" x="${(x1 + x2) / 2}" y="124">${text}</text></g>`;
  const shares = (toX, text) =>
    `<g class="sh f3"><path class="thin" pathLength="1" d="M675,108 C675,30 ${toX},30 ${toX},104"/><path class="head" d="M${toX - 7},94 L${toX},108 L${toX + 7},94z"/><text class="cap" x="${(675 + toX) / 2}" y="34">${text}</text></g>`;
  const family = station(675, 150, 84, "", "home", t("fFamily"), t("fFamilySub"));
  let s = "";
  if (o === "ni") {
    s += box(85, 150, 160, 84, "fs gapbox", `<rect class="bx" width="160" height="84" rx="${L.r}"/><g class="ic gi" transform="translate(12,30)">${IC.question}</g><foreignObject x="42" y="0" width="114" height="84"><div class="lb"><b>${t("fGap1")}<br>${t("fGap2")}<br>${t("fGap3")}</b></div></foreignObject>`);
    s += station(380, 150, 84, "", "users", t("fBuyers"), t("fBuyersSub")) + family;
    s += stream(1, 165, 300, t("fWhole"), "gap") + stream(2, 460, 595, t("fPrice"), "gap") + shares(380, t("fSharesStay"));
  } else {
    const viaCo = o !== "cross";
    s += station(85, 150, 84, "", "shield", t("fInsurer")) + station(380, 150, 84, "", viaCo ? "building" : "person", t(viaCo ? "fCo" : "fStay"), viaCo ? "" : t("fStaySub")) + family;
    s += stream(1, 165, 300, amt) + stream(2, 460, 595, t(o === "hyb" ? "fPart" : "fPrice"));
    if (o === "hyb") {
      s += station(380, 286, 60, "", "person", t("fStay"), t("fStaySub"));
      s += `<g class="sm f2 alt"><path class="band" pathLength="1" d="M464,286 C590,286 675,272 675,208"/><path class="head" d="M663,210 L675,196 L687,210z"/><text class="amt" x="600" y="316">${t("fOther")}</text></g>`;
    }
    s += shares(380, t(o === "red" ? "fSharesCo" : o === "cross" ? "fSharesStay" : "fSharesBoth"));
  }
  return `<svg class="fl${state.play ? " play" : ""}" viewBox="0 0 760 ${o === "hyb" ? 330 : 210}" role="img" aria-label="${t(OPTION_NAME[o])}">${s}</svg>`;
}

// ---------- the screens ----------

const stepOf = (v) => (v === "home" ? 0 : Number(v[1]));
const head = (eyebrow, h1, lead, back) => `<div class="story-head">${back ? `<button class="backlink" data-act="prev">${ic("arrowL", 18)}<span>${t("back")}</span></button>` : ""}<p class="eyebrow">${eyebrow}</p><h1>${h1}</h1>${lead ? `<p class="lead">${lead}</p>` : ""}</div>`;
const counters = (list) => `<ul class="counters">${list.map(([n, l, cls]) => `<li class="${cls || ""}"><b>${n}</b><span>${l}</span></li>`).join("")}</ul>`;

function home() {
  const card = (i, icon, status, cls, step) => `<li class="case"><button data-act="${i === 1 ? "openCase" : "noop"}"><span class="cic">${ic(icon, 28)}</span><span class="cbody"><b>${t("c" + i)}</b><small>${t("c" + i + "m")}</small><span class="dots" aria-hidden="true">${[1, 2, 3, 4].map((k) => `<i class="${k <= step ? "on" : ""}"></i>`).join("")}</span></span><span class="status ${cls}">${t(status)}</span></button></li>`;
  return `<section class="home">
    <div class="home-head"><h1>${t("homeH")}</h1><p class="month work-only">${t("homeMonth")}</p></div>
    <button class="newcase" data-act="new"><span class="nic">${ic("plus", 32)}</span><span><b>${t("homeNew")}</b><small>${t("homeNewSub")}</small></span>${ic("arrowR", 28)}</button>
    <div class="home-list"><h2>${t("homeRecent")} <span class="sampletag">${t("sample")}</span></h2>
      <ul class="cases">${card(1, "users", "stWork", "work", 3)}${card(2, "key", "stOn", "on", 4)}${card(3, "coins", "stClosed", "closed", 2)}</ul></div>
    <div class="home-tools">
      <button class="tool" data-act="noop"><span class="tic">${ic("chat", 28)}</span><span><b>${t("homeAsk")}</b><small>${t("homeAskSub")}</small></span></button>
      <button class="tool" data-act="noop"><span class="tic">${ic("calc", 28)}</span><span><b>${t("homeCalc")}</b><small>${t("homeCalcSub")}</small></span></button>
      <button class="tool lib work-only" data-act="noop"><span class="tic">${ic("book", 28)}</span><span><b>${t("homeLib")}</b><small class="need">${ic("bell", 16)}${t("homeNeed")}</small></span></button>
    </div>
  </section>`;
}

function s1() {
  const stage = `<section class="stage"><div class="sheetbox">${diagram()}${legend()}<button class="editbtn work-only" data-act="topic">${ic("pencil", 18)}<span>${t("edit")}</span></button></div></section>`;
  if (state.qid === null) {
    const tile = (id, icon, on) => `<button class="tile${on ? "" : " off"}" ${on ? 'data-act="topic"' : "disabled"}><span class="tlic">${ic(icon, 36)}</span><b>${t(id)}</b><small>${t(id + "Sub")}</small>${on ? "" : `<em>${t("notHere")}</em>`}</button>`;
    return `<section class="story">${head("1 · " + t("s1"), t("topicH"), t("topicLead"))}<div class="story-body"><div class="tiles">${tile("tPartners", "users", true)}${tile("tKey", "key")}${tile("tSurplus", "coins")}${tile("tEstate", "home")}</div></div></section>${stage}`;
  }
  if (state.qid === "done") {
    const sts = [state.a.split === "equal" ? "ok" : "gap", { recent: "ok", old: "stale" }[state.a.agreement] || "gap", derive().insured ? "ok" : "gap", { recent: "ok", old: "stale" }[state.a.value] || "gap"];
    const ok = 1 + sts.filter((x) => x === "ok").length, gap = sts.length - (ok - 1);
    return `<section class="story">${head("1 · " + t("s1"), t("doneH"), t("doneLead", { ok, gap }), true)}<div class="story-body">${counters([[ok, t("legendOk"), "c-ok"], [gap, t("legendGap") + " / " + t("legendStale"), "c-gap"]])}<button class="primary big" data-act="next"><span>${t("doneCta")}</span>${ic("arrowR", 24)}</button></div></section>${stage}`;
  }
  const qs = visibleQs(), i = qs.findIndex((q) => q.id === state.qid), q = qs[i];
  const answers = q.opts.map((o, k) => {
    const text = q.id === "amount" && typeof o === "number" ? money(o) : t(`a.${q.id}.${o}`);
    return `<button class="answer${state.a[q.id] === o ? " is-on" : ""}${o === "unsure" || o === "never" ? " unsure" : ""}" data-act="ans" data-arg="${o}"><span class="aic">${ic(q.icons[k], 28)}</span><span class="atx">${text}</span><span class="akey" aria-hidden="true">${"ABCD"[k]}</span></button>`;
  }).join("");
  return `<section class="story">${head(`${t("qN")} ${i + 1}`, t("q." + q.id), "", true)}<div class="story-body"><div class="answers">${answers}</div><p class="why"><b>${t("why")}</b> ${t("w." + q.id)}</p></div></section>${stage}`;
}

const whoLine = (icon, key) => `<span class="who">${ic(icon, 20)}<span>${t("who")}: <b>${t(key)}</b></span></span>`;
const ruleChip = (id) => `<button class="chip" data-act="rule" data-arg="${id}">${ic("book", 18)}<span>${t("ruleChip")}</span></button>`;

function problem(id, i) {
  const d = derive(), amt = d.amount ? money(d.amount) : "?";
  const bars = (rows) => `<div class="bars">${rows.map(([l, w, v, cls]) => `<div class="brow ${cls || ""}"><span class="bl">${l}</span><div class="bt"><i style="width:${w}%"></i></div><b class="bv">${v}</b></div>`).join("")}</div>`;
  const parts = {
    price: () => [t("pPriceT"), t(!d.amount ? "pPriceB3" : state.a.value === "old" ? "pPriceB" : "pPriceB2", { amt }),
      bars([[t("barIns"), d.amount ? 58 : 0, amt, d.amount ? "" : "unknown"], [t("barPrice"), 92, `? <small>${t("barUnknown")}</small>`, "unknown"]]),
      whoLine("calc", "whoValue")],
    allow: () => [t("pAllowT"), t("pAllowB"),
      `<ul class="unknowns">${[1, 2, 3].map((k) => `<li>${ic("question", 22)}<span>${t("pAllow" + k)}</span></li>`).join("")}</ul>`,
      whoLine("scale", "whoLaw") + ruleChip("solvency")],
    cda: () => [t("pCdaT"), t("pCdaB", { amt, cda: money(d.amount - POLICY_ACB) }),
      `<div class="split"><div class="seg a"><b>${money(d.amount - POLICY_ACB)}</b><span>${t("barCda")}</span></div><div class="seg b" aria-hidden="true"></div></div><p class="segnote"><b>${money(POLICY_ACB)}</b> ${t("barAcb")}</p>`,
      whoLine("calc", "whoCpa") + ruleChip("cda") + `<span class="chip calc work-only">${ic("calc", 18)}<span>${t("calcChip")}</span></span>`],
    agr: () => [t(state.a.agreement === "no" ? "pAgrT" : "pAgrT2"), t("pAgrB"), `<div class="bigmissing">${ic("doc", 56)}<b>?</b></div>`, whoLine("scale", "whoLaw")],
    money: () => [t("pMoneyT"), t("pMoneyB"),
      bars([[t("barReady"), 0, money(0), "zero"], [t("barPrice"), 92, `? <small>${t("barUnknown")}</small>`, "unknown"]]), whoLine("person", "whoMe")],
  }[id]();
  return `<article class="pcard p-${id}" style="--i:${i}"><div class="pnum" aria-hidden="true">${i + 1}</div><h3>${parts[0]}</h3><p>${parts[1]}</p><div class="pvis">${parts[2]}</div><div class="pmeta">${parts[3]}</div></article>`;
}

function s2() {
  const d = derive(), n = d.problems.length;
  return `<section class="story">${head("2 · " + t("s2"), t("h2n" + n), n ? "" : t("h2lead0"))}<div class="story-body">${counters([[n, t("cProblems"), "c-gap"], [d.open.length, t("cQuestions")], [d.specialists.length, t("cSpecialists")]])}</div></section>
    <section class="stage"><div class="pcards">${d.problems.map(problem).join("")}</div></section>`;
}

const ready = (o, d) => (o === "ni" ? money(0) : d.amount ? money(d.amount) : "?");
const optionIcon = { ni: "shieldOff", red: "building", cross: "users", hyb: "mix" };
const roles = (o) => `<span class="roles">${REVIEWS[o].map((r) => `<span class="role">${t(r)}</span>`).join("")}</span>`;

function s3() {
  const d = derive(), o = state.opt || d.plan || "ni";
  const cards = OPTIONS.map((id) => `<button class="opt${id === o ? " is-on" : ""}" role="tab" aria-selected="${id === o}" data-act="opt" data-arg="${id}"><span class="oic">${ic(optionIcon[id], 30)}</span><b>${t(OPTION_NAME[id])}</b><span class="oready"><small>${t("ready")}</small><strong>${ready(id, d)}</strong></span>${id === d.plan ? `<em class="plan">${t("today")}</em>` : ""}</button>`).join("");
  const row = (k) => `<tr><th scope="row">${t(k)}</th>${OPTIONS.map((id) => `<td class="${id === o ? "is-on" : ""}">${k === "r4" ? roles(id) : t(id + "." + k)}</td>`).join("")}</tr>`;
  return `<section class="story">${head("3 · " + t("s3"), t("h3"), "")}<div class="story-body"><p class="norec">${ic("clock", 22)}<span>${t("noRec", { q: d.open.length, r: d.specialists.length })}</span></p></div></section>
    <section class="stage"><div class="opts" role="tablist">${cards}</div>
      <div class="odetail"><p class="how">${t(o + ".how")}</p><div class="flowwrap">${flow(o)}</div><div class="oafter"><p class="after">${t(o + ".after")}</p><button class="replay" data-act="replay">${ic("replay", 18)}<span>${t("replay")}</span></button></div></div>
      <div class="gridwrap"><h3>${t("allFour")}</h3><div class="gridscroll"><table class="grid"><thead><tr><td></td>${OPTIONS.map((id) => `<th scope="col" class="${id === o ? "is-on" : ""}">${t(OPTION_NAME[id])}</th>`).join("")}</tr></thead><tbody><tr class="readyrow"><th scope="row">${t("ready")}</th>${OPTIONS.map((id) => `<td class="${id === o ? "is-on" : ""}"><strong>${ready(id, d)}</strong></td>`).join("")}</tr>${["r1", "r2", "r3", "r4"].map(row).join("")}</tbody></table></div></div>
    </section>`;
}

// Who does what, from what is open.
function tasks() {
  const a = state.a, d = derive(), has = (k) => d.open.includes(k);
  return [
    ["colYou", "person", [a.insurance === "company" && "tPapers", a.insurance === "company" && "tFin", a.agreement === "unsure" && "tFindAgr", has("split") && "tSplit"]],
    ["colCpa", "calc", [has("value") && "tValue", has("account") && "tCda", has("cost") && "tAcb", a.insurance === "company" && "tTax"]],
    ["colLaw", "scale", [a.agreement === "no" || a.agreement === "unsure" ? "tDraft" : a.insurance === "company" && "tRead"]],
    ["colMe", "shield", [d.insured && d.amount && a.insurance === "company" && "tPolAcb", !d.insured && "tQuote", "tReturn"]],
  ].map(([col, icon, list]) => [col, icon, list.filter(Boolean)]).filter(([, , list]) => list.length);
}

function s4() {
  const cols = tasks().map(([col, icon, list], i) => `<section class="col" style="--i:${i}"><div class="colhead"><span class="colic">${ic(icon, 30)}</span><h3>${t(col)}</h3><span class="coln">${list.length}</span></div><ul>${list.map((k) => `<li>${ic("square", 22)}<span>${t(k)}</span></li>`).join("")}</ul></section>`).join("");
  const page = (kind, title, sub) => `<button class="page" data-act="sheet" data-arg="${kind}"><span class="pgic">${ic("doc", 30)}</span><span><b>${t(title)}</b><small>${t(sub)}</small></span>${ic("arrowR", 22)}</button>`;
  return `<section class="story">${head("4 · " + t("s4"), t("h4"), t("lead4"))}</section>
    <section class="stage"><div class="cols">${cols}</div><div class="pages"><h3>${t("pages")}</h3><div class="pagerow">${page("you", "pgYou", "pgYouSub")}${page("cpa", "pgCpa", "pgCpaSub")}</div></div></section>`;
}

const VIEWS = { home, s1, s2, s3, s4 };

// ---------- one tap deeper: the rule, and the pages to take away ----------

function ruleDrawer() {
  const rules = RULES[state.rule].map((r, i) => {
    const id = state.rule + i;
    return `<article class="rule"><p class="rsrc"><b>${r.source}</b><span>${r.pin}</span></p><p class="rclaim" lang="en">${r.claim}</p>
      <div class="marks"><span class="mark src">${ic("check", 16)}${t("fromSource")}</span><span class="mark ${r.inForce ? "force" : "guid"}">${t(r.inForce ? "inForce" : "guidance")}</span><span class="mark spec work-only">${t("specNo")}</span></div>
      <blockquote lang="en"><span>${t("quoteL")}</span>${r.quote}</blockquote>
      <button class="readbtn work-only${state.read[id] ? " is-on" : ""}" data-act="read" data-arg="${id}">${ic(state.read[id] ? "check" : "eye", 18)}<span>${t(state.read[id] ? "readDone" : "readIt")}</span></button></article>`;
  }).join("");
  return `<div class="scrim" data-act="closeRule"></div><aside class="drawer" role="dialog" aria-modal="true" aria-label="${t("ruleH")}"><button class="x" data-act="closeRule" aria-label="${t("close")}">${ic("close", 22)}</button><h2>${t("ruleH")}</h2>${t("ruleNote") ? `<p class="note">${t("ruleNote")}</p>` : ""}${rules}</aside>`;
}

function sheet() {
  const d = derive(), cpa = state.sheet === "cpa", lang = state.lang;
  if (cpa) state.lang = "en"; // the accountant's page is dry and in the language of the law
  const body = cpa
    ? `<h1>${t("cpaH")}</h1><p class="plead">${t("cpaLead")}</p>
       <h2>Questions</h2><ol>${tasks().filter(([col]) => col === "colCpa").flatMap(([, , list]) => list).map((k) => `<li>${t(k)}</li>`).join("") || "<li>None from this review.</li>"}</ol>
       <h2>What the review rests on</h2>${(d.problems.includes("cda") ? RULES.cda : []).concat(d.problems.includes("allow") ? RULES.solvency : []).map((r) => `<p class="pr"><b>${r.source}, ${r.pin}.</b> ${r.claim}</p>`).join("") || "<p>No rule of law was shown in this review.</p>"}`
    : `<h1>${t("sumH")}</h1><div class="pdg">${diagram()}</div>
       <h2>${t("sumProblems")}</h2><ol>${d.problems.map((p) => `<li>${t({ price: "pPriceT", allow: "pAllowT", cda: "pCdaT", agr: state.a.agreement === "no" ? "pAgrT" : "pAgrT2", money: "pMoneyT" }[p])}</li>`).join("")}</ol>
       <h2>${t("sumOptions")}</h2><table class="pt"><tbody>${OPTIONS.map((o) => `<tr><th scope="row">${t(OPTION_NAME[o])}${o === d.plan ? ` <em>${t("today")}</em>` : ""}</th><td>${t("ready")}: <b>${ready(o, d)}</b></td></tr>`).join("")}</tbody></table>
       <h2>${t("sumNext")}</h2><div class="pnext">${tasks().map(([col, , list]) => `<div><b>${t(col)}</b><ul>${list.map((k) => `<li>${t(k)}</li>`).join("")}</ul></div>`).join("")}</div>`;
  const out = `<div class="scrim deep" data-act="closeSheet"></div><div class="sheetwrap" role="dialog" aria-modal="true" aria-label="${t(cpa ? "pgCpa" : "pgYou")}"><div class="sheetbar"><span>${S[lang].printNote}</span><button class="x" data-act="closeSheet" aria-label="${S[lang].close}">${ic("close", 22)}</button></div><article class="paper${cpa ? " cpa" : ""}" lang="${state.lang}">${body}<p class="pfoot">${t("prelim")}</p></article></div>`;
  state.lang = lang;
  return out;
}

// ---------- the frame around a screen ----------

function bar(homeView) {
  const now = stepOf(state.view);
  const steps = homeView ? "" : `<nav class="steps" aria-label="Steps">${[1, 2, 3, 4].map((k) => `<button class="step ${k === now ? "is-now" : k < now ? "is-done" : ""}" data-act="go" data-arg="s${k}" ${k <= state.reached ? "" : "disabled"} ${k === now ? 'aria-current="step"' : ""}><i><span class="sn">${k}</span>${k < now ? ic("check", 16) : ""}</i><b>${t("s" + k)}</b></button>`).join("")}</nav>`;
  return `<header class="bar"><button class="brand" data-act="home" aria-label="${t("homeH")}"><span class="logo" aria-hidden="true"></span><span>${t("brand")}</span></button>${steps}
    <div class="tools"><span class="costchip work-only">${homeView ? "" : t("cost")}</span>
      <button class="tool-btn lang" data-act="lang" aria-label="Language">${state.lang === "en" ? "RU" : "EN"}</button>
      <button class="tool-btn present${state.present ? " is-on" : ""}" data-act="present" aria-pressed="${state.present}">${ic("eye", 20)}<span>${t(state.present ? "present" : "presentOff")}</span></button></div></header>`;
}

function foot() {
  const v = state.view, last = v === "s4", inInterview = v === "s1" && state.qid !== "done";
  const nextLabel = v === "s1" ? (state.qid === "done" ? "s2" : null) : { s2: "s3", s3: "s4" }[v];
  return `<footer class="foot"><p class="prelim">${t("prelim")}</p><div class="navbtns"><button class="ghost" data-act="prev">${ic("arrowL", 20)}<span>${t("back")}</span></button>${nextLabel ? `<button class="primary" data-act="next"><span>${t(nextLabel)}</span>${ic("arrowR", 20)}</button>` : ""}${last ? `<button class="primary" data-act="home"><span>${t("homeH")}</span>${ic("arrowR", 20)}</button>` : ""}${inInterview ? "" : ""}</div></footer>`;
}

// The title block of a drawing sheet: look 2 shows it, the others hide it.
function titleBlock() {
  const ru = state.lang === "ru", now = stepOf(state.view);
  const cell = (k, v) => `<div><small>${k}</small><b>${v}</b></div>`;
  return `<aside class="titleblock" aria-hidden="true">${cell(ru ? "ПРОЕКТ" : "PROJECT", t("co"))}${cell(ru ? "ЛИСТ" : "SHEET", now ? `A${now} / A4` : "A0")}${cell(ru ? "НАЗВАНИЕ" : "TITLE", now ? t("s" + now) : t("homeH"))}<div class="stamp">${ru ? "ПРЕДВАРИТЕЛЬНО · НЕ СОВЕТ" : "PRELIMINARY · NOT ADVICE"}</div></aside>`;
}

const LOOK_NAMES = { 1: "Right Way", 2: "Чертёж", 3: "Указатели" };
const proto = () => `<div class="proto"><b>Образцы</b><div class="pl" role="group" aria-label="Вид">${[1, 2, 3].map((n) => `<button data-act="look" data-arg="${n}" class="${state.look === n ? "is-on" : ""}" aria-pressed="${state.look === n}">${n} · ${LOOK_NAMES[n]}</button>`).join("")}</div><button class="pex" data-act="example">Заполнить примером</button><span class="hint">Вид можно менять в любой момент: место в кейсе сохраняется.</span></div>`;

function render() {
  const v = state.view, key = v === "s1" ? (state.qid === null ? "s1t" : state.qid === "done" ? "s1d" : "s1q") : v;
  document.getElementById("root").innerHTML = (state.present ? "" : proto()) +
    `<div class="app L${state.look}${state.present ? " presenting" : ""}" data-view="${key}" data-step="${stepOf(v)}" lang="${state.lang}">${bar(v === "home")}<main class="view v-${key}${state.enter ? " enter" : ""}">${VIEWS[v]()}</main>${titleBlock()}${v === "home" ? "" : foot()}${state.rule ? ruleDrawer() : ""}${state.sheet ? sheet() : ""}</div>`;
  document.documentElement.dataset.look = state.look;
  if (state.enter) window.scrollTo(0, 0);
  if (state.rule || state.sheet) { const x = document.querySelector(".drawer .x, .sheetwrap .x"); if (x) x.focus(); }
  state.fresh = null; state.play = false; state.enter = false;
}

function goView(v) { state.view = v; state.enter = true; state.reached = Math.max(state.reached, stepOf(v)); if (v === "s3") { state.opt = state.opt || derive().plan || "ni"; state.play = true; } }

const ACTIONS = {
  noop() {},
  look(n) { state.look = Number(n); try { localStorage.setItem("look", n); } catch (e) { /* the page works without it */ } try { history.replaceState(null, "", "#look-" + n); } catch (e) { location.hash = "look-" + n; } },
  lang() { state.lang = state.lang === "en" ? "ru" : "en"; },
  present() { state.present = !state.present; },
  home() { state.view = "home"; state.enter = true; },
  new() { state.a = {}; state.opt = null; state.reached = 1; state.qid = null; goView("s1"); },
  topic() { state.qid = "owners"; goView("s1"); },
  ans(arg) {
    const q = QS.find((x) => x.id === state.qid);
    state.a[q.id] = q.id === "amount" && /^\d+$/.test(arg) ? Number(arg) : arg;
    if (q.id === "insurance" && !derive().insured) delete state.a.amount;
    state.fresh = q.id; state.opt = null; state.reached = 1;
    const qs = visibleQs(), next = qs[qs.findIndex((x) => x.id === q.id) + 1];
    state.qid = next ? next.id : "done"; state.enter = true;
  },
  prev() {
    const v = state.view;
    if (v === "s1") {
      const qs = visibleQs();
      if (state.qid === null) return ACTIONS.home();
      if (state.qid === "done") state.qid = qs[qs.length - 1].id;
      else { const i = qs.findIndex((x) => x.id === state.qid); state.qid = i > 0 ? qs[i - 1].id : null; }
      state.enter = true;
    } else if (v === "s2") { state.qid = "done"; goView("s1"); } else goView("s" + (stepOf(v) - 1));
  },
  next() { goView("s" + (stepOf(state.view) + 1)); },
  go(v) { if (v === "s1") state.qid = Object.keys(state.a).length ? "done" : null; goView(v); },
  opt(id) { state.opt = id; state.play = true; },
  replay() { state.play = true; },
  rule(id) { state.rule = id; }, closeRule() { state.rule = null; },
  read(id) { state.read[id] = !state.read[id]; },
  sheet(kind) { state.sheet = kind; }, closeSheet() { state.sheet = null; },
  example() { state.a = { ...EXAMPLE }; state.fresh = null; state.opt = null; state.reached = 4; if (state.view === "home" || state.view === "s1") { state.qid = "done"; goView("s1"); } },
  openCase() { state.a = { ...EXAMPLE }; state.opt = null; state.reached = 4; state.qid = "done"; goView("s3"); },
};

document.addEventListener("click", (e) => {
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  ACTIONS[el.dataset.act](el.dataset.arg);
  render();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && (state.rule || state.sheet)) { state.rule = null; state.sheet = null; render(); return; }
  // In the interview a letter picks the answer beside it, so that whoever leads the meeting need not aim.
  if (e.metaKey || e.ctrlKey || e.altKey || state.rule || state.sheet) return;
  // The arrows turn the steps, as in a slide show.
  const turn = { ArrowRight: ".foot .primary", ArrowLeft: ".foot .ghost" }[e.key];
  if (turn && !/^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName)) { const b = document.querySelector(turn); if (b) b.click(); return; }
  if (state.view !== "s1") return;
  const pick = document.querySelectorAll(".answer")["abcd".indexOf(e.key.toLowerCase())];
  if (pick) pick.click();
});

function start() {
  let look = null;
  const m = /^#look-([123])$/.exec(location.hash);
  if (m) look = m[1]; else try { look = localStorage.getItem("look"); } catch (e) { /* no storage: the first look */ }
  if (look) state.look = Number(look);
  render();
}
window.addEventListener("hashchange", () => { const m = /^#look-([123])$/.exec(location.hash); if (m && Number(m[1]) !== state.look) { state.look = Number(m[1]); render(); } });
start();
