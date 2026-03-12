const express = require("express");
const db = require("../db");
const {
  toCurrencyNumber,
  estimateLiveProfit,
  calculateFinalProfit,
} = require("../services/profitEngine");

const router = express.Router();

function roundCurrency(value) {
  return Number(toCurrencyNumber(value).toFixed(2));
}

async function updateSkuMetrics(client, productId, unitsSold, revenue, profit) {
  await client.query(
    `
    INSERT INTO sku_metrics (
      product_id,
      total_units_sold,
      total_revenue,
      total_profit,
      avg_sale_price,
      avg_profit
    )
    VALUES ($1, $2, $3, $4, $5, $6)
    ON CONFLICT (product_id)
    DO UPDATE SET
      total_units_sold = sku_metrics.total_units_sold + EXCLUDED.total_units_sold,
      total_revenue = sku_metrics.total_revenue + EXCLUDED.total_revenue,
      total_profit = sku_metrics.total_profit + EXCLUDED.total_profit,
      avg_sale_price =
        (sku_metrics.total_revenue + EXCLUDED.total_revenue) /
        NULLIF((sku_metrics.total_units_sold + EXCLUDED.total_units_sold), 0),
      avg_profit =
        (sku_metrics.total_profit + EXCLUDED.total_profit) /
        NULLIF((sku_metrics.total_units_sold + EXCLUDED.total_units_sold), 0),
      updated_at = NOW();
    `,
    [
      productId,
      unitsSold,
      roundCurrency(revenue),
      roundCurrency(profit),
      unitsSold ? roundCurrency(revenue / unitsSold) : 0,
      unitsSold ? roundCurrency(profit / unitsSold) : 0,
    ]
  );
}

async function refreshShowSummary(showId) {
  const showResult = await db.query(
    `
    SELECT
      s.*,
      COALESCE(SUM(CASE WHEN ss.status = 'sold' THEN ss.cost_at_sale ELSE 0 END), 0) AS cost_of_goods,
      COALESCE(SUM(CASE WHEN ss.status = 'sold' THEN ss.quantity ELSE 0 END), 0) AS units_sold
    FROM shows s
    LEFT JOIN show_sales ss ON ss.show_id = s.id
    WHERE s.id = $1
    GROUP BY s.id;
    `,
    [showId]
  );

  const show = showResult.rows[0];
  if (!show) return null;

  const costOfGoods = toCurrencyNumber(show.cost_of_goods);
  const finalProfitResult = calculateFinalProfit({
    revenue: show.total_revenue,
    costOfGoods,
    totalFees: show.total_fees,
    sellerPaidShipping: show.seller_paid_shipping,
    giveawayItemsCount: show.giveaway_items_count,
    giveawayCostPerItem: show.giveaway_cost_per_item,
  });

  await db.query(
    `
    UPDATE shows
    SET total_giveaway_cost = $1, net_profit = $2, updated_at = NOW()
    WHERE id = $3;
    `,
    [roundCurrency(finalProfitResult.giveawayCost), roundCurrency(finalProfitResult.netProfit), showId]
  );

  return {
    showId: show.id,
    showName: show.show_name,
    totalRevenue: roundCurrency(show.total_revenue),
    totalFees: roundCurrency(show.total_fees),
    sellerPaidShipping: roundCurrency(show.seller_paid_shipping),
    giveawayItemsCount: Number(show.giveaway_items_count || 0),
    giveawayCostPerItem: roundCurrency(show.giveaway_cost_per_item),
    totalGiveawayCost: roundCurrency(finalProfitResult.giveawayCost),
    costOfGoods: roundCurrency(costOfGoods),
    estimatedLiveProfit: roundCurrency(toCurrencyNumber(show.total_revenue) - costOfGoods),
    finalNetProfit: roundCurrency(finalProfitResult.netProfit),
    unitsSold: Number(show.units_sold || 0),
  };
}

