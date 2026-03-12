const express = require("express");
const db = require("../db");

const router = express.Router();

async function findProductByScan(scanValue) {
  const result = await db.query("SELECT * FROM products WHERE upc = $1 OR sku = $1 LIMIT 1;", [
    scanValue,
  ]);
  return result.rows[0];
}

router.post("/update-stock", async (req, res) => {
  try {
    const { productId, stockQuantity } = req.body;
    if (!productId || stockQuantity === undefined) {
      return res.status(400).json({ error: "productId and stockQuantity are required." });
    }

    const result = await db.query(
      `
      UPDATE products
      SET stock_quantity = $1, updated_at = NOW()
      WHERE id = $2
      RETURNING *;
      `,
      [stockQuantity, productId]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ error: "Product not found." });
    }

    return res.json(result.rows[0]);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

router.post("/update-cost", async (req, res) => {
  try {
    const { productId, costPrice } = req.body;
    if (!productId || costPrice === undefined) {
      return res.status(400).json({ error: "productId and costPrice are required." });
    }

    const result = await db.query(
      `
      UPDATE products
      SET cost_price = $1, updated_at = NOW()
      WHERE id = $2
      RETURNING *;
      `,
      [costPrice, productId]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ error: "Product not found." });
    }

    return res.json(result.rows[0]);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

router.post("/scan-edit", async (req, res) => {
  try {
    const { scan, stockQuantity, costPrice } = req.body;

    if (!scan) {
      return res.status(400).json({ error: "scan is required." });
    }

    const product = await findProductByScan(scan);
    if (!product) {
      return res.status(404).json({ error: "Product not found for provided UPC/SKU." });
    }

    const result = await db.query(
      `
      UPDATE products
      SET
        stock_quantity = COALESCE($1, stock_quantity),
        cost_price = COALESCE($2, cost_price),
        updated_at = NOW()
      WHERE id = $3
      RETURNING *;
      `,
      [stockQuantity ?? null, costPrice ?? null, product.id]
    );

    return res.json(result.rows[0]);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

module.exports = router;
