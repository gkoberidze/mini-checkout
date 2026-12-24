exports.up = (pgm) => {
  pgm.addConstraint("cart_items", "cart_items_cart_product_unique", {
    unique: ["cart_id", "product_id"],
  });
};

exports.down = (pgm) => {
  pgm.dropConstraint("cart_items", "cart_items_cart_product_unique");
};
