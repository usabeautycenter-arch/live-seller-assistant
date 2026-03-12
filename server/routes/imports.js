const express = require("express");
const db = require("../db");
const { parseCSV } = require("../services/csvParser");
const { toCurrencyNumber, calculateFinalProfit } = require("../services/profitEngine");

const router = express.Router();

function toInt(value) {
  const parsed = Number(value);
  if (Number.isNaN(parsed)) return 0;
  return Math.trunc(parsed);
}

router.post("/csv", async (req, res) => {
  try {
    const { csvText } = req.body;
    if (!csvText) return res.status(400).json({ error: "csvText is required." });

    const rows = parseCSV(csvText);
    if (!rows.length) return res.status(400).json({ error: "No rows found in CSV payload." });

    const results = [];
    for (const row of rows) {
      const showId = row.show_id || row.showId || row.id;
      if (!showId) continue;

      const fee = toCurrencyNumber(row.total_fees || row.totalFees);
      const shipping = toCurrencyNumber(row.seller_paid_shipping || row.sellerPaidShipping);
      const giveawayItemsCount = toInt(row.giveaway_items_count || row.giveawayItemsCount);
      const giveawayCostPerItem = toCurrencyNumber(
        row.giveaway_cost_per_item || row.giveawayCostPerItem
      );

      await db.query(
        `
        UPDATE shows
        SET
          total_fees = $1,
          seller_paid_shipping = $2,
          giveaway_items_count = $3,
          giveaway_cost_per_item = $4,
          updated_at = NOW()
        WHERE id = $5;
        `,
        [fee, shipping, giveawayItemsCount, giveawayCostPerItem, showId]
      );

      const showResult = await db.query("SELECT * FROM shows WHERE id = $1;", [showId]);
      if (!showResult.rows[0]) continue;

      const cogsResult = await db.query(
        `
        SELECT COALESCE(SUM(cost_at_sale), 0) AS cost_of_goods
        FROM show_sales
        WHERE show_id = $1 AND status = 'sold';
        `,
        [showId]
      );

      const show = showResult.rows[0];
      const costOfGoods = toCurrencyNumber(cogsResult.rows[0].cost_of_goods);

      const finalProfit = calculateFinalProfit({
        revenue: show.total_revenue,
        costOfGoods,
        totalFees: show.total_fees,
        sellerPaidShipping: show.seller_paid_shipping,
        giveawayItemsCount: show.giveaway_items_count,
        giveawayCostPerItem: show.giveaway_cost_per_item,
      });

      const updatedResult = await db.query(
        `
        UPDATE shows
        SET total_giveaway_cost = $1, net_profit = $2, updated_at = NOW()
        WHERE id = $3
        RETURNING *;
        `,
        [finalProfit.giveawayCost, finalProfit.netProfit, showId]
      );

      results.push(updatedResult.rows[0]);
    }

    return res.json({
      importedRows: rows.length,
      reconciledShows: results.length,
      shows: results,
    });
  } catch (error) {
    return res.status(500).json({ error: error.message });
  }
});

module.exports = router;
