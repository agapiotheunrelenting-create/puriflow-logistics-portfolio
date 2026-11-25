/* v140 (the review, §56.2, for the phone): a search box on the order lists — a customer's name, their address or
   the order number. While something is typed, it looks across To do, Coming up and Done. */
export const listMatches = (q: string, ...fields: (string | null | undefined)[]) => {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  const hay = fields.filter(Boolean).join(' ').toLowerCase();
  const tight = (x: string) => x.replace(/[\s\-–]/g, '');
  return hay.includes(s) || tight(hay).includes(tight(s));
};

export function ListSearch({ value, onChange, placeholder = 'Name, address or order number' }: { value: string; onChange: (v: string) => void; placeholder?: string }) {
  return (
    <div className="list-search" data-testid="list-search">
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <circle cx="11" cy="11" r="8" /><path d="m21 21-4.3-4.3" />
      </svg>
      <input className="input" type="search" inputMode="search" enterKeyHint="search" value={value} placeholder={placeholder}
        aria-label="Search this list" data-testid="list-search-input" onChange={(e) => onChange(e.target.value)} />
      {value && <button type="button" className="list-search__clear" aria-label="Clear the search" onClick={() => onChange('')}>×</button>}
    </div>
  );
}
