import { randomUUID } from "node:crypto";
import express, { type Express, type Request } from "express";
import type { Pool } from "pg";
import {
  createCart,
  readCart,
  removeCartItem,
  setCartItem,
} from "./cart-service.js";
import { pool } from "./db.js";
import { ApiError, errorMiddleware } from "./errors.js";
import { changeOrderStatus, createOrder, readOrder } from "./order-service.js";
import {
  cartIdSchema,
  cartItemSchema,
  createOrderBodySchema,
  orderIdSchema,
  orderStatusSchema,
  productIdSchema,
} from "./schemas.js";

interface ProductRow {
  id: number;
  name: string;
  description: string;
  price_cents: number;
  stock: number;
}

export function createApp(database: Pool = pool): Express {
  const app = express();
  app.use(express.json());

  app.get("/products", async (_request, response) => {
    const products = await database.query<ProductRow>(
      `SELECT id, name, description, price_cents, stock
       FROM products
       ORDER BY id`,
    );
    response.json({
      products: products.rows.map((product) => ({
        id: product.id,
        name: product.name,
        description: product.description,
        priceCents: product.price_cents,
        stock: product.stock,
      })),
    });
  });

  app.get("/cart", async (request, response) => {
    const cartId = await getCartId(database, request, true);
    response.json(await readCart(database, cartId));
  });

  app.put("/cart/items/:productId", async (request, response) => {
    const cartId = await getCartId(database, request);
    const productId = productIdSchema.parse(request.params.productId);
    const { quantity } = cartItemSchema.parse(request.body);
    await setCartItem(database, cartId, productId, quantity);
    response.json(await readCart(database, cartId));
  });

  app.delete("/cart/items/:productId", async (request, response) => {
    const cartId = await getCartId(database, request);
    const productId = productIdSchema.parse(request.params.productId);
    await removeCartItem(database, cartId, productId);
    response.json(await readCart(database, cartId));
  });

  app.post("/orders", async (request, response) => {
    createOrderBodySchema.parse(request.body ?? {});
    const cartId = await getCartId(database, request);
    response.status(201).json(await createOrder(database, cartId));
  });

  app.get("/orders/:id", async (request, response) => {
    const orderId = orderIdSchema.parse(request.params.id);
    response.json(await readOrder(database, orderId));
  });

  app.patch("/orders/:id/status", async (request, response) => {
    const orderId = orderIdSchema.parse(request.params.id);
    const { status } = orderStatusSchema.parse(request.body);
    await changeOrderStatus(database, orderId, status);
    response.json(await readOrder(database, orderId));
  });

  app.use((_request, _response, next) => {
    next(new ApiError(404, "NOT_FOUND", "Route was not found."));
  });
  app.use(errorMiddleware);

  return app;
}

async function getCartId(
  database: Pool,
  request: Request,
  createIfMissing = false,
): Promise<string> {
  const headerCartId = request.get("x-cart-id");
  if (!headerCartId) {
    const cartId = randomUUID();
    await createCart(database, cartId);
    return cartId;
  }

  const cartId = cartIdSchema.parse(headerCartId);
  const cart = await database.query("SELECT id FROM carts WHERE id = $1", [
    cartId,
  ]);
  if (cart.rowCount === 0) {
    if (!createIfMissing) {
      throw new ApiError(404, "CART_NOT_FOUND", "Cart was not found.");
    }
    await createCart(database, cartId);
  }
  return cartId;
}
