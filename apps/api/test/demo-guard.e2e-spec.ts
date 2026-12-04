import { PrismaClient } from '@prisma/client';
import { createTestApp, resetDbDirect } from './helpers';

describe('Деморежим не запускается на базе с данными владельца', () => {
  it('реальный товар в базе — отказ запуска (публичное демо показало бы его без входа)', async () => {
    await resetDbDirect();
    const prisma = new PrismaClient();
    await prisma.product.create({
      data: { sku: 'SECRET-1', name: 'Реальный товар', category: 'PARTS', brand: 'b', model: 'm', purchasePrice: 10, currency: 'RUB' },
    });
    await prisma.$disconnect();
    await expect(createTestApp({ APP_MODE: 'demo' })).rejects.toThrow(/данные владельца/);
    await resetDbDirect();
  });
});
