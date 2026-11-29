import { Glyph, type IconName } from "@/app/icons";
import type { Drawing, Part, State } from "@/lib/drawing";
import { fill, type Words } from "@/lib/words";

// The drawing of who owns what, as look 1 of the samples draws it (docs/ui-samples). There are two sheets with
// the same things on them. The wide one is the sample's: the agreement on top, the owners under it, the company
// under them with each owner's share on the line between, the policies of the company hanging under it, an
// owner's own policies beside the owner, the price of the shares beside the company. On a phone that sheet
// would be too small to read, so a narrow, upright one is drawn there: the same order from top to bottom, and
// everything that hangs on the company in one column under it, each policy saying in words who holds it.
// A case about a key person marks the owner the business depends on with a key, and hangs what rests on that
// owner beside the company, where the price of the shares stands in a case about partners. A case about
// money left in the company hangs that money there, or under the holding company it sits in, which then
// stands beside the company.
// A screen shows one of the two by its width. Every place below is a place on its sheet.
// While a case is asked about, a thing no question was answered about yet is a faint, empty outline of where
// it will stand; before the first answer the whole sheet is such outlines, with room for two owners.
const WIDE = 760;
const NARROW = 340;
// On the wide sheet: where the owners stand, where each owner's line meets the company, and where the tags
// under the company hang, by how many there are.
const OWNERS = [[], [380], [170, 590], [125, 380, 635]];
const INTO = [[], [380], [300, 460], [310, 380, 450]];
const UNDER = [[], [380], [250, 510], [125, 380, 635]];
// The same on the narrow sheet, where the owners are a disc with a name under it.
const NARROW_OWNERS = [[], [170], [85, 255], [57, 170, 283]];
const NARROW_INTO = [[], [170], [110, 230], [90, 170, 250]];
// The row under the company on the wide sheet holds three policies. The rest are counted beside the drawing.
const ROW_HOLDS = 3;
// With two owners, a policy an owner holds stands beside that owner, and the row under the company is for the
// others. With one owner or three there is no room beside, so every policy is in the row and says in words who
// holds it.
const besideOwners = (d: Drawing) => (d.owners.length === 2 ? d.policies.filter((p) => p.heldBy === "OWNER") : []);
const inTheRow = (d: Drawing) => d.policies.filter((p) => !besideOwners(d).includes(p));
export const policiesLeftOut = (d: Drawing) => Math.max(0, inTheRow(d).length - ROW_HOLDS);
// A case with nobody to draw has no drawing.
export const nothingToDraw = (d: Drawing) => d.owners.length === 0 && d.company === "MISSING";
// The places a sheet has for owners: one for each owner, or two outlines before the first answer.
const seats = (d: Drawing) => d.owners.length || (d.company === "NOT_ASKED" ? 2 : 0);

// How a thing looks in each state: in place it is plain; missing it is dashed, in the colour of a gap; out of
// date it keeps its solid outline and takes that colour; not asked about yet it is a faint outline.
const FAINT = "stroke-band-line [stroke-dasharray:5_7]";
const BOX: Record<State, string> = { IN_PLACE: "fill-band-node stroke-band-line", MISSING: "fill-missing/10 stroke-missing [stroke-dasharray:8_6]", OUT_OF_DATE: "fill-band-node stroke-missing", NOT_ASKED: FAINT };
const LINE: Record<State, string> = { IN_PLACE: "stroke-band-line", MISSING: "stroke-missing [stroke-dasharray:8_6]", OUT_OF_DATE: "stroke-missing", NOT_ASKED: FAINT };
const INK: Record<State, string> = { IN_PLACE: "stroke-band-ink", MISSING: "stroke-missing", OUT_OF_DATE: "stroke-missing", NOT_ASKED: "stroke-band-line" };
// The line from an owner to the company. Whose shares were not asked about yet still owns the company: the
// line is drawn, and the figure comes with the answer.
const OWNS: Record<State, string> = { ...LINE, IN_PLACE: "stroke-band-ink", NOT_ASKED: "stroke-band-ink" };

// A thing that rests on the key person, as the plain layer names it.
const REST: Record<NonNullable<Drawing["key"]>["rests"]["things"][number], keyof Words> = { SALES: "restSales", SKILL: "restSkill", RUNNING: "restRunning", CREDIT: "restCredit", GUARANTEE: "restGuarantee" };

