-- CreateEnum
CREATE TYPE "Category" AS ENUM ('PRINTER', 'FILAMENT', 'PARTS', 'CONSUMABLES');

-- CreateEnum
CREATE TYPE "ObservationKind" AS ENUM ('SUPPLIER_PRICE', 'COMPETITOR_PRICE');

-- CreateEnum
CREATE TYPE "AnalysisStatus" AS ENUM ('SUCCESS', 'FAILED');

-- CreateTable
CREATE TABLE "Supplier" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "country" TEXT,
    "url" TEXT,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Product" (
    "id" SERIAL NOT NULL,
    "sku" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "Category" NOT NULL,
    "brand" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "purchasePrice" DECIMAL(14,4) NOT NULL,
    "sellPrice" DECIMAL(14,4),
    "currency" VARCHAR(3) NOT NULL DEFAULT 'RUB',
    "supplierId" INTEGER,
    "logisticsCost" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "dutyPct" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "commissionPct" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "adCost" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "taxPct" DECIMAL(7,4) NOT NULL DEFAULT 0,
    "otherCost" DECIMAL(14,4) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Product_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FxRate" (
    "id" SERIAL NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "rate" DECIMAL(18,8) NOT NULL,
    "rateDate" DATE NOT NULL,
    "source" TEXT NOT NULL,
    "sourceUrl" TEXT,
    "fetchedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FxRate_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "MarketObservation" (
    "id" SERIAL NOT NULL,
    "productId" INTEGER NOT NULL,
    "kind" "ObservationKind" NOT NULL,
    "sourceName" TEXT NOT NULL,
    "sourceUrl" TEXT NOT NULL,
    "price" DECIMAL(14,4) NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "rawValue" TEXT NOT NULL,
    "observedAt" DATE NOT NULL,
    "verified" BOOLEAN NOT NULL DEFAULT false,
    "note" TEXT,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "MarketObservation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AnalysisRun" (
    "id" SERIAL NOT NULL,
    "productIds" INTEGER[],
    "inputHash" TEXT NOT NULL,
    "input" JSONB NOT NULL,
    "calcVersion" TEXT NOT NULL,
    "promptVersion" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "status" "AnalysisStatus" NOT NULL,
    "result" JSONB,
    "error" TEXT,
    "sources" JSONB NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "promptTokens" INTEGER,
    "completionTokens" INTEGER,
    "costUsd" DECIMAL(12,6),
    "attempts" INTEGER NOT NULL DEFAULT 1,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AnalysisRun_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_name_key" ON "Supplier"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Product_sku_key" ON "Product"("sku");

-- CreateIndex
CREATE INDEX "Product_category_idx" ON "Product"("category");

-- CreateIndex
CREATE INDEX "Product_brand_idx" ON "Product"("brand");

-- CreateIndex
CREATE INDEX "Product_supplierId_idx" ON "Product"("supplierId");

-- CreateIndex
CREATE INDEX "FxRate_currency_rateDate_idx" ON "FxRate"("currency", "rateDate");

-- CreateIndex
CREATE UNIQUE INDEX "FxRate_currency_rateDate_source_key" ON "FxRate"("currency", "rateDate", "source");

-- CreateIndex
CREATE INDEX "MarketObservation_productId_kind_observedAt_idx" ON "MarketObservation"("productId", "kind", "observedAt");

-- CreateIndex
CREATE INDEX "AnalysisRun_inputHash_idx" ON "AnalysisRun"("inputHash");

-- CreateIndex
CREATE INDEX "AnalysisRun_createdAt_idx" ON "AnalysisRun"("createdAt");

-- AddForeignKey
ALTER TABLE "Product" ADD CONSTRAINT "Product_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "MarketObservation" ADD CONSTRAINT "MarketObservation_productId_fkey" FOREIGN KEY ("productId") REFERENCES "Product"("id") ON DELETE CASCADE ON UPDATE CASCADE;
