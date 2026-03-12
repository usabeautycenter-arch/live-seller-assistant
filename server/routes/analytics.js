const express = require("express");
const db = require("../db");
const { buildReorderRecommendations } = require("../services/reorderEngine");
const { toCurrencyNumber } = require("../services/profitEngine");

const router = express.Router();

function roundCurrency(value) {
  return Number(toCurrencyNumber(value).toFixed(2));
}

router.get("/show/:id", async (req, res) => {
  try {
    const { id } = req.params;

    const showResult = await db.query(
      `
      SELECT
        s.*,
        COALESCE(SUM(CASE WHEN ss.status = 'sold' THEN ss.sold_price ELSE 0 END), 0) AS sold_revenue,
        COALESCE(SUM(CASE WHEN ss.status = 'sold' THEN ss.cost_at_sale ELSE 0 END), 0) AS cost_of_goods,
        COALESCE(SUM(CASE WHEN ss.status = 'sold' THEN ss.profit_amount ELSE 0 END), 0) AS sold_profit,
        COALESCE(SUM(CASE WHEN ss.status = 'sold' THEN ss.quantity ELSE 0 END), 0) AS sold_units
      FROM shows s
      LEFT JOIN show_sales ss ON ss.show_id = s.id
      WHERE s.id = $1
      GROUP BY s.id;
      `,
      [id]
    );

    const show = showResult.rows[0];
    if (!show) return res.status(404).json({ error: "Show not found." });

    const skuBreakdownResult = await db.query(
      `
      SELECT
        p.id AS product_id,
        p.sku,
        p.name,
        SUM(ss.quantity) AS units_sold,
        SUM(ss.sold_price) AS total_revenue,
        SUM(ss.profit_amount) AS total_profit,
        SUM(ss.sold_price) / NULLIF(SUM(ss.quantity), 0) AS avg_sale_per_sku,
        SUM(ss.profit_amount) / NULLIF(SUM(ss.quantity), 0) AS avg_profit_per_sku
      FROM show_sales ss
      JOIN products p ON p.id = ss.product_id
      WHERE ss.show_id = $1 AND ss.status = 'sold'
      GROUP BY p.id, p.sku, p.name
      ORDER BY total_profit DESC;
      `,
      [id]
    );

    return res.json({
      showId: show.id,
      showName: show.show_name,
      showDate: show.show_date,
      totalRevenue: roundCurrency(show.total_revenue),
      totalFees: roundCurrency(show.total_fees),
      sellerPaidShipping: roundCurrency(show.seller_paid_shipping),
      giveawayItemsCount: Number(show.giveaway_items_count || 0),
      giveawayCostPerItem: roundCurrency(show.giveaway_cost_per_item),
      totalGiveawayCost: roundCurrency(show.total_giveaway_cost),
      costOfGoods: roundCurrency(show.cost_of_goods),
      soldUnits: Number(show.sold_units || 0),
      estimatedLiveProfit: roundCurrency(show.sold_revenue - show.cost_of_goods),
      finalNetProfit: roundCurrency(show.net_profit),
      skuBreakdown: skuBreakdownResult.rows.map((row) => ({
        productId: row.product_id,
        sku: row.sku,
        name: row.name,
        unitsSold: Number(row.units_sold || 0),
        totalRevenue: roundCurrency(row.total_revenue),
        totalProfit: roundCurrency(row.total_profit),
        avgSalePerSku: roundCurrency(row.avg_sale_per_sku),
        avgProfitPerSku: roundCurrency(row.avg_profit_per_sku),
      })),
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

router.get("/top-products/:showId", async (req, res) => {
  try {
    const { showId } = req.params;
    const result = await db.query(
      `
      SELECT
        p.id AS product_id,
        p.sku,
        p.name,
        p.brand,
        SUM(ss.quantity) AS units_sold,
        SUM(ss.sold_price) AS total_revenue,
        SUM(ss.profit_amount) AS total_profit
      FROM show_sales ss
      JOIN products p ON p.id = ss.product_id
      WHERE ss.show_id = $1 AND ss.status = 'sold'
      GROUP BY p.id, p.sku, p.name, p.brand
      ORDER BY total_profit DESC, total_revenue DESC;
      `,
      [showId]
    );

    return res.json(
      result.rows.map((row) => ({
        productId: row.product_id,
        sku: row.sku,
        name: row.name,
        brand: row.brand,
        unitsSold: Number(row.units_sold || 0),
        totalRevenue: roundCurrency(row.total_revenue),
        totalProfit: roundCurrency(row.total_profit),
      }))
    );
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

router.get("/sku/:productId", async (req, res) => {
  try {
    const { productId } = req.params;

    const productResult = await db.query("SELECT id, sku, name FROM products WHERE id = $1;", [productId]);
    const product = productResult.rows[0];
    if (!product) return res.status(404).json({ error: "Product not found." });

    const metricResult = await db.query("SELECT * FROM sku_metrics WHERE product_id = $1;", [productId]);
    const fallbackResult = await db.query(
      `
      SELECT
        COALESCE(SUM(quantity), 0) AS total_units_sold,
        COALESCE(SUM(sold_price), 0) AS total_revenue,
        COALESCE(SUM(profit_amount), 0) AS total_profit
      FROM show_sales
      WHERE product_id = $1 AND status = 'sold';
      `,
      [productId]
    );

    const metric = metricResult.rows[0] || fallbackResult.rows[0];
    const totalUnits = Number(metric.total_units_sold || 0);
    const totalRevenue = toCurrencyNumber(metric.total_revenue);
    const totalProfit = toCurrencyNumber(metric.total_profit);

    return res.json({
      productId: product.id,
      sku: product.sku,
      name: product.name,
      totalUnitsSold: totalUnits,
      totalRevenue: roundCurrency(totalRevenue),
      totalProfit: roundCurrency(totalProfit),
      avgSalePerSku: totalUnits ? roundCurrency(totalRevenue / totalUnits) : 0,
      avgProfitPerSku: totalUnits ? roundCurrency(totalProfit / totalUnits) : 0,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

router.get("/low-stock", async (_req, res) => {
  try {
    const result = await db.query(
      `
      SELECT
        id,
        sku,
        upc,
        name,
        brand,
        stock_quantity,
        rerun_price_threshold
      FROM products
      WHERE stock_quantity <= 5
      ORDER BY stock_quantity ASC, name ASC;
      `
    );

    return res.json(result.rows);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

router.get("/reorder-recommendations/:showId", async (req, res) => {
  try {
    const { showId } = req.params;

    const result = await db.query(
      `
      WITH show_perf AS (
        SELECT
          ss.product_id,
          SUM(ss.quantity) AS units_sold
        FROM show_sales ss
        WHERE ss.show_id = $1 AND ss.status = 'sold'
        GROUP BY ss.product_id
      )
      SELECT
        p.id AS product_id,
        p.sku,
        p.name,
        p.stock_quantity,
        COALESCE(sp.units_sold, 0) AS units_sold,
        COALESCE(sm.avg_profit, 0) AS avg_profit
      FROM products p
      LEFT JOIN show_perf sp ON sp.product_id = p.id
      LEFT JOIN sku_metrics sm ON sm.product_id = p.id
      WHERE p.stock_quantity <= 5 OR COALESCE(sp.units_sold, 0) > 0
      ORDER BY COALESCE(sp.units_sold, 0) DESC, COALESCE(sm.avg_profit, 0) DESC;
      `,
      [showId]
    );

    const recommendations = buildReorderRecommendations(result.rows);
    return res.json(recommendations);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

module.exports = router;
