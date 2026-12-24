import type { Pool } from "pg";
import { ApiError } from "./errors.js";
import { calculateTotals } from "./pricing.js";
import { withTransaction } from "./db.js";

interface CartRow {
  product_id: number;
  name: string;
  price_cents: number;
  quantity: number;
  stock: number;
}

export async function createCart(
  database: Pool,
  cartId: string,
): Promise<void> {
  await database.query(
    "INSERT INTO carts (id) VALUES ($1) ON CONFLICT (id) DO NOTHING",
    [cartId],
  );
}

export async function readCart(
  database: Pool,
  cartId: string,
): Promise<Record<string, unknown>> {
  const { rows } = await database.query<CartRow>(
    `SELECT products.id AS product_id, products.name, products.price_cents,
            cart_items.quantity, products.stock
     FROM cart_items
     JOIN products ON products.id = cart_items.product_id
     WHERE cart_items.cart_id = $1
     ORDER BY products.id`,
    [cartId],
  );

  const productIds = new Set<number>();
  const pricedLines = rows.map((row) => {
    if (productIds.has(row.product_id)) {
      throw new Error(`Cart contains duplicate product ${row.product_id}`);
    }
    productIds.add(row.product_id);
    return {
      productId: row.product_id,
      unitPriceCents: row.price_cents,
      quantity: row.quantity,
    };
  });
  const totals = calculateTotals(pricedLines);

  return {
    cartId,
    items: rows.map((row) => ({
      productId: row.product_id,
      name: row.name,
      unitPriceCents: row.price_cents,
      quantity: row.quantity,
      lineTotalCents: row.price_cents * row.quantity,
      availableStock: row.stock,
    })),
    ...totals,
  };
}

export async function setCartItem(
  database: Pool,
  cartId: string,
  productId: number,
  quantity: number,
): Promise<void> {
  await withTransaction(database, async (client) => {
    const cart = await client.query(
      "SELECT id FROM carts WHERE id = $1 FOR UPDATE",
      [cartId],
    );
    if (cart.rowCount === 0) {
      throw new ApiError(404, "CART_NOT_FOUND", "Cart was not found.");
    }

    if (quantity === 0) {
      await client.query(
        "DELETE FROM cart_items WHERE cart_id = $1 AND product_id = $2",
        [cartId, productId],
      );
      return;
    }

    const product = await client.query<{ name: string; stock: number }>(
      "SELECT name, stock FROM products WHERE id = $1",
      [productId],
    );
    if (product.rowCount === 0) {
      throw new ApiError(404, "PRODUCT_NOT_FOUND", "Product was not found.");
    }

    const availableStock = product.rows[0]!.stock;
    if (quantity > availableStock) {
      throw new ApiError(
        409,
        "INSUFFICIENT_STOCK",
        `${product.rows[0]!.name} has only ${availableStock} available.`,
        { productId, available: availableStock },
      );
    }

    await client.query(
      `INSERT INTO cart_items (cart_id, product_id, quantity)
       VALUES ($1, $2, $3)
       ON CONFLICT (cart_id, product_id)
       DO UPDATE SET quantity = EXCLUDED.quantity`,
      [cartId, productId, quantity],
    );
  });
}

export async function removeCartItem(
  database: Pool,
  cartId: string,
  productId: number,
): Promise<void> {
  await setCartItem(database, cartId, productId, 0);
}
