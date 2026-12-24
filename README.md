# Mini Checkout

A small full-stack shop demo with a React catalog, a server-owned cart, and a PostgreSQL-backed checkout API. Product prices and inventory are read from PostgreSQL; orders preserve the unit price at purchase time.

## Requirements

- Node.js 20.19+, 22.13+, or 24+ and npm
- Docker Desktop with Docker Compose

## Local setup

From the project root:

```powershell
Copy-Item .env.example .env
docker compose up -d
npm install
npm run migrate --workspace server
npm run seed --workspace server
```

Start the API and web app in separate terminals:

```powershell
npm run dev:server
```

```powershell
npm run dev:client
```

Open <http://localhost:5173>. Vite proxies API requests to `http://localhost:3000`. The client stores its cart ID in local storage and sends it as `x-cart-id`.

PostgreSQL creates `mini_checkout` and a separate `mini_checkout_test` database on first startup. The test suite applies migrations and clears its own tables before each API test:

```powershell
npm test
```

Check the production builds, lint, and formatting with:

```powershell
npm run build
npm run lint
npm run format:check
```

## API

All endpoints return JSON. Errors use `{ "error": { "code": "...", "message": "..." } }`.

| Method   | Path                     | Purpose                                     |
| -------- | ------------------------ | ------------------------------------------- |
| `GET`    | `/products`              | List products and available stock           |
| `GET`    | `/cart`                  | Read or create the cart                     |
| `PUT`    | `/cart/items/:productId` | Set quantity; quantity `0` removes the line |
| `DELETE` | `/cart/items/:productId` | Remove a cart line                          |
| `POST`   | `/orders`                | Create an order from the server-side cart   |
| `GET`    | `/orders/:id`            | Read an order and its saved item prices     |
| `PATCH`  | `/orders/:id/status`     | Confirm or cancel an order                  |

Cart endpoints and order creation use the `x-cart-id` header. A cart is created by `GET /cart` if the supplied UUID does not exist. Order creation ignores client-supplied totals or prices and returns `409 INSUFFICIENT_STOCK` with the product name and available quantity when inventory is short.

## Design decisions

- **Transactions and locking:** checkout locks the cart, then locks product rows in ascending ID order, checks stock, writes the order snapshot, decrements inventory, and clears the cart in one transaction; cancellation returns inventory in a transaction.
- **Money:** all stored and transferred monetary values are integer cents; this demo has no tax or shipping rules, so total equals subtotal.
- **Pricing:** cart and order totals share one pure function, and checkout copies unit prices from the locked product rows rather than trusting request data.
- **Map:** cart-line merging and shared total calculation use a `Map` keyed by product ID.
- **Set:** the API accepts one product ID per cart-item request, so a `Set` checks loaded cart lines for duplicate IDs as an integrity guard.
- **Lock order:** sorting product IDs before row locks gives competing multi-product checkouts a consistent lock order.
- **With more time:** add user accounts, payment-provider integration, explicit shipping/tax rules, and operational monitoring.