router.post("/start-show", async (req, res) => {
  try {
    const { showName, userId = null, showDate = null } = req.body;
    if (!showName) {
      return res.status(400).json({ error: "showName is required." });
    }

    const showResult = await db.query(
      `
      INSERT INTO shows (show_name, user_id, show_date)
      VALUES ($1, $2, COALESCE($3, NOW()))
      RETURNING *;
      `,
      [showName, userId, showDate]
    );

    const summary = await refreshShowSummary(showResult.rows[0].id);
    return res.status(201).json({ show: showResult.rows[0], summary });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

router.post("/rerun", async (req, res) => {
  const client = await db.pool.connect();
  try {
    const { showId, productId, soldPrice } = req.body;
    if (!showId || !productId) {
      return res.status(400).json({ error: "showId and productId are required." });
    }

    await client.query("BEGIN");

    const productResult = await client.query("SELECT * FROM products WHERE id = $1 FOR UPDATE;", [
      productId,
    ]);
    const product = productResult.rows[0];

    if (!product) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Product not found." });
    }

    if (Number(product.stock_quantity) <= 0) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Product is out of stock." });
    }

    const salePrice = soldPrice !== undefined ? toCurrencyNumber(soldPrice) : toCurrencyNumber(product.msrp);
    const costAtSale = toCurrencyNumber(product.cost_price);
    const profitAmount = estimateLiveProfit(salePrice, costAtSale);

    const saleResult = await client.query(
      `
      INSERT INTO show_sales (show_id, product_id, sold_price, quantity, status, cost_at_sale, profit_amount)
      VALUES ($1, $2, $3, 1, 'sold', $4, $5)
      RETURNING *;
      `,
      [showId, productId, salePrice, costAtSale, roundCurrency(profitAmount)]
    );

    await client.query("UPDATE products SET stock_quantity = stock_quantity - 1, updated_at = NOW() WHERE id = $1;", [
      productId,
    ]);
    await client.query("UPDATE shows SET total_revenue = total_revenue + $1, updated_at = NOW() WHERE id = $2;", [
      salePrice,
      showId,
    ]);
    await updateSkuMetrics(client, productId, 1, salePrice, profitAmount);

    await client.query("COMMIT");
    const summary = await refreshShowSummary(showId);
    return res.json({ sale: saleResult.rows[0], summary });
  } catch (error) {
    await client.query("ROLLBACK");
    return res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

router.post("/not-sold", async (req, res) => {
  try {
    const { showId, productId, soldPrice = 0 } = req.body;
    if (!showId || !productId) {
      return res.status(400).json({ error: "showId and productId are required." });
    }

    const saleResult = await db.query(
      `
      INSERT INTO show_sales (show_id, product_id, sold_price, quantity, status, cost_at_sale, profit_amount)
      VALUES ($1, $2, $3, 1, 'not_sold', 0, 0)
      RETURNING *;
      `,
      [showId, productId, soldPrice]
    );

    const summary = await refreshShowSummary(showId);
    return res.status(201).json({ sale: saleResult.rows[0], summary });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

router.post("/bundle/start", async (req, res) => {
  try {
    const { showId } = req.body;
    if (!showId) return res.status(400).json({ error: "showId is required." });

    const bundleResult = await db.query(
      "INSERT INTO bundles (show_id, status) VALUES ($1, 'open') RETURNING *;",
      [showId]
    );
    return res.status(201).json(bundleResult.rows[0]);
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

router.post("/bundle/add-item", async (req, res) => {
  const client = await db.pool.connect();
  try {
    const { bundleId, productId, quantity = 1 } = req.body;
    if (!bundleId || !productId) {
      return res.status(400).json({ error: "bundleId and productId are required." });
    }

    await client.query("BEGIN");

    const bundleResult = await client.query("SELECT * FROM bundles WHERE id = $1 FOR UPDATE;", [bundleId]);
    const bundle = bundleResult.rows[0];
    if (!bundle) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Bundle not found." });
    }
    if (bundle.status !== "open") {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Bundle already completed." });
    }

    const productResult = await client.query("SELECT * FROM products WHERE id = $1;", [productId]);
    const product = productResult.rows[0];
    if (!product) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Product not found." });
    }

    const itemResult = await client.query(
      `
      INSERT INTO bundle_items (bundle_id, product_id, quantity, cost_snapshot)
      VALUES ($1, $2, $3, $4)
      ON CONFLICT (bundle_id, product_id)
      DO UPDATE SET
        quantity = bundle_items.quantity + EXCLUDED.quantity,
        cost_snapshot = EXCLUDED.cost_snapshot
      RETURNING *;
      `,
      [bundleId, productId, Number(quantity), toCurrencyNumber(product.cost_price)]
    );

    await client.query("COMMIT");
    return res.status(201).json({ item: itemResult.rows[0], product });
  } catch (error) {
    await client.query("ROLLBACK");
    return res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

router.post("/bundle/complete", async (req, res) => {
  const client = await db.pool.connect();
  try {
    const { bundleId, finalSalePrice } = req.body;
    if (!bundleId || finalSalePrice === undefined) {
      return res.status(400).json({ error: "bundleId and finalSalePrice are required." });
    }

    await client.query("BEGIN");

    const bundleResult = await client.query("SELECT * FROM bundles WHERE id = $1 FOR UPDATE;", [bundleId]);
    const bundle = bundleResult.rows[0];
    if (!bundle) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Bundle not found." });
    }
    if (bundle.status !== "open") {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Bundle is already completed." });
    }

    const itemsResult = await client.query(
      `
      SELECT
        bi.*,
        p.sku,
        p.name,
        p.stock_quantity
      FROM bundle_items bi
      JOIN products p ON p.id = bi.product_id
      WHERE bi.bundle_id = $1
      FOR UPDATE OF bi, p;
      `,
      [bundleId]
    );

    const items = itemsResult.rows;
    if (!items.length) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Bundle has no items." });
    }

    for (const item of items) {
      if (Number(item.stock_quantity) < Number(item.quantity)) {
        await client.query("ROLLBACK");
        return res.status(400).json({
          error: `Insufficient stock for SKU ${item.sku}.`,
        });
      }
    }

    const totalSalePrice = toCurrencyNumber(finalSalePrice);
    const totalCost = items.reduce(
      (sum, item) => sum + toCurrencyNumber(item.cost_snapshot) * Number(item.quantity),
      0
    );
    const totalUnits = items.reduce((sum, item) => sum + Number(item.quantity), 0);

    let remaining = roundCurrency(totalSalePrice);
    const saleRows = [];

    for (let index = 0; index < items.length; index += 1) {
      const item = items[index];
      const itemQty = Number(item.quantity);
      const itemCost = toCurrencyNumber(item.cost_snapshot) * itemQty;

      let allocatedSale = 0;
      if (index === items.length - 1) {
        allocatedSale = remaining;
      } else if (totalCost > 0) {
        allocatedSale = roundCurrency((itemCost / totalCost) * totalSalePrice);
      } else {
        allocatedSale = roundCurrency((itemQty / totalUnits) * totalSalePrice);
      }
      remaining = roundCurrency(remaining - allocatedSale);

      const itemProfit = roundCurrency(allocatedSale - itemCost);
      const saleResult = await client.query(
        `
        INSERT INTO show_sales (
          show_id, product_id, sold_price, quantity, status, cost_at_sale, profit_amount
        )
        VALUES ($1, $2, $3, $4, 'sold', $5, $6)
        RETURNING *;
        `,
        [bundle.show_id, item.product_id, allocatedSale, itemQty, roundCurrency(itemCost), itemProfit]
      );

      await client.query(
        "UPDATE products SET stock_quantity = stock_quantity - $1, updated_at = NOW() WHERE id = $2;",
        [itemQty, item.product_id]
      );
      await updateSkuMetrics(client, item.product_id, itemQty, allocatedSale, itemProfit);

      saleRows.push({
        ...saleResult.rows[0],
        sku: item.sku,
        name: item.name,
      });
    }

    await client.query(
      `
      UPDATE bundles
      SET
        final_sale_price = $1,
        status = 'completed',
        completed_at = NOW()
      WHERE id = $2;
      `,
      [totalSalePrice, bundleId]
    );

    await client.query("UPDATE shows SET total_revenue = total_revenue + $1, updated_at = NOW() WHERE id = $2;", [
      totalSalePrice,
      bundle.show_id,
    ]);

    await client.query("COMMIT");
    const summary = await refreshShowSummary(bundle.show_id);
    return res.json({
      bundleId: Number(bundleId),
      showId: bundle.show_id,
      finalSalePrice: roundCurrency(totalSalePrice),
      sales: saleRows,
      summary,
    });
  } catch (error) {
    await client.query("ROLLBACK");
    return res.status(500).json({ error: error.message });
  } finally {
    client.release();
  }
});

router.post("/end-show", async (req, res) => {
  try {
    const {
      showId,
      totalFees = null,
      sellerPaidShipping = null,
      giveawayItemsCount = null,
      giveawayCostPerItem = null,
    } = req.body;

    if (!showId) {
      return res.status(400).json({ error: "showId is required." });
    }

    await db.query(
      `
      UPDATE shows
      SET
        total_fees = COALESCE($1, total_fees),
        seller_paid_shipping = COALESCE($2, seller_paid_shipping),
        giveaway_items_count = COALESCE($3, giveaway_items_count),
        giveaway_cost_per_item = COALESCE($4, giveaway_cost_per_item),
        updated_at = NOW()
      WHERE id = $5;
      `,
      [totalFees, sellerPaidShipping, giveawayItemsCount, giveawayCostPerItem, showId]
    );

    const summary = await refreshShowSummary(showId);
    if (!summary) {
      return res.status(404).json({ error: "Show not found." });
    }

    return res.json({ message: "Show ended.", summary });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

module.exports = router;
