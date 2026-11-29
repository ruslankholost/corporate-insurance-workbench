// A value from the address bar: the first one when a name is given twice, nothing when it is empty.
export const first = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || undefined;

// One filter of a list, set from the address bar: "All" or one value of a fixed list.
export function FilterSelect({ name, label, value, options }: { name: string; label: string; value?: string; options: [string, string][] }) {
  return (
    <label className="flex min-w-0 flex-col gap-1 text-sm">
      <span className="text-muted">{label}</span>
      <select name={name} defaultValue={value ?? ""} className="w-full rounded-md border border-line bg-surface px-2 py-2 text-base text-ink">
        <option value="">All</option>
        {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
      </select>
    </label>
  );
}
