import { pickTopic } from "@/app/cases/actions";
import { titled } from "@/app/firm";
import { Header } from "@/app/header";
import { Icon, type IconName } from "@/app/icons";
import { words } from "@/app/view";
import { askedAbout } from "@/lib/case-interview";
import { TOPICS, type Topic } from "@/lib/cases";
import { ownerOrLogin } from "@/lib/owner";
import type { Words } from "@/lib/words";

export const generateMetadata = titled((t) => t.homeNew);

// A topic as its tile shows it: its picture, its name and one line on what it is about.
const TILE: Record<Topic, { icon: IconName; name: keyof Words; sub: keyof Words }> = {
  PARTNERS: { icon: "users", name: "topicPartners", sub: "topicPartnersSub" },
  KEY_PERSON: { icon: "key", name: "topicKeyPerson", sub: "topicKeyPersonSub" },
  SURPLUS: { icon: "coins", name: "topicSurplus", sub: "topicSurplusSub" },
  ESTATE: { icon: "house", name: "topicEstate", sub: "topicEstateSub" },
};

// Where the New case button of the home screen leads: the four situations a case is started from. Picking one
// starts the case and opens its first question; nothing is typed. A topic whose questions are not written yet
// is shown as coming and cannot be picked. A client may be looking, so there is no tool on this screen.
export default async function NewCase() {
  await ownerOrLogin();
  const t = await words();
  return (
    <>
      <Header />
      <main className="mx-auto grid w-full max-w-[980px] gap-6 px-4 py-8">
        <div>
          <h1 className="text-4xl font-semibold leading-tight">{t.topicPick}</h1>
          <p className="mt-2 text-lg text-muted">{t.topicPickLead}</p>
        </div>
        <ul className="grid gap-3.5 sm:grid-cols-2">
          {(Object.keys(TOPICS) as Topic[]).map((topic) => {
            const { icon, name, sub } = TILE[topic];
            const live = askedAbout(topic) !== null;
            return (
              <li key={topic}>
                <form action={pickTopic.bind(null, topic)} className="h-full">
                  <button type="submit" disabled={!live} className="grid h-full min-h-[168px] w-full content-start gap-1.5 rounded-[20px] border-[1.5px] border-line bg-surface p-5 text-left enabled:hover:border-accent disabled:opacity-60">
                    <span className="mb-2 grid size-[60px] place-items-center rounded-2xl bg-selected text-accent"><Icon name={icon} size={34} /></span>
                    <b className="text-xl font-semibold leading-tight">{t[name]}</b>
                    <span className="text-[15px] text-muted">{t[sub]}</span>
                    {!live && <span className="mt-1 justify-self-start rounded-full border border-line px-2.5 py-0.5 text-[13px] font-medium text-muted">{t.coming}</span>}
                  </button>
                </form>
              </li>
            );
          })}
        </ul>
      </main>
    </>
  );
}
