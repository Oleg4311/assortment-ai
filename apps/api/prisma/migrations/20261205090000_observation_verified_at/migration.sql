ALTER TABLE "MarketObservation" ADD COLUMN "verifiedAt" TIMESTAMP(3);
UPDATE "MarketObservation" SET "verifiedAt" = "createdAt" WHERE "verified";
