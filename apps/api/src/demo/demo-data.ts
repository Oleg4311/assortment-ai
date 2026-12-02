/**
 * ДЕМОНСТРАЦИОННЫЕ данные. Товары, цены, поставщики и «предложения конкурентов» вымышлены,
 * бренд — DEMO, ссылки ведут на example.com. Не являются реальными ценами, спросом или результатами.
 */
export interface DemoProduct {
  sku: string;
  name: string;
  category: 'PRINTER' | 'FILAMENT' | 'PARTS' | 'CONSUMABLES';
  model: string;
  purchasePrice: string;
  currency: 'RUB' | 'USD' | 'EUR' | 'CNY';
  sellPrice: string | null;
  supplier: string;
  logisticsCost: string;
  dutyPct: string;
  commissionPct: string;
  adCost: string;
  taxPct: string;
  otherCost: string;
  /** [название конкурента, цена ₽, дней назад] — по возрастанию давности: сначала старое наблюдение */
  competitors: Array<[string, string, number]>;
}

const base = { logisticsCost: '0', dutyPct: '0', commissionPct: '0', adCost: '0', taxPct: '6', otherCost: '0' };

export const DEMO_SUPPLIERS = ['DEMO Supplier Alpha (вымышленный)', 'DEMO Supplier Beta (вымышленный)'];
const A = DEMO_SUPPLIERS[0];
const B = DEMO_SUPPLIERS[1];

export const DEMO_PRODUCTS: DemoProduct[] = [
  { ...base, sku: 'DEMO-FDM-100', name: '[ДЕМО] FDM-принтер Starter 220', category: 'PRINTER', model: 'Starter 220', purchasePrice: '180', currency: 'USD', sellPrice: '38000', supplier: A, logisticsCost: '2500', dutyPct: '10', commissionPct: '12', adCost: '1500', otherCost: '500', competitors: [['Демо-магазин 1', '41900', 50], ['Демо-магазин 1', '39900', 8], ['Демо-магазин 2', '36500', 12]] },
  { ...base, sku: 'DEMO-FDM-200', name: '[ДЕМО] FDM-принтер CoreXY 300', category: 'PRINTER', model: 'CoreXY 300', purchasePrice: '420', currency: 'USD', sellPrice: '79000', supplier: A, logisticsCost: '4500', dutyPct: '10', commissionPct: '12', adCost: '3000', otherCost: '800', competitors: [['Демо-магазин 1', '82000', 9], ['Демо-магазин 3', '76500', 9]] },
  { ...base, sku: 'DEMO-FDM-300', name: '[ДЕМО] FDM-принтер Pro Enclosed', category: 'PRINTER', model: 'Pro Enclosed', purchasePrice: '950', currency: 'USD', sellPrice: '135000', supplier: B, logisticsCost: '7000', dutyPct: '10', commissionPct: '12', adCost: '5000', otherCost: '1500', competitors: [['Демо-магазин 2', '119000', 20]] },
  { ...base, sku: 'DEMO-FDM-400', name: '[ДЕМО] FDM-принтер Mini (цена продажи не задана)', category: 'PRINTER', model: 'Mini', purchasePrice: '95', currency: 'USD', sellPrice: null, supplier: B, logisticsCost: '1800', dutyPct: '10', commissionPct: '12', competitors: [] },
  { ...base, sku: 'DEMO-PLA-1K', name: '[ДЕМО] PLA-филамент 1.75 мм, 1 кг', category: 'FILAMENT', model: 'PLA Basic', purchasePrice: '6.5', currency: 'USD', sellPrice: '1190', supplier: A, logisticsCost: '120', dutyPct: '5', commissionPct: '15', adCost: '90', otherCost: '20', competitors: [['Демо-магазин 1', '1250', 40], ['Демо-магазин 1', '1190', 7], ['Демо-магазин 2', '1090', 7]] },
  { ...base, sku: 'DEMO-PETG-1K', name: '[ДЕМО] PETG-филамент 1.75 мм, 1 кг', category: 'FILAMENT', model: 'PETG Basic', purchasePrice: '7.2', currency: 'USD', sellPrice: '1290', supplier: A, logisticsCost: '120', dutyPct: '5', commissionPct: '15', adCost: '90', otherCost: '20', competitors: [['Демо-магазин 1', '1350', 7], ['Демо-магазин 3', '1240', 7]] },
  { ...base, sku: 'DEMO-PLA-CN', name: '[ДЕМО] PLA-филамент эконом, 1 кг', category: 'FILAMENT', model: 'PLA Eco', purchasePrice: '38', currency: 'CNY', sellPrice: '790', supplier: B, logisticsCost: '160', dutyPct: '5', commissionPct: '15', adCost: '140', otherCost: '30', competitors: [['Демо-магазин 2', '720', 15]] },
  { ...base, sku: 'DEMO-PETG-CF', name: '[ДЕМО] PETG-CF филамент 1 кг', category: 'FILAMENT', model: 'PETG-CF', purchasePrice: '14', currency: 'USD', sellPrice: '1500', supplier: B, logisticsCost: '200', dutyPct: '5', commissionPct: '15', adCost: '200', otherCost: '40', competitors: [] },
  { ...base, sku: 'DEMO-HOTEND', name: '[ДЕМО] Хотэнд в сборе', category: 'PARTS', model: 'Hotend V6', purchasePrice: '12', currency: 'USD', sellPrice: '1990', supplier: A, logisticsCost: '90', dutyPct: '5', commissionPct: '12', adCost: '150', otherCost: '10', competitors: [['Демо-магазин 1', '2100', 30], ['Демо-магазин 2', '1950', 30]] },
  { ...base, sku: 'DEMO-NOZZLE', name: '[ДЕМО] Набор сопел 0.4 мм (10 шт.)', category: 'PARTS', model: 'Nozzle Set', purchasePrice: '25', currency: 'CNY', sellPrice: '690', supplier: B, logisticsCost: '40', dutyPct: '5', commissionPct: '12', adCost: '60', otherCost: '5', competitors: [['Демо-магазин 3', '640', 12]] },
  { ...base, sku: 'DEMO-BED', name: '[ДЕМО] Нагревательный стол 235 мм', category: 'PARTS', model: 'Heated Bed 235', purchasePrice: '45', currency: 'USD', sellPrice: '3900', supplier: A, logisticsCost: '350', dutyPct: '5', commissionPct: '12', adCost: '250', otherCost: '30', competitors: [] },
  { ...base, sku: 'DEMO-STEPPER', name: '[ДЕМО] Набор шаговых двигателей', category: 'PARTS', model: 'NEMA17 Kit', purchasePrice: '900', currency: 'RUB', sellPrice: '1500', supplier: B, logisticsCost: '80', commissionPct: '12', adCost: '100', otherCost: '20', competitors: [['Демо-магазин 2', '1450', 6]] },
  { ...base, sku: 'DEMO-GLUE', name: '[ДЕМО] Клей для стола, 100 мл', category: 'CONSUMABLES', model: 'Bed Glue', purchasePrice: '2.1', currency: 'USD', sellPrice: '390', supplier: A, logisticsCost: '25', dutyPct: '5', commissionPct: '12', adCost: '30', otherCost: '5', competitors: [] },
];
