import { cache } from "react";
import { db } from "@/lib/db";
import { firmName } from "@/lib/firm";
import type { Words } from "@/lib/words";
import { words } from "./view";

// The name of the firm for the page being drawn. The header and the browser tab both ask; the database is asked once.
export const shownFirm = cache(() => firmName(db()));

// The words on the browser tab of a signed-in page: what the page is, then the firm. A screen of the plain layer
// names itself in the language of the page.
export const titled = (page: string | ((t: Words) => string)) => async () => ({ title: `${typeof page === "string" ? page : page(await words())} · ${await shownFirm()}` });