// The words of a thing: its name, and under it what is known of it.
function Label({ x, w, h, title, sub, size = "text-[16px]", state = "IN_PLACE" }: { x: number; w: number; h: number; title: string; sub?: string; size?: string; state?: State }) {
  return (
    <foreignObject x={x} y={0} width={w} height={h}>
      <div className="flex h-full flex-col justify-center gap-0.5 pr-1 leading-[1.15] text-band-ink">
        <b className={`${size} font-semibold`}>{title}</b>
        {sub && <span className={`text-[13.5px] ${state === "IN_PLACE" ? "text-band-muted" : "text-missing"}`}>{sub}</span>}
      </div>
    </foreignObject>
  );
}

// A tag: the agreement, a policy, the price of the shares. A tag that is missing carries a question mark, one
// out of date a clock; one not asked about yet is empty. `cx`, `cy`: its middle.
function Tag({ cx, cy, w = 210, state, icon, title, sub }: { cx: number; cy: number; w?: number; state: State; icon?: IconName; title?: string; sub?: string }) {
  return (
    <g transform={`translate(${cx - w / 2},${cy - 27})`}>
      <rect width={w} height={54} rx={12} strokeWidth={1.5} className={BOX[state]} />
      {state !== "NOT_ASKED" && icon && title && (
        <>
          <Glyph name={state === "MISSING" ? "question" : state === "OUT_OF_DATE" ? "clock" : icon} x={12} y={15} className={INK[state]} />
          <Label x={44} w={w - 50} h={54} title={title} sub={sub} state={state} />
        </>
      )}
    </g>
  );
}

const Line = ({ from, to, className, width = 1.5 }: { from: [number, number]; to: [number, number]; className: string; width?: number }) =>
  <line x1={from[0]} y1={from[1]} x2={to[0]} y2={to[1]} strokeWidth={width} className={className} />;

// The share an owner holds, standing on the line to the company: a figure, or a question mark when nobody gave
// one. Nothing when the owner holds the company another way, or was not asked yet. `cx`, `cy`: its middle.
function Share({ share, cx, cy, percent }: { share: Drawing["owners"][number]["share"]; cx: number; cy: number; percent: (share: number) => string }) {
  const missing = share.state === "MISSING";
  if (share.percent === null && !missing) return null;
  const figure = share.percent === null ? "?%" : percent(share.percent);
  const w = Math.max(62, figure.length * 10 + 24);
  return (
    <g transform={`translate(${cx - w / 2},${cy - 15})`}>
      <rect width={w} height={30} rx={15} strokeWidth={1.4} className={`fill-band ${missing ? "stroke-missing [stroke-dasharray:5_4]" : "stroke-band-ink"}`} />
      <text x={w / 2} y={21} textAnchor="middle" className={`text-[16px] font-bold ${missing ? "fill-missing" : "fill-band-ink"}`}>{figure}</text>
    </g>
  );
}

// The words both sheets write on the same things.
function wording(d: Drawing, t: Words, money: (amount: string) => string) {
  const n = d.owners.length;
  const year = d.agreement?.year ?? null;
  return {
    name: (i: number) => (i === 0 ? t.you : n === 2 ? t.partner : fill(t.partnerN, { n: i })),
    policyOn: (i: number) => (i === 0 ? t.policyYou : n === 2 ? t.policyPartner : fill(t.policyPartnerN, { n: i })),
    amount: (p: Drawing["policies"][number]) => (p.amount ? money(p.amount) : t.amountUnknown),
    // Who holds a policy, in words, for where a sheet has no room to say it by where the policy stands.
    holder: (p: Drawing["policies"][number]) => (p.heldBy === "COMPANY" ? t.heldByCompany : p.heldBy === "OWNERS" ? t.heldByOwners : p.holder === null ? null : p.holder === 0 ? t.heldByYou : n === 2 ? t.heldByPartner : fill(t.heldByPartnerN, { n: p.holder })),
    // An agreement whose age the client gave without a year is said to be recent or old in words.
    agreed: d.agreement && {
      RECENT: year === null ? t.agreementRecentSaid : fill(t.agreementRecent, { year }), OLD: year === null ? t.agreementOldSaid : fill(t.agreementOld, { year }),
      UNDATED: t.agreementUndated, NONE: t.agreementNone, UNSURE: t.agreementUnsure, NOT_ASKED: "",
    }[d.agreement.is],
    priced: d.price && (d.price.valued ? { RECENT: t.priceRecent, OLD: t.priceOld, NEVER: t.priceNever }[d.price.valued] : t.priceUnknown),
    money,
    // On whom a thing rests: the key person, as the sheet names its owners.
    restsOn: d.key && (d.key.on.length === 0 ? t.restsOnUnknown : d.key.on.length > 1 ? t.restsOnEach : d.key.on[0] === 0 ? t.restsOnYou : n === 2 ? t.restsOnPartner : fill(t.restsOnPartnerN, { n: d.key.on[0] })),
  };
}
type Sheet = { d: Drawing; t: Words; say: ReturnType<typeof wording>; percent: (share: number) => string; arrives: (part: Part) => string | undefined };
type Hung = { state: State; icon?: IconName; title?: string; sub?: string };

