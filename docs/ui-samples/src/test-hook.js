// Only in the local preview: put the sample into a state named in the address, so that a screen can be shot.
(function () {
  const p = new URLSearchParams(location.search);
  if (!p.toString()) return;
  if (p.get("look")) state.look = Number(p.get("look"));
  if (p.get("lang")) state.lang = p.get("lang");
  if (p.get("present")) state.present = true;
  if (p.get("a")) state.a = JSON.parse(p.get("a"));
  if (p.get("ex")) state.a = { ...EXAMPLE };
  if (p.get("view")) { state.view = p.get("view"); state.reached = 4; }
  state.qid = p.get("q") === "topic" ? null : p.get("q") || (state.view === "s1" ? "done" : null);
  if (p.get("opt")) state.opt = p.get("opt");
  if (p.get("rule")) state.rule = p.get("rule");
  if (p.get("sheet")) state.sheet = p.get("sheet");
  if (p.get("fresh")) state.fresh = p.get("fresh");
  state.enter = false;
  render();
  // What a shot cannot show: anything wider than the window, and text cut off inside the drawings.
  requestAnimationFrame(() => {
    const wide = [...document.querySelectorAll(".app *")].filter((el) => el.getBoundingClientRect().right > innerWidth + 1 && !el.closest(".flowwrap, .gridscroll, svg")).slice(0, 5).map((el) => el.className || el.tagName);
    const cut = [...document.querySelectorAll(".lb")].filter((el) => el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1).map((el) => el.textContent.slice(0, 40));
    document.body.dataset.check = JSON.stringify({ scrollW: document.documentElement.scrollWidth, innerW: innerWidth, wide, cut });
  });
})();
