-- What admins can change from the site: the commission, the delivery fee and the categories.

ALTER TABLE "site_settings"
  ADD COLUMN "commission_rate_bps" INTEGER NOT NULL DEFAULT 1000,
  ADD COLUMN "shipping_fee_cents" INTEGER NOT NULL DEFAULT 45000,
  ADD COLUMN "free_shipping_from_cents" INTEGER NOT NULL DEFAULT 1500000,
  ADD CONSTRAINT "site_settings_fees" CHECK (
    commission_rate_bps BETWEEN 0 AND 5000
    AND shipping_fee_cents BETWEEN 0 AND 1000000
    AND free_shipping_from_cents BETWEEN 0 AND 100000000
  );

-- Every order keeps the commission it was placed with. It was 10% until now.
ALTER TABLE "seller_orders" ADD COLUMN "commission_rate_bps" INTEGER NOT NULL DEFAULT 1000;
ALTER TABLE "seller_orders" ALTER COLUMN "commission_rate_bps" DROP DEFAULT;
ALTER TABLE "seller_orders" ADD CONSTRAINT "seller_orders_commission" CHECK (commission_rate_bps BETWEEN 0 AND 5000);

CREATE TYPE "CategoryGroup" AS ENUM ('TRADITIONAL', 'MODERN');
ALTER TYPE "PhotoPurpose" ADD VALUE 'CATEGORY_PHOTO';

CREATE TABLE "categories" (
    "slug" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "group" "CategoryGroup" NOT NULL,
    "position" INTEGER NOT NULL,
    "blurb" TEXT NOT NULL,
    "subcategories" TEXT[],
    "photo_id" TEXT NOT NULL,
    "photo_alt" TEXT NOT NULL,
    "sinhala" TEXT,

    CONSTRAINT "categories_pkey" PRIMARY KEY ("slug"),
    CONSTRAINT "categories_slug" CHECK (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$')
);
CREATE UNIQUE INDEX "categories_name_key" ON "categories"("name");

-- The categories the site starts with.
INSERT INTO "categories" ("slug", "name", "group", "position", "blurb", "subcategories", "photo_id", "photo_alt", "sinhala") VALUES
  ('wood-carvings', 'Wood Carvings', 'TRADITIONAL', 0, 'Raksha masks, carved elephants and ornaments from the southern coast.', ARRAY['Masks', 'Sculptures', 'Carved ornaments'], '1776335907878-83817653ee6b', 'Painted wooden Raksha mask with peacock feathers', 'වෙස් මුහුණු'),
  ('traditional-art', 'Traditional Art & Paintings', 'TRADITIONAL', 1, 'Cultural paintings and heritage artwork by island painters.', ARRAY['Cultural paintings', 'Heritage artwork'], '1541753866388-0b3c701627d3', 'Painter working on a landscape of a tree and a cliff', NULL),
  ('handloom-batik-lace', 'Handloom, Batik & Lace', 'TRADITIONAL', 2, 'Handloom cotton, wax-resist batik and Beeralu bobbin lace.', ARRAY['Handloom textiles', 'Batik', 'Beeralu lace'], '1745091951967-40a877a20616', 'Close-up of a brown lace border', 'බීරළු'),
  ('sri-lankan-handicrafts', 'Sri Lankan Handicrafts', 'TRADITIONAL', 3, 'Cane and bamboo, coconut shell and Dumbara weaving.', ARRAY['Cane and bamboo', 'Coconut shell', 'Dumbara weaving'], '1768902406144-a348c559c73c', 'Hands weaving a cane basket', 'දුම්බර'),
  ('wall-art-decor', 'Wall Art & Décor', 'MODERN', 4, 'Paintings, textured and minimalist pieces for the wall.', ARRAY['Paintings', 'Textured art', 'Minimalist décor'], '1541961017774-22349e4a1262', 'Abstract painting in blue, orange and white', NULL),
  ('fashion-batik-wear', 'Fashion & Batik Wear', 'MODERN', 5, 'Batik outfits and hand-painted clothing.', ARRAY['Dresses', 'Batik outfits', 'Hand-painted clothing'], '1735553816867-88cd8496df58', 'Printed dress on a mannequin by a window', 'බතික්'),
  ('jewellery-accessories', 'Jewellery & Accessories', 'MODERN', 6, 'Earrings, bracelets and rings, made in small batches.', ARRAY['Earrings', 'Bracelets', 'Rings'], '1766560359809-3a727c487fe6', 'Row of colourful woven bracelets', NULL),
  ('bags-wallets-shoes', 'Bags, Wallets & Shoes', 'MODERN', 7, 'Leather bags and wallets cut and stitched by hand.', ARRAY['Bags', 'Wallets', 'Sandals'], '1600857062241-98e5dba7f214', 'Brown leather sling bag', NULL),
  ('personalized-gifts', 'Personalized Gifts', 'MODERN', 8, 'Portraits, nameplates and engraved gifts made for one person.', ARRAY['Custom portraits', 'Nameplates', 'Engraved gifts'], '1674643925879-d457c6e93801', 'Artist drawing a portrait on paper', NULL),
  ('home-decor', 'Home Décor', 'MODERN', 9, 'Pottery, vases, bowls and objects for the house.', ARRAY['Pottery', 'Vases', 'Bowls'], '1631125915902-d8abe9225ff2', 'Three brown clay vases on a concrete table', NULL),
  ('eco-friendly', 'Eco-Friendly Creations', 'MODERN', 10, 'Upcycled fashion, recycled art and reusable things.', ARRAY['Upcycled fashion', 'Recycled art', 'Reusable products'], '1662219708541-3a74d96330eb', 'Upcycled denim with an embroidered flower', NULL),
  ('textile-fiber-art', 'Textile & Fiber Art', 'MODERN', 11, 'Macramé, embroidery and woven accessories.', ARRAY['Macramé', 'Embroidery', 'Woven accessories'], '1633594308237-3dcfa56b4e69', 'Macramé plant hanger on a wall', NULL);

-- An item is in a category that exists. Only drafts may have none.
ALTER TABLE "products" ALTER COLUMN "category_slug" DROP NOT NULL;
UPDATE "products" SET "category_slug" = NULL WHERE "category_slug" = '';
CREATE INDEX "products_category_slug_idx" ON "products"("category_slug");
ALTER TABLE "products" ADD CONSTRAINT "products_category_slug_fkey" FOREIGN KEY ("category_slug") REFERENCES "categories"("slug") ON DELETE RESTRICT ON UPDATE RESTRICT;
