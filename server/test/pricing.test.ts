import { describe, expect, it } from "vitest";
import { calculateTotals, mergeCartLines } from "../src/pricing.js";

describe("cart pricing", () => {
  it("merges repeated products and calculates integer-cent totals", () => {
    const lines = mergeCartLines([
      { productId: 1, unitPriceCents: 125, quantity: 2 },
      { productId: 2, unitPriceCents: 300, quantity: 1 },
      { productId: 1, unitPriceCents: 125, quantity: 3 },
    ]);
    expect(lines).toEqual([
      { productId: 1, unitPriceCents: 125, quantity: 5 },
      { productId: 2, unitPriceCents: 300, quantity: 1 },
    ]);
    expect(
      calculateTotals([
        { productId: 1, unitPriceCents: 125, quantity: 2 },
        { productId: 2, unitPriceCents: 300, quantity: 1 },
        { productId: 1, unitPriceCents: 125, quantity: 3 },
      ]),
    ).toEqual({
      subtotalCents: 925,
      totalCents: 925,
    });
  });

  it("returns zero totals for an empty cart", () => {
    expect(calculateTotals([])).toEqual({
      subtotalCents: 0,
      totalCents: 0,
    });
  });

  it("rejects totals that cannot be represented safely", () => {
    expect(() =>
      calculateTotals([
        {
          productId: 1,
          unitPriceCents: Number.MAX_SAFE_INTEGER,
          quantity: 2,
        },
      ]),
    ).toThrow(RangeError);
  });

  it("rejects duplicate lines with conflicting server prices", () => {
    expect(() =>
      calculateTotals([
        { productId: 1, unitPriceCents: 100, quantity: 1 },
        { productId: 1, unitPriceCents: 200, quantity: 1 },
      ]),
    ).toThrow("inconsistent unit prices");
  });
});
