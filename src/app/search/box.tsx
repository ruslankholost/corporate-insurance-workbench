// The one search box, as it stands on the home page and on the search page.
export function SearchBox({ typed, autoFocus }: { typed?: string; autoFocus?: boolean }) {
  return (
    <div className="flex items-end gap-3">
      <label className="flex min-w-0 flex-1 flex-col gap-1 text-sm">
        <span className="text-muted">Words, or a provision number</span>
        <input
          type="search"
          name="q"
          defaultValue={typed}
          placeholder="capital dividend account"
          autoComplete="off"
          autoCapitalize="none"
          autoFocus={autoFocus}
          className="w-full rounded-md border border-line bg-surface px-2 py-2 text-base text-ink"
        />
      </label>
      <button type="submit" className="rounded-md bg-accent px-4 py-2 text-sm font-medium text-on-accent hover:opacity-90">Search</button>
    </div>
  );
}
