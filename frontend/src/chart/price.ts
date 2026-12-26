/** A currency pair near 1 needs more decimals than a share near 100. */
export const decimals = (value: number) => (Math.abs(value) < 20 ? 4 : 2);
export const showPrice = (value: number) => value.toFixed(decimals(value));
/** A distance between prices, with as many decimals as the price it belongs to. */
export const showGap = (gap: number, price: number) => gap.toFixed(decimals(price));
export const roundPrice = (value: number) => Number(value.toFixed(decimals(value)));
