import { cache } from "react";
import { cookies } from "next/headers";
import { KEPT, viewOf } from "@/lib/shell";
import { WORDS } from "@/lib/words";

// How the page being drawn is shown: its language, and whether a client is looking. The layout, the header and
// the page all ask; the cookies are read once for a request.
export const view = cache(async () => {
  const jar = await cookies();
  return viewOf({ lang: jar.get(KEPT.lang)?.value, present: jar.get(KEPT.present)?.value });
});

// The words of the plain layer in the language of the page being drawn.
export const words = async () => WORDS[(await view()).lang];
