exports.up = (pgm) => {
  pgm.createTable("products", {
    id: "id",
    name: { type: "text", notNull: true },
    description: { type: "text", notNull: true },
    price_cents: { type: "integer", notNull: true },
    stock: { type: "integer", notNull: true },
  });
  pgm.addConstraint("products", "products_price_cents_nonnegative", {
    check: "price_cents >= 0",
  });
  pgm.addConstraint("products", "products_stock_nonnegative", {
    check: "stock >= 0",
  });

  pgm.createTable("carts", {
    id: {
      type: "uuid",
      primaryKey: true,
      notNull: true,
      default: pgm.func("gen_random_uuid()"),
    },
    created_at: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });

  pgm.createTable(
    "cart_items",
    {
      cart_id: {
        type: "uuid",
        notNull: true,
        references: "carts",
        onDelete: "CASCADE",
      },
      product_id: {
        type: "integer",
        notNull: true,
        references: "products",
        onDelete: "RESTRICT",
      },
      quantity: { type: "integer", notNull: true },
    },
    { primaryKey: ["cart_id", "product_id"] },
  );
  pgm.addConstraint("cart_items", "cart_items_quantity_positive", {
    check: "quantity > 0",
  });
  pgm.createIndex("cart_items", "product_id");

  pgm.createTable("orders", {
    id: {
      type: "uuid",
      primaryKey: true,
      notNull: true,
      default: pgm.func("gen_random_uuid()"),
    },
    status: { type: "text", notNull: true },
    total_cents: { type: "integer", notNull: true },
    created_at: {
      type: "timestamptz",
      notNull: true,
      default: pgm.func("now()"),
    },
  });
  pgm.addConstraint("orders", "orders_status_valid", {
    check: "status IN ('pending', 'confirmed', 'cancelled')",
  });
  pgm.addConstraint("orders", "orders_total_cents_nonnegative", {
    check: "total_cents >= 0",
  });

  pgm.createTable("order_items", {
    id: "id",
    order_id: {
      type: "uuid",
      notNull: true,
      references: "orders",
      onDelete: "CASCADE",
    },
    product_id: {
      type: "integer",
      notNull: true,
      references: "products",
      onDelete: "RESTRICT",
    },
    quantity: { type: "integer", notNull: true },
    unit_price_cents: { type: "integer", notNull: true },
  });
  pgm.addConstraint("order_items", "order_items_quantity_positive", {
    check: "quantity > 0",
  });
  pgm.addConstraint("order_items", "order_items_unit_price_nonnegative", {
    check: "unit_price_cents >= 0",
  });
  pgm.addConstraint("order_items", "order_items_order_product_unique", {
    unique: ["order_id", "product_id"],
  });
  pgm.createIndex("order_items", "order_id");
  pgm.createIndex("order_items", "product_id");
};

exports.down = (pgm) => {
  pgm.dropTable("order_items");
  pgm.dropTable("orders");
  pgm.dropTable("cart_items");
  pgm.dropTable("carts");
  pgm.dropTable("products");
};
