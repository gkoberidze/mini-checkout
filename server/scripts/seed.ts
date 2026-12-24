import "../src/env.js";
import { pool, withTransaction } from "../src/db.js";

const products = [
  ["Everyday Tote", "Durable canvas tote for daily errands.", 2400, 18],
  ["Ceramic Mug", "Hand-finished stoneware mug.", 1800, 32],
  ["Desk Notebook", "Lay-flat recycled paper notebook.", 1250, 25],
  ["Steel Water Bottle", "Insulated stainless steel bottle.", 3200, 14],
  ["Cotton Cap", "Soft cotton cap with an adjustable strap.", 2200, 11],
  ["Wool Socks", "Warm merino-blend crew socks.", 1600, 20],
  ["Phone Stand", "Compact aluminum stand for your desk.", 1950, 16],
  ["Travel Pouch", "Zippered organizer for small essentials.", 1450, 22],
  ["Reusable Straw Set", "Four stainless steel straws and a brush.", 900, 30],
  ["Desk Plant", "Low-maintenance succulent in a clay pot.", 2800, 8],
  ["Linen Tea Towel", "Absorbent, washed linen kitchen towel.", 2100, 13],
  ["Pocket Umbrella", "Lightweight compact umbrella.", 3500, 7],
] as const;

try {
  await withTransaction(pool, async (client) => {
    for (const [
      index,
      [name, description, priceCents, stock],
    ] of products.entries()) {
      await client.query(
        `INSERT INTO products (id, name, description, price_cents, stock)
         VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT (id) DO NOTHING`,
        [index + 1, name, description, priceCents, stock],
      );
    }
    await client.query(
      `SELECT setval(
         pg_get_serial_sequence('products', 'id'),
         COALESCE((SELECT MAX(id) FROM products), 1)
       )`,
    );
  });
} finally {
  await pool.end();
}
