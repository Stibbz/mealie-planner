import { useApp } from '../state';
import { todayIso } from './counter';
import { shopList } from './shoplist';

export type { ShopItem } from './shoplist';

export function useShop() {
  const { s, byId, lab, week } = useApp();
  return shopList(s, byId, week.map((w) => w.iso), todayIso(), lab, s.tonight?.recipeId);
}
