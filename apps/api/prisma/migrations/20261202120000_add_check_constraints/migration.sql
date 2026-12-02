-- Защита целостности на уровне БД (дополняет валидацию Zod в API): неотрицательные суммы,
-- проценты в диапазоне 0..100, допустимые валюты.
ALTER TABLE "Product" ADD CONSTRAINT "Product_values_check" CHECK (
  "purchasePrice" > 0
  AND ("sellPrice" IS NULL OR "sellPrice" >= 0)
  AND "logisticsCost" >= 0 AND "adCost" >= 0 AND "otherCost" >= 0
  AND "dutyPct" BETWEEN 0 AND 100
  AND "commissionPct" BETWEEN 0 AND 100
  AND "taxPct" BETWEEN 0 AND 100
  AND "currency" IN ('RUB', 'USD', 'EUR', 'CNY')
);

ALTER TABLE "MarketObservation" ADD CONSTRAINT "MarketObservation_values_check" CHECK (
  "price" > 0 AND "currency" IN ('RUB', 'USD', 'EUR', 'CNY')
);

ALTER TABLE "FxRate" ADD CONSTRAINT "FxRate_values_check" CHECK (
  "rate" > 0 AND "currency" IN ('USD', 'EUR', 'CNY')
);