// The money a business does not need, as a tag: how much there is and, when nobody is sure, that the company
// it sits in is not known. An empty one while the amount is still to be asked about.
function spare({ d, t, say }: Pick<Sheet, "d" | "t" | "say">): Hung | null {
  if (!d.money) return null;
  const { where, sum, amount } = d.money;
  if (sum === "NOT_ASKED" && where !== "MISSING") return { state: "NOT_ASKED" };
  const said = [amount ? say.money(amount) : sum === "MISSING" ? t.amountUnknown : null, where === "MISSING" ? t.moneyWhereUnknown : null].filter(Boolean).join(" · ");
  return { state: where === "MISSING" || sum === "MISSING" ? "MISSING" : "IN_PLACE", icon: "coins", title: t.moneyLeft, sub: said };
}

// What rests on the key person, as tags: one for each thing; one that says nobody knows for what; and an
// empty one before anybody was asked.
function resting({ d, t, say }: Pick<Sheet, "d" | "t" | "say">): Hung[] {
  if (!d.key) return [];
  const { state, things } = d.key.rests;
  return [
    ...(state === "NOT_ASKED" && things.length === 0 ? [{ state }] : []),
    ...(state === "MISSING" ? [{ state, icon: "key" as const, title: t.roleKeyPerson, sub: t.restsUnknown }] : []),
    ...things.map((thing) => ({ state: "IN_PLACE" as const, icon: "key" as const, title: t[REST[thing]], sub: say.restsOn! })),
  ];
}
// The key on the owner the business depends on. `cx`, `cy`: its middle. `r`: how big it is.
function KeyMark({ cx, cy, r, label }: { cx: number; cy: number; r: number; label: string }) {
  const scale = (r * 1.3) / 24;
  return (
    <g>
      <title>{label}</title>
      <circle cx={cx} cy={cy} r={r} strokeWidth={2} className="fill-band-accent stroke-band" />
      <Glyph name="key" x={cx - 12 * scale} y={cy - 12 * scale} scale={scale} className="stroke-band" />
    </g>
  );
}

