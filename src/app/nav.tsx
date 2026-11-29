"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { Bar } from "@/lib/shell";
import { Icon } from "./icons";

// An item as wide as a finger. On a phone the items share one row, each with its icon above its word.
const item =
  "flex min-h-11 flex-col items-center justify-center gap-0.5 rounded-xl px-1 py-1.5 text-xs font-medium text-muted hover:bg-surface hover:text-ink aria-[current=page]:bg-selected aria-[current=page]:text-ink sm:flex-row sm:gap-2 sm:px-3.5 sm:text-[15px]";

// What the header leads to: the three things in front, and one door to every other screen. The door is a tool
// of the advisor: while a client is looking the header is handed none, and none is drawn.
export function Nav({ label, front, door }: { label: string } & Pick<Bar, "front" | "door">) {
  const path = usePathname();
  // Home is the list of cases, so its item is lit on every screen of a case as well. The rule versions are a
  // shelf of the Library, though their address stands under the calculations.
  const under = (href: string) => (href === "/" ? path === "/" || path === "/cases" || path.startsWith("/cases/") : (path === href || path.startsWith(`${href}/`)) && !path.startsWith("/calculations/rules"));
  // A screen that is not under one of the three is behind the door.
  const behindTheDoor = !front.some(({ href }) => under(href));
  return (
    <nav aria-label={label} className="order-last grid w-full auto-cols-fr grid-flow-col gap-1 sm:order-none sm:ml-auto sm:flex sm:w-auto">
      {front.map(({ href, label, icon }) => (
        <Link key={href} href={href} aria-current={under(href) ? "page" : undefined} className={item}>
          <Icon name={icon} />
          {label}
        </Link>
      ))}
      {door && (
        <Link data-tool href={door.href} aria-current={behindTheDoor ? "page" : undefined} className={`${item} sm:ml-2 sm:border sm:border-line sm:bg-surface`}>
          <Icon name="library" />
          {door.label}
        </Link>
      )}
    </nav>
  );
}
