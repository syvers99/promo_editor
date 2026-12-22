import type { Metadata } from 'next';
import PromotionsTable from '@/components/promotions/PromotionsTable';

export const metadata: Metadata = {
  title: 'Список промоакций — TOPGEAR',
  description: 'Промоакции таблицы promotions: поиск, фильтры, включение/выключение, удаление и переход в редактор.',
};

export default function PromotionsPage() {
  return <PromotionsTable />;
}
