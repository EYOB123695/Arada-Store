const birr = new Intl.NumberFormat("en-ET", { minimumFractionDigits: 0, maximumFractionDigits: 2 });

/** Formats santim for people: 78000 → "ETB 780", 78050 → "ETB 780.50". */
export function formatMoney(minor: number): string {
  const text = minor % 100 === 0 ? birr.format(minor / 100) : (minor / 100).toLocaleString("en-ET", { minimumFractionDigits: 2 });
  return `ETB ${text}`;
}
