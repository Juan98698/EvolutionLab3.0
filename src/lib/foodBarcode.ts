/** Return the common GTIN-14 key for EAN-8, UPC-A, EAN-13 and GTIN-14. */
export function normalizeFoodBarcode(input: string): string | null {
  const code = input.replace(/[\s-]/g, '');
  if (!/^(?:\d{8}|\d{12,14})$/.test(code) || /^0+$/.test(code)) return null;
  const gtin = code.padStart(14, '0');
  let sum = 0;
  for (let i = 0; i < 13; i++) sum += Number(gtin[i]) * (i % 2 === 0 ? 3 : 1);
  return (10 - sum % 10) % 10 === Number(gtin[13]) ? gtin : null;
}
