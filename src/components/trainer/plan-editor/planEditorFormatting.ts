export const parsePlanQuantity = (seriesStr: string | undefined): number => {
  if (!seriesStr) return 0;
  const cleanStr = seriesStr.trim();
  if (!cleanStr) return 0;
  const rangeMatch = cleanStr.match(/^(\d+)\s*-\s*(\d+)$/);
  if (rangeMatch) {
    const min = parseInt(rangeMatch[1], 10);
    const max = parseInt(rangeMatch[2], 10);
    return (min + max) / 2;
  }
  const singleMatch = cleanStr.match(/^(\d+)/);
  if (singleMatch) {
    return parseInt(singleMatch[1], 10);
  }
  return 0;
};
