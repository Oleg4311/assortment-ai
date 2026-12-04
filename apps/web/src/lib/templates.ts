export const PRODUCT_TEMPLATE = [
  'sku,name,category,brand,model,purchase_price,sell_price,currency,supplier,logistics,duty_pct,commission_pct,ad_cost,tax_pct,other_cost,notes',
  'EXAMPLE-001,Пример: PLA-пруток 1 кг,FILAMENT,ExampleBrand,PLA-1,6.5,1190,USD,Пример-поставщик,120,5,15,90,6,20,Замените на свои данные',
].join('\r\n');

export const PRICE_LIST_TEMPLATE = [
  'sku,price,currency,source_url,observed_at,supplier,kind,note',
  'EXAMPLE-001,6.4,USD,https://supplier.example/price-list-2026-12,2026-12-01,Пример-поставщик,supplier,Замените на свои данные',
  'EXAMPLE-001,1150,RUB,https://shop.example/item,2026-12-01,Пример-магазин,competitor,Цена конкурента: подтвердите её на карточке товара',
].join('\r\n');
