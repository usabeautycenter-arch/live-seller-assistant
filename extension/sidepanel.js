const state = {
  apiBase: "http://localhost:4000",
  mode: "live",
  currentShowId: null,
  currentShowName: "",
  revenue: 0,
  estimatedProfit: 0,
  unitsSold: 0,
  scannedProduct: null,
  activeBundleId: null,
  bundleItems: [],
};

const showNameLabel = document.getElementById("showNameLabel");
const revenueValue = document.getElementById("revenueValue");
const profitValue = document.getElementById("profitValue");
const unitsValue = document.getElementById("unitsValue");
const statusText = document.getElementById("statusText");
const productCard = document.getElementById("productCard");
const bundleItemsList = document.getElementById("bundleItemsList");
const bundleStatusLabel = document.getElementById("bundleStatusLabel");

const scanInput = document.getElementById("scanInput");
const salePriceInput = document.getElementById("salePriceInput");
const bundlePriceInput = document.getElementById("bundlePriceInput");
const inventoryStockInput = document.getElementById("inventoryStockInput");
const inventoryCostInput = document.getElementById("inventoryCostInput");

const startShowBtn = document.getElementById("startShowBtn");
const endShowBtn = document.getElementById("endShowBtn");
const scanBtn = document.getElementById("scanBtn");
const rerunBtn = document.getElementById("rerunBtn");
const notSoldBtn = document.getElementById("notSoldBtn");
const bundleBtn = document.getElementById("bundleBtn");
const editInventoryBtn = document.getElementById("editInventoryBtn");
const completeBundleBtn = document.getElementById("completeBundleBtn");

function formatMoney(value) {
  return `$${Number(value || 0).toFixed(2)}`;
}

function toNumberOrUndefined(value) {
  if (value === "" || value === undefined || value === null) return undefined;
  const parsed = Number(value);
  if (Number.isNaN(parsed)) return undefined;
  return parsed;
}

function setStatus(message, type = "neutral") {
  statusText.textContent = message;
  statusText.classList.remove("success", "error");
  if (type === "success") statusText.classList.add("success");
  if (type === "error") statusText.classList.add("error");
}

function updateMetrics(summary) {
  if (!summary) return;
  state.revenue = Number(summary.totalRevenue || 0);
  state.estimatedProfit = Number(summary.estimatedLiveProfit || 0);
  state.unitsSold = Number(summary.unitsSold || 0);

  revenueValue.textContent = formatMoney(state.revenue);
  profitValue.textContent = formatMoney(state.estimatedProfit);
  unitsValue.textContent = String(state.unitsSold);
}

function updateShowLabel() {
  showNameLabel.textContent = state.currentShowName || "No active show";
}

function categoryDetailRows(product) {
  const notes = product.notes_json || {};
  const category = (product.category || "").toLowerCase();

  if (category === "fragrance") {
    return [
      ["Top Notes", notes.top_notes || "-"],
      ["Middle Notes", notes.middle_notes || "-"],
      ["Base Notes", notes.base_notes || "-"],
    ];
  }

  if (category === "skincare") {
    return [
      ["Key Benefits", notes.key_benefits || "-"],
      ["Hero Ingredients", notes.hero_ingredients || "-"],
    ];
  }

  if (category === "makeup") {
    return [
      ["Finish Type", notes.finish_type || "-"],
      ["Key Benefits", notes.key_benefits || "-"],
    ];
  }

  return [["Details", notes.description || "-"]];
}

function getPitchLine(product) {
  const notes = product.notes_json || {};
  if (notes.quick_pitch) return notes.quick_pitch;
  return `${product.brand || "This"} ${product.name} is a crowd favorite with strong value at this price.`;
}

function renderProductCard(product) {
  if (!product) {
    productCard.className = "product-card empty";
    productCard.innerHTML = "<p>Scan an item to view product details.</p>";
    return;
  }

  const detailHtml = categoryDetailRows(product)
    .map(([label, value]) => `<div><span class="secondary">${label}:</span> ${value}</div>`)
    .join("");

  productCard.className = "product-card";
  productCard.innerHTML = `
    <h3>${product.name}</h3>
    <div class="product-meta">
      <div><span class="secondary">Brand:</span> ${product.brand || "-"}</div>
      <div><span class="secondary">Category:</span> ${product.category || "-"}</div>
      <div><span class="secondary">Stock:</span> ${product.stock_quantity}</div>
      <div><span class="secondary">Cost:</span> ${formatMoney(product.cost_price)}</div>
      <div><span class="secondary">MSRP:</span> ${formatMoney(product.msrp)}</div>
      <div><span class="secondary">Re-Run Threshold:</span> ${formatMoney(
        product.rerun_price_threshold
      )}</div>
      ${detailHtml}
    </div>
    <div class="pitch">${getPitchLine(product)}</div>
  `;
}

