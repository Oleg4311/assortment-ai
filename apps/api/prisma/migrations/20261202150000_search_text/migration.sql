-- Нормализованный текст для поиска (нижний регистр по правилам приложения, не зависит от локали БД).
-- Заполняется приложением при записи и при старте (для существующих строк).
ALTER TABLE "Product" ADD COLUMN "searchText" TEXT NOT NULL DEFAULT '';
CREATE INDEX "Product_createdAt_idx" ON "Product"("createdAt");
CREATE INDEX "Product_currency_idx" ON "Product"("currency");
