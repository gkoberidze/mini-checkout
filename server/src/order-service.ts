import type { Pool, PoolClient } from "pg";
import { ApiError } from "./errors.js";
import { calculateTotals } from "./pricing.js";
import { withTransaction } from "./db.js";

type OrderStatus = "pending" | "confirmed" | "cancelled";

interface CartOrderLine {
  product_id: number;
  quantity: number;
}

interface ProductRow {
  id: number;
  name: string;
  price_cents: number;
  stock: number;
}

interface OrderLine {
  product_id: number;
  name: string;
  quantity: number;
  unit_price_cents: number;
}

const allowedTransitions: Record<OrderStatus, readonly OrderStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["cancelled"],
  cancelled: [],
};

export async function createOrder(
  database: Pool,
  cartId: string,
): Promise<Record<string, unknown>> {
  return withTransaction(database, async (client) => {
    const cart = await client.query(
      "SELECT id FROM carts WHERE id = $1 FOR UPDATE",
      [cartId],
    );
    if (cart.rowCount === 0) {
      throw new ApiError(404, "CART_NOT_FOUND", "Cart was not found.");
    }

    const cartItems = await client.query<CartOrderLine>(
      `SELECT product_id, quantity
       FROM cart_items
       WHERE cart_id = $1
       ORDER BY product_id`,
      [cartId],
    );
    if (cartItems.rowCount === 0) {
      throw new ApiError(
        400,
        "EMPTY_CART",
        "Add a product before checking out.",
      );
    }

    const productIds = cartItems.rows.map((line) => line.product_id);
    const products = await client.query<ProductRow>(
      `SELECT id, name, price_cents, stock
       FROM products
       WHERE id = ANY($1::integer[])
       ORDER BY id ASC
       FOR UPDATE`,
      [productIds],
    );
    const productsById = new Map(
      products.rows.map((product) => [product.id, product]),
    );

    for (const line of cartItems.rows) {
      const product = productsById.get(line.product_id);
      if (!product) {
        throw new Error(
          `Product ${line.product_id} disappeared from the catalog`,
        );
      }
      if (product.stock < line.quantity) {
        throw new ApiError(
          409,
          "INSUFFICIENT_STOCK",
          `${product.name} has only ${product.stock} available.`,
          { productId: product.id, available: product.stock },
        );
      }
    }

    const pricedLines = cartItems.rows.map((line) => {
      const product = productsById.get(line.product_id)!;
      return {
        productId: product.id,
        unitPriceCents: product.price_cents,
        quantity: line.quantity,
      };
    });
    const totals = calculateTotals(pricedLines);
    if (totals.totalCents > 2_147_483_647) {
      throw new ApiError(
        422,
        "ORDER_TOTAL_TOO_LARGE",
        "The order total exceeds the supported amount.",
      );
    }

    for (const line of cartItems.rows) {
      await client.query(
        "UPDATE products SET stock = stock - $1 WHERE id = $2",
        [line.quantity, line.product_id],
      );
    }

    const order = await client.query<{ id: string; created_at: Date }>(
      `INSERT INTO orders (status, total_cents)
       VALUES ('pending', $1)
       RETURNING id, created_at`,
      [totals.totalCents],
    );

    for (const line of pricedLines) {
      await client.query(
        `INSERT INTO order_items
           (order_id, product_id, quantity, unit_price_cents)
         VALUES ($1, $2, $3, $4)`,
        [order.rows[0]!.id, line.productId, line.quantity, line.unitPriceCents],
      );
    }

    await client.query("DELETE FROM cart_items WHERE cart_id = $1", [cartId]);

    return {
      id: order.rows[0]!.id,
      status: "pending",
      createdAt: order.rows[0]!.created_at,
      items: pricedLines.map((line) => ({
        productId: line.productId,
        name: productsById.get(line.productId)!.name,
        quantity: line.quantity,
        unitPriceCents: line.unitPriceCents,
        lineTotalCents: line.unitPriceCents * line.quantity,
      })),
      ...totals,
    };
  });
}

export async function readOrder(
  database: Pool,
  orderId: string,
): Promise<Record<string, unknown>> {
  const orderResult = await database.query<{
    id: string;
    status: OrderStatus;
    total_cents: number;
    created_at: Date;
  }>(
    `SELECT id, status, total_cents, created_at
     FROM orders
     WHERE id = $1`,
    [orderId],
  );
  if (orderResult.rowCount === 0) {
    throw new ApiError(404, "ORDER_NOT_FOUND", "Order was not found.");
  }

  const order = orderResult.rows[0]!;
  const items = await database.query<OrderLine>(
    `SELECT order_items.product_id, products.name, order_items.quantity,
            order_items.unit_price_cents
     FROM order_items
     JOIN products ON products.id = order_items.product_id
     WHERE order_items.order_id = $1
     ORDER BY order_items.product_id`,
    [orderId],
  );
  const totals = calculateTotals(
    items.rows.map((line) => ({
      productId: line.product_id,
      unitPriceCents: line.unit_price_cents,
      quantity: line.quantity,
    })),
  );

  return {
    id: order.id,
    status: order.status,
    createdAt: order.created_at,
    items: items.rows.map((line) => ({
      productId: line.product_id,
      name: line.name,
      quantity: line.quantity,
      unitPriceCents: line.unit_price_cents,
      lineTotalCents: line.unit_price_cents * line.quantity,
    })),
    ...totals,
  };
}

export async function changeOrderStatus(
  database: Pool,
  orderId: string,
  nextStatus: OrderStatus,
): Promise<void> {
  await withTransaction(database, async (client) => {
    const order = await client.query<{ status: OrderStatus }>(
      "SELECT status FROM orders WHERE id = $1 FOR UPDATE",
      [orderId],
    );
    if (order.rowCount === 0) {
      throw new ApiError(404, "ORDER_NOT_FOUND", "Order was not found.");
    }

    const currentStatus = order.rows[0]!.status;
    if (!allowedTransitions[currentStatus].includes(nextStatus)) {
      throw new ApiError(
        409,
        "INVALID_ORDER_TRANSITION",
        `An order cannot transition from ${currentStatus} to ${nextStatus}.`,
      );
    }

    if (nextStatus === "cancelled") {
      await returnOrderInventory(client, orderId);
    }

    await client.query("UPDATE orders SET status = $1 WHERE id = $2", [
      nextStatus,
      orderId,
    ]);
  });
}

async function returnOrderInventory(
  client: PoolClient,
  orderId: string,
): Promise<void> {
  const orderItems = await client.query<CartOrderLine>(
    `SELECT product_id, quantity
     FROM order_items
     WHERE order_id = $1
     ORDER BY product_id`,
    [orderId],
  );
  const productIds = orderItems.rows.map((line) => line.product_id);
  await client.query(
    `SELECT id
     FROM products
     WHERE id = ANY($1::integer[])
     ORDER BY id ASC
     FOR UPDATE`,
    [productIds],
  );

  for (const line of orderItems.rows) {
    await client.query("UPDATE products SET stock = stock + $1 WHERE id = $2", [
      line.quantity,
      line.product_id,
    ]);
  }
}
