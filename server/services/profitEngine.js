function toCurrencyNumber(value) {
  const parsed = Number(value || 0);
  if (Number.isNaN(parsed)) return 0;
  return parsed;
}

function estimateLiveProfit(salePrice, costPrice) {
  return toCurrencyNumber(salePrice) - toCurrencyNumber(costPrice);
}

function calculateGiveawayCost(giveawayItemsCount, giveawayCostPerItem) {
  return toCurrencyNumber(giveawayItemsCount) * toCurrencyNumber(giveawayCostPerItem);
}

function calculateFinalProfit({
  revenue = 0,
  costOfGoods = 0,
  totalFees = 0,
  sellerPaidShipping = 0,
  giveawayItemsCount = 0,
  giveawayCostPerItem = 0,
}) {
  const giveawayCost = calculateGiveawayCost(giveawayItemsCount, giveawayCostPerItem);
  const netProfit =
    toCurrencyNumber(revenue) -
    toCurrencyNumber(costOfGoods) -
    toCurrencyNumber(totalFees) -
    toCurrencyNumber(sellerPaidShipping) -
    giveawayCost;

  return {
    giveawayCost,
    netProfit,
  };
}

module.exports = {
  toCurrencyNumber,
  estimateLiveProfit,
  calculateGiveawayCost,
  calculateFinalProfit,
};
