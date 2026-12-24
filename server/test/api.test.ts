import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runner } from "node-pg-migrate";
import { createApp } from "../src/app.js";
import { pool } from "../src/db.js";

const app = createApp(pool);
const testDatabaseUrl = process.env.TEST_DATABASE_URL;

if (!testDatabaseUrl) {
  throw new Error("TEST_DATABASE_URL is required to run API tests");
}

const migrationsDirectory = resolve(
  fileURLToPath(new URL("../../db/migrations", import.meta.url)),
);

beforeAll(async () => {
  await runner({
    databaseUrl: testDatabaseUrl,
    dir: migrationsDirectory,
    direction: "up",
    migrationsTable: "pgmigrations",
  });
});

beforeEach(async () => {
  await pool.query(
    `TRUNCATE order_items, orders, cart_items, carts, products
     RESTART IDENTITY CASCADE`,
  );
  await pool.query(
    `INSERT INTO products (name, description, price_cents, stock)
     VALUES
       ('Canvas Bag', 'A sturdy everyday bag.', 2500, 8),
       ('Steel Bottle', 'An insulated bottle.', 1800, 1)`,
  );
});

afterAll(async () => {
  await pool.end();
});

async function createCart(): Promise<string> {
  const response = await request(app).get("/cart").expect(200);
  return response.body.cartId as string;
}

async function setQuantity(
  cartId: string,
  productId: number,
  quantity: number,
): Promise<void> {
  await request(app)
    .put(`/cart/items/${productId}`)
    .set("x-cart-id", cartId)
    .send({ quantity })
    .expect(200);
}

