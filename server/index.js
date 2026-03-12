require("dotenv").config();
const express = require("express");
const cors = require("cors");

const productsRoutes = require("./routes/products");
const inventoryRoutes = require("./routes/inventory");
const liveRoutes = require("./routes/live");
const analyticsRoutes = require("./routes/analytics");
const importsRoutes = require("./routes/imports");

const app = express();
const PORT = Number(process.env.PORT || 4000);

app.use(cors());
app.use(express.json({ limit: "2mb" }));

app.get("/health", (_req, res) => {
  res.json({ ok: true, service: "selleros-server" });
});

app.use("/products", productsRoutes);
app.use("/inventory", inventoryRoutes);
app.use("/live", liveRoutes);
app.use("/analytics", analyticsRoutes);
app.use("/imports", importsRoutes);

app.use((_req, res) => {
  res.status(404).json({ error: "Route not found." });
});

app.listen(PORT, () => {
  // eslint-disable-next-line no-console
  console.log(`SellerOS server listening on port ${PORT}`);
});
