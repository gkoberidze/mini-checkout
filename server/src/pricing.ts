export interface PricedLine {
  productId: number;
  unitPriceCents: number;
  quantity: number;
}

export interface Totals {
  subtotalCents: number;
  totalCents: number;
}

export function mergeCartLines(lines: readonly PricedLine[]): PricedLine[] {
  const linesByProduct = new Map<number, PricedLine>();

  for (const line of lines) {
    const existing = linesByProduct.get(line.productId);
    if (existing) {
      existing.quantity += line.quantity;
    } else {
      linesByProduct.set(line.productId, { ...line });
    }
  }

  return [...linesByProduct.values()];
}

export function calculateTotals(lines: readonly PricedLine[]): Totals {
  const subtotalCents = lines.reduce(
    (subtotal, line) => subtotal + line.unitPriceCents * line.quantity,
    0,
  );

  if (!Number.isSafeInteger(subtotalCents)) {
    throw new RangeError("Cart total exceeds the supported amount");
  }

  return { subtotalCents, totalCents: subtotalCents };
}
