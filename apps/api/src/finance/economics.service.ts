import { Injectable } from '@nestjs/common';
import type { Product, Supplier } from '@prisma/client';
import { FxService } from '../market/fx.service';
import { calculateUnitEconomics, type UnitEconomics } from './finance';

export type ProductWithSupplier = Product & { supplier: Supplier | null };

@Injectable()
export class EconomicsService {
  constructor(private readonly fx: FxService) {}

  compute(product: Product, fxRate: string | null): UnitEconomics {
    return calculateUnitEconomics({
      purchasePrice: product.purchasePrice.toString(),
      purchaseCurrency: product.currency,
      fxRate,
      sellPrice: product.sellPrice === null ? null : product.sellPrice.toString(),
      logisticsCost: product.logisticsCost.toString(),
      dutyPct: product.dutyPct.toString(),
      commissionPct: product.commissionPct.toString(),
      adCost: product.adCost.toString(),
      taxPct: product.taxPct.toString(),
      otherCost: product.otherCost.toString(),
    });
  }

  /** Экономика набора товаров по актуальным курсам (один запрос курсов на весь набор) */
  async computeMany(products: Product[]): Promise<Map<number, UnitEconomics>> {
    const rates = await this.fx.latestRates();
    const out = new Map<number, UnitEconomics>();
    for (const p of products) {
      out.set(p.id, this.compute(p, rates.get(p.currency)?.rate ?? null));
    }
    return out;
  }
}
