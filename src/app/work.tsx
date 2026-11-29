import { view, words } from "./view";

// The main part of a screen that is the advisor's alone: the back office, and every screen not yet rebuilt for
// a client. Such a screen is a tool as a whole. While a client is looking it is not in the page at all, and a
// line in its place says why the screen is empty and how to get back to work.
export async function Work(props: React.ComponentProps<"main">) {
  if (!(await view()).presenting) return <main data-tool {...props} />;
  const t = await words();
  return (
    <main className="mx-auto max-w-3xl px-4 py-16 text-center">
      <h1 className="text-2xl font-semibold">{t.workOnly}</h1>
      <p className="mt-2 text-muted">{t.workOnlyHow}</p>
    </main>
  );
}
