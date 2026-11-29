"use client";

// The button that prints the page it stands on. The browser does the printing, to paper or to a PDF file: the
// app makes no file and keeps none.
export function PrintButton({ icon, children }: { icon: React.ReactNode; children: React.ReactNode }) {
  return (
    <button type="button" onClick={() => window.print()} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-accent px-4 text-[15px] font-semibold text-on-accent hover:opacity-90">
      {icon}{children}
    </button>
  );
}