function renderBundleList() {
  bundleItemsList.innerHTML = "";
  if (!state.bundleItems.length) {
    bundleItemsList.innerHTML = `<li class="secondary">No items added.</li>`;
  } else {
    state.bundleItems.forEach((item) => {
      const li = document.createElement("li");
      li.textContent = `${item.name} (${item.sku}) x${item.quantity}`;
      bundleItemsList.appendChild(li);
    });
  }

  bundleStatusLabel.textContent = state.activeBundleId
    ? `Bundle #${state.activeBundleId} active`
    : "No active bundle";
}

function setMode(mode) {
  state.mode = mode;
  document.querySelectorAll(".mode-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === mode);
  });
  setStatus(`Mode: ${mode}`, "success");
}

async function request(path, options = {}) {
  const response = await fetch(`${state.apiBase}${path}`, {
    headers: { "Content-Type": "application/json" },
    ...options,
  });
  const payload = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(payload.error || `Request failed (${response.status})`);
  }
  return payload;
}

async function findProduct(scanValue) {
  try {
    return await request(`/products/upc/${encodeURIComponent(scanValue)}`);
  } catch (_error) {
    const list = await request(`/products?sku=${encodeURIComponent(scanValue)}`);
    if (!Array.isArray(list)) return null;
    const exact = list.find(
      (item) => (item.sku || "").toLowerCase() === scanValue.toLowerCase() || item.upc === scanValue
    );
    return exact || list[0] || null;
  }
}

async function handleScan() {
  const value = scanInput.value.trim();
  if (!value) return;

  try {
    const product = await findProduct(value);
    if (!product) {
      setStatus("Product not found.", "error");
      return;
    }

    state.scannedProduct = product;
    renderProductCard(product);
    salePriceInput.value = Number(product.msrp || 0).toFixed(2);
    inventoryCostInput.value = Number(product.cost_price || 0).toFixed(2);
    inventoryStockInput.value = String(product.stock_quantity || 0);
    setStatus(`Loaded ${product.name}`, "success");
  } catch (error) {
    setStatus(error.message, "error");
  }
}

async function startShow() {
  const showName = prompt("Enter show name:");
  if (!showName) return;

  try {
    const payload = await request("/live/start-show", {
      method: "POST",
      body: JSON.stringify({ showName }),
    });
    state.currentShowId = payload.show.id;
    state.currentShowName = payload.show.show_name;
    updateShowLabel();
    updateMetrics(payload.summary);
    setStatus("Show started.", "success");
  } catch (error) {
    setStatus(error.message, "error");
  }
}

async function endShow() {
  if (!state.currentShowId) {
    setStatus("Start a show first.", "error");
    return;
  }

  const totalFees = toNumberOrUndefined(prompt("Total platform fees (optional):", "0"));
  const shipping = toNumberOrUndefined(prompt("Seller paid shipping (optional):", "0"));
  const giveawayCount = toNumberOrUndefined(prompt("Giveaway item count (optional):", "0"));
  const giveawayCost = toNumberOrUndefined(prompt("Giveaway cost per item (optional):", "0"));

  try {
    const payload = await request("/live/end-show", {
      method: "POST",
      body: JSON.stringify({
        showId: state.currentShowId,
        totalFees,
        sellerPaidShipping: shipping,
        giveawayItemsCount: giveawayCount,
        giveawayCostPerItem: giveawayCost,
      }),
    });
    updateMetrics(payload.summary);
    setStatus(`Show ended. Final profit ${formatMoney(payload.summary.finalNetProfit)}`, "success");
  } catch (error) {
    setStatus(error.message, "error");
  }
}

async function markRerunSale() {
  if (!state.currentShowId) return setStatus("Start a show first.", "error");
  if (!state.scannedProduct) return setStatus("Scan a product first.", "error");

  const soldPrice = toNumberOrUndefined(salePriceInput.value);
  try {
    const payload = await request("/live/rerun", {
      method: "POST",
      body: JSON.stringify({
        showId: state.currentShowId,
        productId: state.scannedProduct.id,
        soldPrice,
      }),
    });
    updateMetrics(payload.summary);
    state.scannedProduct.stock_quantity = Number(state.scannedProduct.stock_quantity || 0) - 1;
    renderProductCard(state.scannedProduct);
    setStatus("Sale recorded and inventory reduced.", "success");
  } catch (error) {
    setStatus(error.message, "error");
  }
}

