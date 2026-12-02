const amountFormat = new Intl.NumberFormat('es-CO', { maximumFractionDigits: 3, useGrouping: false });

export function readFoodScoopCount(value: unknown): number | undefined {
  if (typeof value !== 'number' && typeof value !== 'string') return undefined;
  const scoops = Number(value);
  return scoops > 0 && scoops <= 100 ? scoops : undefined;
}

export function formatFoodScoopPortion(grams: number, scoops: number): string {
  return `${amountFormat.format(scoops)} ${scoops === 1 ? 'cuchara medidora' : 'cucharas medidoras'} (${amountFormat.format(grams)} g)`;
}
