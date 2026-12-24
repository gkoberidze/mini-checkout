import { useEffect, useState } from "react";
import {
  changeOrderStatus,
  createOrder,
  getCart,
  getProducts,
  removeCartItem,
  setCartItem,
  type Cart,
  type Order,
  type Product,
} from "./api.js";

const cartStorageKey = "mini-checkout-cart-id";
const currency = new Intl.NumberFormat("en-US", {
  style: "currency",
  currency: "USD",
});

export default function App() {
  const [products, setProducts] = useState<Product[]>([]);
  const [cart, setCart] = useState<Cart | null>(null);
  const [order, setOrder] = useState<Order | null>(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    async function loadShop(): Promise<void> {
      try {
        const [catalog, currentCart] = await Promise.all([
          getProducts(),
          loadStoredCart(),
        ]);
        if (active) {
          setProducts(catalog);
          setCart(currentCart);
        }
      } catch (loadError) {
        if (active) {
          setError(errorMessage(loadError));
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    }

    void loadShop();
    return () => {
      active = false;
    };
  }, []);

  async function loadStoredCart(): Promise<Cart> {
    const cartId =
      window.localStorage.getItem(cartStorageKey) ?? window.crypto.randomUUID();
    window.localStorage.setItem(cartStorageKey, cartId);
    return getCart(cartId);
  }

  async function perform(action: () => Promise<void>): Promise<void> {
    setBusy(true);
    setError(null);
    try {
      await action();
    } catch (actionError) {
      setError(errorMessage(actionError));
    } finally {
      setBusy(false);
    }
  }

  function addProduct(product: Product): void {
    if (!cart) return;
    const quantity =
      (cart.items.find((line) => line.productId === product.id)?.quantity ??
        0) + 1;
    void perform(async () => {
      setCart(await setCartItem(cart.cartId, product.id, quantity));
    });
  }

  function updateQuantity(productId: number, quantity: number): void {
    if (!cart) return;
    void perform(async () => {
      setCart(await setCartItem(cart.cartId, productId, quantity));
    });
  }

  function removeProduct(productId: number): void {
    if (!cart) return;
    void perform(async () => {
      setCart(await removeCartItem(cart.cartId, productId));
    });
  }

  function checkout(): void {
    if (!cart) return;
    void perform(async () => {
      const placedOrder = await createOrder(cart.cartId);
      setOrder(placedOrder);
      setCart({
        ...cart,
        items: [],
        subtotalCents: 0,
        totalCents: 0,
      });
      setProducts(await getProducts());
    });
  }

  function updateStatus(status: "confirmed" | "cancelled"): void {
    if (!order) return;
    void perform(async () => {
      setOrder(await changeOrderStatus(order.id, status));
      if (status === "cancelled") {
        setProducts(await getProducts());
        if (cart) {
          setCart(await getCart(cart.cartId));
        }
      }
    });
  }

  function continueShopping(): void {
    setOrder(null);
    setError(null);
  }

  const cartCount =
    cart?.items.reduce((count, line) => count + line.quantity, 0) ?? 0;

  return (
    <main className="page-shell">
      <header className="site-header">
        <a className="wordmark" href="/" aria-label="Fieldwork Market home">
          <span className="wordmark-mark">F</span>
          <span>Fieldwork Market</span>
        </a>
        <a className="cart-link" href="#cart">
          Your cart <span className="cart-count">{cartCount}</span>
        </a>
      </header>

      <section className="intro">
        <p className="eyebrow">Considered goods for everyday living</p>
        <h1>
          Useful things,
          <br />
          made to last.
        </h1>
        <p className="intro-copy">
          A small collection of thoughtful staples for home, work, and wherever
          the day takes you.
        </p>
      </section>

      {error && (
        <div className="notice notice-error" role="alert">
          <span>{error}</span>
          <button
            type="button"
            onClick={() => setError(null)}
            aria-label="Dismiss"
          >
            Dismiss
          </button>
        </div>
      )}

      {loading ? (
        <p className="loading-message">Loading the collection…</p>
      ) : order ? (
        <OrderConfirmation
          busy={busy}
          order={order}
          onContinue={continueShopping}
          onStatusChange={updateStatus}
        />
      ) : (
        <section className="shop-layout" aria-label="Shop and cart">
          <div className="catalog">
            <div className="section-heading">
              <div>
                <p className="eyebrow">The collection</p>
                <h2>Made for daily use</h2>
              </div>
              <span className="catalog-count">
                {products.length} essentials
              </span>
            </div>
            <div className="product-grid">
              {products.map((product, index) => (
                <article className="product-card" key={product.id}>
                  <div
                    className={`product-art product-art-${(index % 6) + 1}`}
                    aria-hidden="true"
                  >
                    <span>{String(index + 1).padStart(2, "0")}</span>
                    <div className="art-shape" />
                  </div>
                  <div className="product-info">
                    <div className="product-title-row">
                      <h3>{product.name}</h3>
                      <span>{formatMoney(product.priceCents)}</span>
                    </div>
                    <p>{product.description}</p>
                    <div className="product-action">
                      <span className={product.stock === 0 ? "stock-out" : ""}>
                        {product.stock === 0
                          ? "Out of stock"
                          : product.stock < 5
                            ? `Only ${product.stock} left`
                            : "In stock"}
                      </span>
                      <button
                        type="button"
                        className="text-button"
                        onClick={() => addProduct(product)}
                        disabled={busy || product.stock === 0}
                      >
                        Add to cart <span aria-hidden="true">+</span>
                      </button>
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </div>

          <aside className="cart-panel" id="cart" aria-label="Shopping cart">
            <div className="cart-panel-heading">
              <div>
                <p className="eyebrow">Ready when you are</p>
                <h2>Your cart</h2>
              </div>
              <span className="cart-count">{cartCount}</span>
            </div>
            {cart?.items.length ? (
              <>
                <ul className="cart-lines">
                  {cart.items.map((line) => (
                    <li className="cart-line" key={line.productId}>
                      <div className="cart-line-details">
                        <h3>{line.name}</h3>
                        <p>{formatMoney(line.unitPriceCents)} each</p>
                        <button
                          className="remove-button"
                          type="button"
                          onClick={() => removeProduct(line.productId)}
                          disabled={busy}
                        >
                          Remove
                        </button>
                      </div>
                      <div className="cart-line-side">
                        <div
                          className="quantity-control"
                          aria-label={`${line.name} quantity`}
                        >
                          <button
                            type="button"
                            onClick={() =>
                              updateQuantity(line.productId, line.quantity - 1)
                            }
                            disabled={busy}
                            aria-label={`Decrease ${line.name} quantity`}
                          >
                            −
                          </button>
                          <span>{line.quantity}</span>
                          <button
                            type="button"
                            onClick={() =>
                              updateQuantity(line.productId, line.quantity + 1)
                            }
                            disabled={
                              busy || line.quantity >= line.availableStock
                            }
                            aria-label={`Increase ${line.name} quantity`}
                          >
                            +
                          </button>
                        </div>
                        <strong>{formatMoney(line.lineTotalCents)}</strong>
                      </div>
                    </li>
                  ))}
                </ul>
                <div className="cart-total">
                  <span>Subtotal</span>
                  <strong>{formatMoney(cart.subtotalCents)}</strong>
                </div>
                <div className="cart-total checkout-total">
                  <span>Total</span>
                  <strong>{formatMoney(cart.totalCents)}</strong>
                </div>
                <p className="shipping-note">
                  Shipping and taxes are not included in this demo.
                </p>
                <button
                  className="checkout-button"
                  type="button"
                  onClick={checkout}
                  disabled={busy}
                >
                  {busy ? "Working…" : "Place order"}
                </button>
                <p className="secure-note">
                  Inventory is confirmed when you place your order.
                </p>
              </>
            ) : (
              <div className="empty-cart">
                <span className="empty-cart-icon" aria-hidden="true">
                  ○
                </span>
                <p>Your cart is taking a breather.</p>
                <span>Add something useful to get started.</span>
              </div>
            )}
          </aside>
        </section>
      )}

      <footer className="site-footer">
        <span>Fieldwork Market</span>
        <span>Good things, used often.</span>
      </footer>
    </main>
  );
}

function OrderConfirmation({
  order,
  busy,
  onContinue,
  onStatusChange,
}: {
  order: Order;
  busy: boolean;
  onContinue: () => void;
  onStatusChange: (status: "confirmed" | "cancelled") => void;
}) {
  return (
    <section className="confirmation" aria-live="polite">
      <div className="confirmation-mark" aria-hidden="true">
        {order.status === "cancelled" ? "×" : "✓"}
      </div>
      <p className="eyebrow">Order {order.id.slice(0, 8).toUpperCase()}</p>
      <h2>
        {order.status === "cancelled"
          ? "Order cancelled."
          : order.status === "confirmed"
            ? "You're all set."
            : "Thanks for your order."}
      </h2>
      <p className="confirmation-copy">
        {order.status === "cancelled"
          ? "Your items have been returned to inventory."
          : "Your order is being prepared. Here’s a summary for your records."}
      </p>
      <div className="confirmation-receipt">
        {order.items.map((line) => (
          <div className="receipt-line" key={line.productId}>
            <span>
              {line.name} <small>× {line.quantity}</small>
            </span>
            <strong>{formatMoney(line.lineTotalCents)}</strong>
          </div>
        ))}
        <div className="receipt-line receipt-total">
          <span>Total</span>
          <strong>{formatMoney(order.totalCents)}</strong>
        </div>
        <div className="receipt-status">
          <span>Status</span>
          <span className={`status-pill status-${order.status}`}>
            {order.status}
          </span>
        </div>
      </div>
      <div className="confirmation-actions">
        {order.status === "pending" && (
          <button
            type="button"
            className="checkout-button"
            onClick={() => onStatusChange("confirmed")}
            disabled={busy}
          >
            Confirm order
          </button>
        )}
        {order.status !== "cancelled" && (
          <button
            type="button"
            className="secondary-button"
            onClick={() => onStatusChange("cancelled")}
            disabled={busy}
          >
            Cancel order
          </button>
        )}
        <button type="button" className="text-button" onClick={onContinue}>
          Continue shopping
        </button>
      </div>
    </section>
  );
}

function formatMoney(amountCents: number): string {
  return currency.format(amountCents / 100);
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Something went wrong. Please try again.";
}
