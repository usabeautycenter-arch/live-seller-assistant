const express = require("express");
const db = require("../db");

const router = express.Router();

router.post("/", async (req, res) => {
  try {
    const {
      userId = null,
      sku,
      upc = null,
      name,
      brand = null,
      category = "other",
      costPrice = 0,
      msrp = 0,
      stockQuantity = 0,
      notesJson = {},
      rerunPriceThreshold = 0,
    } = req.body;

    if (!sku || !name) {
      return res.status(400).json({ error: "sku and name are required." });
    }

    const query = `
      INSERT INTO products (
        user_id, sku, upc, name, brand, category, cost_price, msrp, stock_quantity,
        notes_json, rerun_price_threshold
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,$11)
      RETURNING *;
    `;

    const values = [
      userId,
      sku,
      upc,
      name,
      brand,
      category,
      costPrice,
      msrp,
      stockQuantity,
      JSON.stringify(notesJson || {}),
      rerunPriceThreshold,
    ];

    const result = await db.query(query, values);
    return res.status(201).json(result.rows[0]);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

router.get("/", async (req, res) => {
  try {
    const { sku, upc, search } = req.query;
    const clauses = [];
    const values = [];

    if (sku) {
      values.push(sku);
      clauses.push(`sku ILIKE $${values.length}`);
    }

    if (upc) {
      values.push(upc);
      clauses.push(`upc = $${values.length}`);
    }

    if (search) {
      values.push(`%${search}%`);
      clauses.push(
        `(name ILIKE $${values.length} OR sku ILIKE $${values.length} OR upc ILIKE $${values.length})`
      );
    }

    const whereClause = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
    const query = `SELECT * FROM products ${whereClause} ORDER BY created_at DESC;`;
    const result = await db.query(query, values);
    return res.json(result.rows);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

router.get("/upc/:upc", async (req, res) => {
  try {
    const { upc } = req.params;
    const result = await db.query(
      "SELECT * FROM products WHERE upc = $1 OR sku = $1 LIMIT 1;",
      [upc]
    );

    if (!result.rows[0]) {
      return res.status(404).json({ error: "Product not found." });
    }

    return res.json(result.rows[0]);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

router.put("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const {
      sku,
      upc,
      name,
      brand,
      category,
      costPrice,
      msrp,
      stockQuantity,
      notesJson,
      rerunPriceThreshold,
    } = req.body;

    const query = `
      UPDATE products
      SET
        sku = COALESCE($1, sku),
        upc = COALESCE($2, upc),
        name = COALESCE($3, name),
        brand = COALESCE($4, brand),
        category = COALESCE($5, category),
        cost_price = COALESCE($6, cost_price),
        msrp = COALESCE($7, msrp),
        stock_quantity = COALESCE($8, stock_quantity),
        notes_json = COALESCE($9::jsonb, notes_json),
        rerun_price_threshold = COALESCE($10, rerun_price_threshold),
        updated_at = NOW()
      WHERE id = $11
      RETURNING *;
    `;

    const values = [
      sku ?? null,
      upc ?? null,
      name ?? null,
      brand ?? null,
      category ?? null,
      costPrice ?? null,
      msrp ?? null,
      stockQuantity ?? null,
      notesJson ? JSON.stringify(notesJson) : null,
      rerunPriceThreshold ?? null,
      id,
    ];

    const result = await db.query(query, values);

    if (!result.rows[0]) {
      return res.status(404).json({ error: "Product not found." });
    }

    return res.json(result.rows[0]);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const result = await db.query("DELETE FROM products WHERE id = $1 RETURNING id;", [id]);

    if (!result.rows[0]) {
      return res.status(404).json({ error: "Product not found." });
    }

    return res.json({ success: true, id: Number(result.rows[0].id) });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

module.exports = router;
