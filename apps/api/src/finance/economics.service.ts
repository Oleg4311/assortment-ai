import { Injectable } from '@nestjs/common';
import type { Product, Supplier } from '@prisma/client';
import { FxService } from '../market/fx.service';
import { calculateUnitEconomics, type UnitEconomics } from './finance';

export type ProductWithSupplier = Product & { supplier: Supplier | null };

@Injectable()
export class EconomicsService {
  constructor(private readonly fx: FxService) {}

  compute(product: Product, fxRate: string | null, fxRateDate: string | null = null): UnitEconomics {
    return calculateUnitEconomics({
      purchasePrice: product.purchasePrice.toString(),
      purchaseCurrency: product.currency,
      fxRate,
      sellPrice: product.sellPrice === null ? null : product.sellPrice.toString(),
      logisticsCost: product.logisticsCost === null ? null : product.logisticsCost.toString(),
      dutyPct: product.dutyPct === null ? null : product.dutyPct.toString(),
      commissionPct: product.commissionPct === null ? null : product.commissionPct.toString(),
      adCost: product.adCost === null ? null : product.adCost.toString(),
      taxPct: product.taxPct === null ? null : product.taxPct.toString(),
      otherCost: product.otherCost === null ? null : product.otherCost.toString(),
      fxRateDate,
    });
  }

  /** Экономика набора товаров по актуальным курсам (один запрос курсов на весь набор) */
  async computeMany(products: Product[]): Promise<Map<number, UnitEconomics>> {
    const rates = await this.fx.latestRates();
    const out = new Map<number, UnitEconomics>();
    for (const p of products) {
      out.set(p.id, this.compute(p, rates.get(p.currency)?.rate ?? null, rates.get(p.currency)?.rateDate ?? null));
    }
    return out;
  }
}
