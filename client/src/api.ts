export interface Product {
  id: number;
  name: string;
  description: string;
  priceCents: number;
  stock: number;
}

export interface CartLine {
  productId: number;
  name: string;
  unitPriceCents: number;
  quantity: number;
  lineTotalCents: number;
  availableStock: number;
}

export interface Cart {
  cartId: string;
  items: CartLine[];
  subtotalCents: number;
  totalCents: number;
}

export type OrderStatus = "pending" | "confirmed" | "cancelled";

export interface Order {
  id: string;
  status: OrderStatus;
  createdAt: string;
  items: Omit<CartLine, "availableStock">[];
  subtotalCents: number;
  totalCents: number;
}

interface ApiErrorBody {
  error: {
    code: string;
    message: string;
  };
}

export class ApiRequestError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "ApiRequestError";
  }
}

const apiBaseUrl = import.meta.env.VITE_API_URL ?? "";

export async function getProducts(): Promise<Product[]> {
  const response = await send<{ products: Product[] }>("/products");
  return response.products;
}

export function getCart(cartId?: string): Promise<Cart> {
  return send("/cart", { cartId });
}

export function setCartItem(
  cartId: string,
  productId: number,
  quantity: number,
): Promise<Cart> {
  return send(`/cart/items/${productId}`, {
    cartId,
    method: "PUT",
    body: { quantity },
  });
}

export function removeCartItem(
  cartId: string,
  productId: number,
): Promise<Cart> {
  return send(`/cart/items/${productId}`, {
    cartId,
    method: "DELETE",
  });
}

export function createOrder(cartId: string): Promise<Order> {
  return send("/orders", {
    cartId,
    method: "POST",
    body: {},
  });
}

export function changeOrderStatus(
  orderId: string,
  status: Exclude<OrderStatus, "pending">,
): Promise<Order> {
  return send(`/orders/${orderId}/status`, {
    method: "PATCH",
    body: { status },
  });
}

interface RequestOptions {
  cartId?: string;
  method?: string;
  body?: unknown;
}

async function send<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.cartId ? { "x-cart-id": options.cartId } : {}),
      ...(options.body !== undefined
        ? { "content-type": "application/json" }
        : {}),
    },
    ...(options.body !== undefined
      ? { body: JSON.stringify(options.body) }
      : {}),
  });

  const responseBody = (await response.json()) as T | ApiErrorBody;
  if (!response.ok) {
    const apiError = responseBody as ApiErrorBody;
    throw new ApiRequestError(
      apiError.error.message,
      apiError.error.code,
      response.status,
    );
  }

  return responseBody as T;
}