function WideSheet({ d, t, say, percent, arrives }: Sheet) {
  const n = seats(d);
  const [xs, into] = [OWNERS[n], INTO[n]];
  const under = inTheRow(d).slice(0, ROW_HOLDS);
  const own = besideOwners(d);
  // The policies one owner holds, as one tag beside that owner: the policy, or how many there are.
  const ownTag = (held: typeof own, cx: number, cy: number) =>
    held.length === 1 ? <Tag cx={cx} cy={cy} state="IN_PLACE" icon="shield" title={say.policyOn(held[0].on)} sub={say.amount(held[0])} /> : <Tag cx={cx} cy={cy} state="IN_PLACE" icon="shield" title={fill(t.ownPolicies, { n: held.length })} />;
  const beside = [{ held: own.filter((p) => p.holder === 0), from: 130, cx: 112 }, { held: own.filter((p) => p.holder === 1), from: 630, cx: 648 }].filter((side) => side.held.length > 0);
  // Not asked about yet: an empty tag under the company for each policy to come, which is one to an owner,
  // and in a case about a key person one to each owner the business depends on.
  const waiting = d.insurance === "NOT_ASKED" ? UNDER[d.key ? Math.max(1, d.key.on.length) : n] : [];
  // What rests on the key person stands beside the company: one tag in the middle of it, or two.
  const rests = resting({ d, t, say });
  const restAt = (i: number) => (rests.length === 1 ? 400 : 371 + i * 60);
  // The money a business does not need stands beside the company too, or under the holding company it sits in.
  const [moneyTag, inHolding] = [spare({ d, t, say }), d.money?.in === "HOLDING"];
  // The sheet is cut to what is on it: no agreement on top for one owner, nobody above a company with no
  // owner, no row under a company with no policy.
  const [top, bottom] = [d.agreement ? 0 : n > 0 ? 130 : 330, under.length + waiting.length > 0 ? 556 : inHolding ? 494 : 470];

  return (
    <svg viewBox={`0 ${top} ${WIDE} ${bottom - top}`} className="mx-auto block h-auto max-h-[max(340px,calc(100vh-330px))] w-full fill-none max-sm:hidden">
      {/* The agreement binds the owners: a thin line from it to each of them. */}
      {d.agreement && <g className={arrives("agreement")}>{xs.map((x) => <Line key={x} from={[380 + Math.sign(x - 380) * 70, 73]} to={[x, 150]} className={LINE[d.agreement!.state]} />)}</g>}
      {/* What each owner holds of the company: the share stands on the line. */}
      <g className={arrives("owners")}>{xs.map((x, i) => <Line key={x} from={[x, 214]} to={[into[i], 348]} width={2.5} className={d.owners[i] ? OWNS[d.owners[i].share.state] : FAINT} />)}</g>
      <g className={arrives("shares")}>{d.owners.map(({ share }, i) => <Share key={i} share={share} cx={(xs[i] + into[i]) / 2} cy={281} percent={percent} />)}</g>
      {d.agreement && <g className={arrives("agreement")}><Tag cx={380} cy={46} state={d.agreement.state} icon="doc" title={t.agreement} sub={say.agreed!} /></g>}

      <g className={arrives("owners")}>
        {xs.map((x, i) => {
          const here = i < d.owners.length;
          return (
            <g key={x} transform={`translate(${x - 105},150)`}>
              <rect width={210} height={64} rx={32} strokeWidth={1.5} className={here ? BOX.IN_PLACE : FAINT} />
              {here && <circle cx={32} cy={32} r={21} className={i === 0 ? "fill-band-accent" : "fill-band-avatar"} />}
              <Glyph name="person" x={20} y={20} className={!here ? INK.NOT_ASKED : i === 0 ? "stroke-band" : "stroke-band-ink"} />
              {here && <Label x={62} w={142} h={64} title={say.name(i)} size="text-[20px]" />}
            </g>
          );
        })}
        <g transform="translate(255,348)">
          <rect width={250} height={104} rx={16} strokeWidth={1.5} className={BOX[d.company]} />
          <Glyph name={d.company === "MISSING" ? "question" : "building"} x={20} y={28} scale={2} className={INK[d.company]} />
          {d.company !== "NOT_ASKED" && <Label x={84} w={160} h={104} title={t.company} sub={d.company === "MISSING" ? t.companyNone : t.companySub} size="text-[21px]" state={d.company} />}
        </g>
      </g>

      {/* The policies of the company hang under it; a policy an owner holds stands beside that owner. */}
      <g className={arrives("policies")}>
        {under.map((p, i) => {
          const x = UNDER[under.length][i];
          return (
            <g key={i}>
              {p.heldBy === "COMPANY" && <Line from={[Math.max(275, Math.min(485, x)), 452]} to={[x, 489]} className={LINE.IN_PLACE} />}
              <Tag cx={x} cy={516} w={230} state="IN_PLACE" icon="shield" title={say.policyOn(p.on)} sub={p.heldBy === "COMPANY" ? say.amount(p) : [say.amount(p), say.holder(p)].filter(Boolean).join(" · ")} />
            </g>
          );
        })}
        {beside.map(({ held, from, cx }) => (
          <g key={cx}>
            <Line from={[from, 214]} to={[cx, 305]} className={LINE.IN_PLACE} />
            {ownTag(held, cx, 332)}
          </g>
        ))}
        {d.insurance === "MISSING" && (
          <g>
            <Line from={[225, 400]} to={[255, 400]} className={LINE.MISSING} />
            <Tag cx={120} cy={400} state="MISSING" icon="shield" title={t.insuranceNone} sub={t.insuranceNoneSub} />
          </g>
        )}
      </g>
      {waiting.map((x) => <Tag key={x} cx={x} cy={516} w={230} state="NOT_ASKED" />)}
      {d.key && <g className={arrives("key")}>{d.key.on.map((i) => <KeyMark key={i} cx={xs[i] + 93} cy={156} r={14} label={t.keyPersonIs} />)}</g>}
      <g className={arrives("rests")}>
        {rests.map((tag, i) => (
          <g key={i}>
            <Line from={[505, restAt(i)]} to={[530, restAt(i)]} className={tag.state === "NOT_ASKED" ? FAINT : LINE[tag.state]} />
            <Tag cx={642} cy={restAt(i)} w={226} {...tag} />
          </g>
        ))}
      </g>
      {d.price && (
        <g className={arrives("price")}>
          <Line from={[505, 400]} to={[530, 400]} className={LINE[d.price.state]} />
          <Tag cx={640} cy={400} w={220} state={d.price.state} icon="tag" title={t.price} sub={say.priced!} />
        </g>
      )}
      {inHolding && (
        <g className={arrives("where")} transform="translate(528,348)">
          <rect width={226} height={74} rx={16} strokeWidth={1.5} className={BOX.IN_PLACE} />
          <Glyph name="bank" x={14} y={23} scale={1.2} className={INK.IN_PLACE} />
          <Label x={52} w={170} h={74} title={t.holdingCompany} sub={t.holdingSub} />
        </g>
      )}
      {moneyTag && (
        <g className={arrives("money")}>
          {inHolding
            ? <Line from={[641, 422]} to={[641, 433]} className={moneyTag.state === "NOT_ASKED" ? FAINT : LINE[moneyTag.state]} />
            : <Line from={[505, 400]} to={[528, 400]} className={moneyTag.state === "NOT_ASKED" ? FAINT : LINE[moneyTag.state]} />}
          <Tag cx={641} cy={inHolding ? 460 : 400} w={226} {...moneyTag} />
        </g>
      )}
    </svg>
  );
}

