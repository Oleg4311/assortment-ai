-- Статья расходов может быть НЕИЗВЕСТНА (NULL) — это не то же самое, что известный ноль.
ALTER TABLE "Product" ALTER COLUMN "logisticsCost" DROP NOT NULL, ALTER COLUMN "logisticsCost" DROP DEFAULT;
ALTER TABLE "Product" ALTER COLUMN "dutyPct" DROP NOT NULL, ALTER COLUMN "dutyPct" DROP DEFAULT;
ALTER TABLE "Product" ALTER COLUMN "commissionPct" DROP NOT NULL, ALTER COLUMN "commissionPct" DROP DEFAULT;
ALTER TABLE "Product" ALTER COLUMN "adCost" DROP NOT NULL, ALTER COLUMN "adCost" DROP DEFAULT;
ALTER TABLE "Product" ALTER COLUMN "taxPct" DROP NOT NULL, ALTER COLUMN "taxPct" DROP DEFAULT;
ALTER TABLE "Product" ALTER COLUMN "otherCost" DROP NOT NULL, ALTER COLUMN "otherCost" DROP DEFAULT;
