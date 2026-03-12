# SellerOS MVP

SellerOS is a full-stack MVP for Whatnot sellers:

- Chrome extension side panel for live operations
- Node/Express/PostgreSQL backend for inventory, live sales, bundles, and analytics

## Tech stack

- Chrome Extension (Manifest V3)
- Vanilla HTML/CSS/JavaScript
- Node.js + Express
- PostgreSQL

## Project structure

```txt
/server
  index.js
  db.js
  schema.sql
  package.json
  /routes
    products.js
    inventory.js
    live.js
    analytics.js
    imports.js
  /services
    profitEngine.js
    reorderEngine.js
    csvParser.js

/extension
  manifest.json
  background.js
  popup.html
  popup.js
  sidepanel.html
  sidepanel.css
  sidepanel.js
```

## Features included

### 1) Live seller side panel

- Start/end show
- Live KPI cards:
  - Revenue
  - Estimated live profit
  - Units sold
- Modes:
  - Live Mode
  - Bundle Mode
  - Inventory Mode
- Input: **Scan UPC or Enter SKU**

### 2) Product card after scan

Displays:

- Product name, brand, category
- Stock remaining
- Cost price
- MSRP
- Re-run threshold
- Category-specific details from `notes_json`:
  - Fragrance: top/middle/base notes
  - Skincare: key benefits, hero ingredients
  - Makeup: finish type, key benefits
- Quick pitch line (`notes_json.quick_pitch` fallback included)

### 3) Action buttons

- **Re-Run**: records sale + reduces inventory
- **Not Sold**: records status `not_sold` (excluded from sold analytics)
- **Bundle**: add scanned items to active bundle
- **Edit Inventory**: update stock and/or cost from scan

### 4) Database tables

Schema includes:

- `users`
- `products`
- `shows`
- `show_sales`
- `bundles`
- `bundle_items`
- `sku_metrics`

And required fields for products/shows/show_sales are present.

### 5) API routes

Products:

- `POST /products`
- `GET /products`
- `GET /products/upc/:upc`
- `PUT /products/:id`
- `DELETE /products/:id`

Inventory:

- `POST /inventory/update-stock`
- `POST /inventory/update-cost`
- `POST /inventory/scan-edit`

Live:

- `POST /live/start-show`
- `POST /live/rerun`
- `POST /live/not-sold`
- `POST /live/bundle/start`
- `POST /live/bundle/add-item`
- `POST /live/bundle/complete`
- `POST /live/end-show`

Analytics:

- `GET /analytics/show/:id`
- `GET /analytics/top-products/:showId` (ranked by total profit)
- `GET /analytics/sku/:productId` (average sale/profit per SKU)
- `GET /analytics/low-stock`
- `GET /analytics/reorder-recommendations/:showId`

Imports:

- `POST /imports/csv` (optional fee/shipping/giveaway reconciliation)

### 6) Business logic implemented

- Top products ranked by **total profit**
- Average sale/profit per SKU supported
- Estimated live profit: `sale price - cost`
- Final show profit:
  - `revenue - COGS - fees - seller paid shipping - giveaway cost`
- Giveaway cost:
  - `giveaway_items_count * giveaway_cost_per_item`

## Setup

## 1) Create database

```bash
createdb selleros
```

Or create it manually in PostgreSQL.

## 2) Apply schema

```bash
psql -d selleros -f server/schema.sql
```

## 3) Start backend

```bash
cd server
npm install
npm run dev
```

Default server: `http://localhost:4000`

You can configure DB via environment variables:

- `PGHOST`
- `PGPORT`
- `PGUSER`
- `PGPASSWORD`
- `PGDATABASE`
- or `DATABASE_URL`

## 4) Load extension

1. Open Chrome -> `chrome://extensions`
2. Enable **Developer mode**
3. Click **Load unpacked**
4. Select the `/extension` directory
5. Pin SellerOS and click it -> **Open Side Panel**

## Example product payload

```json
{
  "sku": "SKU-1001",
  "upc": "012345678901",
  "name": "Velvet Rose Eau de Parfum",
  "brand": "Lumiere",
  "category": "fragrance",
  "costPrice": 18.5,
  "msrp": 52,
  "stockQuantity": 24,
  "rerunPriceThreshold": 28,
  "notesJson": {
    "top_notes": "Pear, Bergamot",
    "middle_notes": "Rose, Jasmine",
    "base_notes": "Amber, Musk",
    "quick_pitch": "Luxury floral profile with long wear and gift-ready appeal."
  }
}
```

## Notes

- MVP intentionally keeps architecture simple.
- CSV import is optional and intended for post-show fee reconciliation.