function NarrowSheet({ d, t, say, percent, arrives, always }: Sheet & { always?: boolean }) {
  const n = seats(d);
  const [xs, into] = [NARROW_OWNERS[n], NARROW_INTO[n]];
  // From the top: the agreement, the owners, the company, and under it one tag to a row.
  const owners = d.agreement ? 118 : 30;
  const company = n > 0 ? owners + 128 : 6;
  const moneyTag = spare({ d, t, say });
  const hung: ({ part: Part } & Hung)[] = [
    // The holding company the money sits in hangs under the company, and the money under it.
    ...(d.money?.in === "HOLDING" ? [{ part: "where" as const, state: "IN_PLACE" as const, icon: "bank" as const, title: t.holdingCompany, sub: t.holdingSub }] : []),
    ...(moneyTag ? [{ part: "money" as const, ...moneyTag }] : []),
    ...resting({ d, t, say }).map((tag) => ({ part: "rests" as const, ...tag })),
    ...d.policies.map((p) => ({ part: "policies" as const, state: "IN_PLACE" as const, icon: "shield" as const, title: say.policyOn(p.on), sub: [say.amount(p), say.holder(p)].filter(Boolean).join(" · ") })),
    ...(d.insurance === "MISSING" ? [{ part: "policies" as const, state: d.insurance, icon: "shield" as const, title: t.insuranceNone, sub: t.insuranceNoneSub }] : []),
    ...(d.insurance === "NOT_ASKED" ? [{ part: "policies" as const, state: d.insurance }] : []),
    ...(d.price ? [{ part: "price" as const, state: d.price.state, icon: "tag" as const, title: t.price, sub: say.priced! }] : []),
  ];
  const row = (i: number) => company + 84 + 37 + i * 64;

  return (
    <svg viewBox={`0 0 ${NARROW} ${company + 84 + hung.length * 64 + 6}`} className={`mx-auto block h-auto w-full max-w-[420px] fill-none ${always ? "" : "sm:hidden"}`}>
      {d.agreement && <g className={arrives("agreement")}>{xs.map((x) => <Line key={x} from={[x === 170 ? 170 : 170 + Math.sign(x - 170) * 60, 54]} to={[x, owners - 24]} className={LINE[d.agreement!.state]} />)}</g>}
      <g className={arrives("owners")}>{xs.map((x, i) => <Line key={x} from={[x, owners + 58]} to={[into[i], company]} width={2.5} className={d.owners[i] ? OWNS[d.owners[i].share.state] : FAINT} />)}</g>
      <g className={arrives("shares")}>{d.owners.map(({ share }, i) => <Share key={i} share={share} cx={(xs[i] + into[i]) / 2} cy={owners + 93} percent={percent} />)}</g>
      {d.agreement && <g className={arrives("agreement")}><Tag cx={170} cy={27} w={320} state={d.agreement.state} icon="doc" title={t.agreement} sub={say.agreed!} /></g>}

      <g className={arrives("owners")}>
        {xs.map((x, i) => {
          const here = i < d.owners.length;
          return (
            <g key={x}>
              <circle cx={x} cy={owners} r={24} strokeWidth={1.5} className={!here ? FAINT : i === 0 ? "fill-band-accent stroke-band-accent" : "fill-band-avatar stroke-band-line"} />
              <Glyph name="person" x={x - 12} y={owners - 12} className={!here ? INK.NOT_ASKED : i === 0 ? "stroke-band" : "stroke-band-ink"} />
              {here && (
                <foreignObject x={x - NARROW / n / 2 + 2} y={owners + 28} width={NARROW / n - 4} height={26}>
                  <div className={`text-center font-semibold leading-[1.5] text-band-ink ${n === 3 ? "text-[15px]" : "text-[17px]"}`}>{say.name(i)}</div>
                </foreignObject>
              )}
            </g>
          );
        })}
        {d.key && <g className={arrives("key")}>{d.key.on.map((i) => <KeyMark key={i} cx={xs[i] + 19} cy={owners - 18} r={11} label={t.keyPersonIs} />)}</g>}
        <g transform={`translate(20,${company})`}>
          <rect width={300} height={84} rx={16} strokeWidth={1.5} className={BOX[d.company]} />
          <Glyph name={d.company === "MISSING" ? "question" : "building"} x={18} y={23} scale={1.6} className={INK[d.company]} />
          {d.company !== "NOT_ASKED" && <Label x={70} w={224} h={84} title={t.company} sub={d.company === "MISSING" ? t.companyNone : t.companySub} size="text-[20px]" state={d.company} />}
        </g>
      </g>

      {/* What hangs on the company, each thing on a short thin line from the one above it. */}
      {hung.map(({ part, ...tag }, i) => (
        <g key={i} className={arrives(part)}>
          <Line from={[170, row(i) - 37]} to={[170, row(i) - 27]} className={tag.state === "NOT_ASKED" ? FAINT : LINE.IN_PLACE} />
          <Tag cx={170} cy={row(i)} w={320} {...tag} />
        </g>
      ))}
    </svg>
  );
}