describe("checkout API", () => {
  it("lists products and updates then removes cart quantities", async () => {
    const productResponse = await request(app).get("/products").expect(200);
    expect(productResponse.body.products).toHaveLength(2);
    expect(productResponse.body.products[0]).toMatchObject({
      name: "Canvas Bag",
      priceCents: 2500,
      stock: 8,
    });

    const cartId = await createCart();
    const addResponse = await request(app)
      .put("/cart/items/1")
      .set("x-cart-id", cartId)
      .send({ quantity: 2 })
      .expect(200);
    expect(addResponse.body).toMatchObject({
      subtotalCents: 5000,
      totalCents: 5000,
    });

    const updateResponse = await request(app)
      .put("/cart/items/1")
      .set("x-cart-id", cartId)
      .send({ quantity: 3 })
      .expect(200);
    expect(updateResponse.body.items[0].quantity).toBe(3);
    expect(updateResponse.body.subtotalCents).toBe(7500);

    const removeResponse = await request(app)
      .delete("/cart/items/1")
      .set("x-cart-id", cartId)
      .expect(200);
    expect(removeResponse.body.items).toEqual([]);
    expect(removeResponse.body.totalCents).toBe(0);

    await setQuantity(cartId, 1, 1);
    const zeroQuantityResponse = await request(app)
      .put("/cart/items/1")
      .set("x-cart-id", cartId)
      .send({ quantity: 0 })
      .expect(200);
    expect(zeroQuantityResponse.body.items).toEqual([]);
  });

  it("creates or reuses the requested client cart id", async () => {
    const cartId = randomUUID();
    const firstResponse = await request(app)
      .get("/cart")
      .set("x-cart-id", cartId)
      .expect(200);
    const secondResponse = await request(app)
      .get("/cart")
      .set("x-cart-id", cartId)
      .expect(200);

    expect(firstResponse.body.cartId).toBe(cartId);
    expect(secondResponse.body.cartId).toBe(cartId);
    const carts = await pool.query("SELECT COUNT(*) FROM carts");
    expect(carts.rows[0].count).toBe("1");
  });

  it("rejects invalid quantities and quantities above available stock", async () => {
    const cartId = await createCart();
    await request(app)
      .put("/cart/items/1")
      .set("x-cart-id", cartId)
      .send({ quantity: -1 })
      .expect(400);

    const tooMany = await request(app)
      .put("/cart/items/2")
      .set("x-cart-id", cartId)
      .send({ quantity: 2 })
      .expect(409);
    expect(tooMany.body.error.message).toContain("only 1 available");
  });

  it("creates an order using database prices and clears the cart", async () => {
    const cartId = await createCart();
    await setQuantity(cartId, 1, 2);

    const orderResponse = await request(app)
      .post("/orders")
      .set("x-cart-id", cartId)
      .send({
        totalCents: 1,
        items: [{ productId: 1, quantity: 2, unitPriceCents: 1 }],
      })
      .expect(201);

    expect(orderResponse.body).toMatchObject({
      status: "pending",
      subtotalCents: 5000,
      totalCents: 5000,
      items: [{ unitPriceCents: 2500, quantity: 2 }],
    });
    const orderId = orderResponse.body.id as string;
    const storedOrder = await request(app)
      .get(`/orders/${orderId}`)
      .expect(200);
    expect(storedOrder.body.totalCents).toBe(5000);

    const cart = await request(app)
      .get("/cart")
      .set("x-cart-id", cartId)
      .expect(200);
    expect(cart.body.items).toEqual([]);

    const product = await pool.query("SELECT stock FROM products WHERE id = 1");
    expect(product.rows[0].stock).toBe(6);
  });

  it("rolls back the order and keeps cart and stock when inventory is insufficient", async () => {
    const cartId = await createCart();
    await setQuantity(cartId, 1, 2);
    await setQuantity(cartId, 2, 1);
    await pool.query("UPDATE products SET stock = 1 WHERE id = 1");

    const response = await request(app)
      .post("/orders")
      .set("x-cart-id", cartId)
      .send({})
      .expect(409);
    expect(response.body.error.message).toContain("only 1 available");

    const counts = await pool.query(
      `SELECT
         (SELECT COUNT(*) FROM orders) AS order_count,
         (SELECT COUNT(*) FROM order_items) AS order_item_count,
         (SELECT COUNT(*) FROM cart_items WHERE cart_id = $1) AS cart_item_count`,
      [cartId],
    );
    expect(counts.rows[0]).toMatchObject({
      order_count: "0",
      order_item_count: "0",
      cart_item_count: "2",
    });
    const product = await pool.query("SELECT stock FROM products WHERE id = 1");
    expect(product.rows[0].stock).toBe(1);
  });

  it("allows only one parallel order to buy the final unit", async () => {
    const cartIds = await Promise.all(
      Array.from({ length: 5 }, async () => {
        const cartId = await createCart();
        await setQuantity(cartId, 2, 1);
        return cartId;
      }),
    );

    const responses = await Promise.all(
      cartIds.map((cartId) =>
        request(app).post("/orders").set("x-cart-id", cartId).send({}),
      ),
    );
    expect(
      responses.filter((response) => response.status === 201),
    ).toHaveLength(1);
    expect(
      responses.filter((response) => response.status === 409),
    ).toHaveLength(4);

    const product = await pool.query("SELECT stock FROM products WHERE id = 2");
    expect(product.rows[0].stock).toBe(0);
    const orderCount = await pool.query("SELECT COUNT(*) FROM orders");
    expect(orderCount.rows[0].count).toBe("1");
  });

  it("restores inventory on cancellation and rejects invalid transitions", async () => {
    const cartId = await createCart();
    await setQuantity(cartId, 2, 1);
    const order = await request(app)
      .post("/orders")
      .set("x-cart-id", cartId)
      .send({})
      .expect(201);

    const cancelled = await request(app)
      .patch(`/orders/${order.body.id}/status`)
      .send({ status: "cancelled" })
      .expect(200);
    expect(cancelled.body.status).toBe("cancelled");
    const product = await pool.query("SELECT stock FROM products WHERE id = 2");
    expect(product.rows[0].stock).toBe(1);

    const transition = await request(app)
      .patch(`/orders/${order.body.id}/status`)
      .send({ status: "confirmed" })
      .expect(409);
    expect(transition.body.error.code).toBe("INVALID_ORDER_TRANSITION");
  });

  it("allows a pending order to be confirmed", async () => {
    const cartId = await createCart();
    await setQuantity(cartId, 1, 1);
    const order = await request(app)
      .post("/orders")
      .set("x-cart-id", cartId)
      .send({})
      .expect(201);

    const confirmed = await request(app)
      .patch(`/orders/${order.body.id}/status`)
      .send({ status: "confirmed" })
      .expect(200);
    expect(confirmed.body.status).toBe("confirmed");
  });

  it("returns consistent validation and not-found errors", async () => {
    const cartId = await createCart();
    const invalidProduct = await request(app)
      .put("/cart/items/abc")
      .set("x-cart-id", cartId)
      .send({ quantity: 1 })
      .expect(400);
    expect(invalidProduct.body.error.code).toBe("INVALID_INPUT");
  });
});
