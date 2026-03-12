function roundToInt(value) {
  return Math.max(0, Math.round(Number(value || 0)));
}

function buildReorderRecommendations(rows) {
  return rows
    .map((row) => {
      const unitsSold = Number(row.units_sold || 0);
      const stock = Number(row.stock_quantity || 0);
      const avgProfit = Number(row.avg_profit || 0);
      const suggestedOrderQty = roundToInt(Math.max(unitsSold, 4) - stock);

      let priority = "low";
      if (stock <= 1 || unitsSold >= 8) priority = "high";
      else if (stock <= 3 || unitsSold >= 4) priority = "medium";

      return {
        productId: row.product_id,
        sku: row.sku,
        name: row.name,
        stockQuantity: stock,
        unitsSold,
        avgProfit,
        suggestedOrderQty,
        priority,
        reason:
          stock <= 2
            ? "Stock is low while item is moving."
            : "Performance indicates restock opportunity.",
      };
    })
    .filter((item) => item.suggestedOrderQty > 0)
    .sort((a, b) => {
      const priorityRank = { high: 3, medium: 2, low: 1 };
      if (priorityRank[a.priority] !== priorityRank[b.priority]) {
        return priorityRank[b.priority] - priorityRank[a.priority];
      }
      return b.avgProfit - a.avgProfit;
    });
}

module.exports = {
  buildReorderRecommendations,
};