// `fresh`: the part the answer just given added. It comes in with one short movement and then stays still;
// nothing moves for somebody who asked their machine for less motion (src/app/globals.css). `narrow`: the
// narrow sheet at every width, for a page that gives the drawing a column of its own.
export function OwnershipDrawing({ d, t, money, percent, fresh, narrow }: { d: Drawing; t: Words; money: (amount: string) => string; percent: (share: number) => string; fresh?: Part; narrow?: boolean }) {
  // Three equal owners hold a third each. The case stores two decimals, and one of the three carries the odd
  // hundredth; on the line it reads as the third it is.
  const share = (held: number) => (Math.abs(held * 3 - 100) < 0.05 ? "1/3" : percent(held));
  const sheet = { d, t, percent: share, say: wording(d, t, money), arrives: (part: Part) => (part === fresh ? "arrives" : undefined) };
  return narrow ? <NarrowSheet {...sheet} always /> : <><WideSheet {...sheet} /><NarrowSheet {...sheet} /></>;
}

// What a plain box, a dashed one and a coloured one mean.
export function Legend({ t }: { t: Words }) {
  const swatch = "h-3.5 w-[26px] rounded border-[1.5px]";
  return (
    <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1.5 text-sm text-band-muted">
      <li className="flex items-center gap-2"><i className={`${swatch} border-band-line bg-band-node`} />{t.legendInPlace}</li>
      <li className="flex items-center gap-2"><i className={`${swatch} border-dashed border-missing bg-missing/10`} />{t.legendMissing}</li>
      <li className="flex items-center gap-2"><i className={`${swatch} border-missing bg-band-node`} />{t.legendOutOfDate}</li>
    </ul>
  );
}
