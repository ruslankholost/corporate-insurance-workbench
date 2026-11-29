"use client";

import { useEffect, useRef } from "react";
import { field } from "@/app/field";

// The fields that describe a claim, for any form that saves one. The lists come from the server, as pairs of
// code and wording.
export function ClaimFields({ types, topics, chosen = [], asOf }: { types: [string, string][]; topics: [string, string][]; chosen?: string[]; asOf: string }) {
  const group = useRef<HTMLFieldSetElement>(null);
  // A claim belongs to at least one topic, and a group of checkboxes cannot be "required" as a whole. So the
  // first box is told whether one is ticked just before the browser checks the form: on the click that sends
  // it, which is also what the Enter key produces. The ticks are read off the page at that moment, so boxes the
  // browser ticked by itself (coming back to the page) count too.
  useEffect(() => {
    const form = group.current?.form;
    if (!form) return;
    const check = () => {
      const boxes = [...form.querySelectorAll<HTMLInputElement>('input[name="topics"]')];
      boxes[0]?.setCustomValidity(boxes.some((box) => box.checked) ? "" : "Choose at least one topic");
    };
    form.addEventListener("click", check, true);
    return () => form.removeEventListener("click", check, true);
  }, []);

  return (
    <>
      <label className="flex flex-col gap-1 text-sm">
        <span className="text-muted">Statement: one sentence that can be checked against the text</span>
        <textarea name="statement" required maxLength={2000} rows={3} className={field} />
      </label>
      <div className="grid grid-cols-2 gap-3">
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          <span className="text-muted">Type</span>
          <select name="type" required defaultValue="" className={field}>
            <option value="" disabled>Choose</option>
            {types.map(([code, text]) => <option key={code} value={code}>{text}</option>)}
          </select>
        </label>
        <label className="flex min-w-0 flex-col gap-1 text-sm">
          <span className="text-muted">Valid as of</span>
          <input type="date" name="asOf" required defaultValue={asOf} className={field} />
        </label>
      </div>
      <fieldset ref={group}>
        <legend className="text-sm text-muted">Topics</legend>
        <div className="mt-1 grid grid-cols-2 gap-x-4 gap-y-1 sm:grid-cols-3">
          {topics.map(([code, text]) => (
            <label key={code} className="flex items-center gap-2 py-1 text-sm">
              <input type="checkbox" name="topics" value={code} defaultChecked={chosen.includes(code)} className="size-4" />
              {text}
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}