async function markNotSold() {
  if (!state.currentShowId) return setStatus("Start a show first.", "error");
  if (!state.scannedProduct) return setStatus("Scan a product first.", "error");

  try {
    await request("/live/not-sold", {
      method: "POST",
      body: JSON.stringify({
        showId: state.currentShowId,
        productId: state.scannedProduct.id,
      }),
    });
    setStatus("Marked as not sold (excluded from analytics).", "success");
  } catch (error) {
    setStatus(error.message, "error");
  }
}

async function addBundleItem() {
  if (!state.currentShowId) return setStatus("Start a show first.", "error");
  if (!state.scannedProduct) return setStatus("Scan a product first.", "error");

  try {
    if (!state.activeBundleId) {
      const bundle = await request("/live/bundle/start", {
        method: "POST",
        body: JSON.stringify({ showId: state.currentShowId }),
      });
      state.activeBundleId = bundle.id;
    }

    await request("/live/bundle/add-item", {
      method: "POST",
      body: JSON.stringify({
        bundleId: state.activeBundleId,
        productId: state.scannedProduct.id,
        quantity: 1,
      }),
    });

    const existing = state.bundleItems.find((item) => item.productId === state.scannedProduct.id);
    if (existing) {
      existing.quantity += 1;
    } else {
      state.bundleItems.push({
        productId: state.scannedProduct.id,
        sku: state.scannedProduct.sku,
        name: state.scannedProduct.name,
        quantity: 1,
      });
    }
    renderBundleList();
    setStatus("Added item to bundle.", "success");
  } catch (error) {
    setStatus(error.message, "error");
  }
}

async function completeBundle() {
  if (!state.activeBundleId) return setStatus("No active bundle.", "error");
  const finalSalePrice = toNumberOrUndefined(bundlePriceInput.value);
  if (finalSalePrice === undefined) return setStatus("Enter bundle final price.", "error");

  try {
    const payload = await request("/live/bundle/complete", {
      method: "POST",
      body: JSON.stringify({
        bundleId: state.activeBundleId,
        finalSalePrice,
      }),
    });
    updateMetrics(payload.summary);
    state.activeBundleId = null;
    state.bundleItems = [];
    renderBundleList();
    bundlePriceInput.value = "";
    setStatus("Bundle sale completed.", "success");
  } catch (error) {
    setStatus(error.message, "error");
  }
}

async function editInventory() {
  const scan = scanInput.value.trim() || state.scannedProduct?.sku || state.scannedProduct?.upc;
  if (!scan) return setStatus("Scan or enter SKU/UPC first.", "error");

  const stockQuantity = toNumberOrUndefined(inventoryStockInput.value);
  const costPrice = toNumberOrUndefined(inventoryCostInput.value);

  try {
    const updated = await request("/inventory/scan-edit", {
      method: "POST",
      body: JSON.stringify({ scan, stockQuantity, costPrice }),
    });
    state.scannedProduct = updated;
    renderProductCard(updated);
    setStatus("Inventory updated.", "success");
  } catch (error) {
    setStatus(error.message, "error");
  }
}

function bindEvents() {
  startShowBtn.addEventListener("click", startShow);
  endShowBtn.addEventListener("click", endShow);
  scanBtn.addEventListener("click", handleScan);
  scanInput.addEventListener("keydown", (event) => {
    if (event.key === "Enter") handleScan();
  });

  rerunBtn.addEventListener("click", markRerunSale);
  notSoldBtn.addEventListener("click", markNotSold);
  bundleBtn.addEventListener("click", addBundleItem);
  completeBundleBtn.addEventListener("click", completeBundle);
  editInventoryBtn.addEventListener("click", editInventory);

  document.querySelectorAll(".mode-btn").forEach((button) => {
    button.addEventListener("click", () => setMode(button.dataset.mode));
  });
}

function initialize() {
  chrome.runtime.sendMessage({ type: "GET_API_BASE" }, (response) => {
    if (response?.apiBase) state.apiBase = response.apiBase;
  });
  updateShowLabel();
  updateMetrics({
    totalRevenue: 0,
    estimatedLiveProfit: 0,
    unitsSold: 0,
  });
  renderProductCard(null);
  renderBundleList();
  bindEvents();
}

initialize();
