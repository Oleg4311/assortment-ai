import { SetMetadata } from '@nestjs/common';

export const IS_PUBLIC = 'isPublic';
/** Маршрут доступен без сессии (health, вход, состояние авторизации) */
export const Public = () => SetMetadata(IS_PUBLIC, true);
