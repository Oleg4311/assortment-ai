-- Происхождение наблюдений и защита от дубликатов
CREATE TYPE "ObservationOrigin" AS ENUM ('MANUAL', 'PRICE_LIST', 'AUTO', 'DEMO');
ALTER TABLE "MarketObservation" ADD COLUMN "origin" "ObservationOrigin" NOT NULL DEFAULT 'MANUAL';
UPDATE "MarketObservation" SET "origin" = 'DEMO' WHERE "isDemo";
-- ранее прайс-листы помечались verified=true: это отметка человека, поэтому для прайс-листов она снимается
UPDATE "MarketObservation" SET "verified" = false WHERE "kind" = 'SUPPLIER_PRICE' AND "origin" = 'MANUAL' AND "rawValue" LIKE '% %' AND "sourceName" LIKE 'Прайс-лист:%';
CREATE UNIQUE INDEX "MarketObservation_dedupe_key" ON "MarketObservation"("productId", "kind", "sourceName", "sourceUrl", "observedAt", "currency", "price");
