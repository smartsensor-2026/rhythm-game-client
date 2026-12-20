import type { ItemType } from '../../utils/GameProtocol';

export const ITEM_INFO: Record<ItemType, { icon: string; name: string; color: string }> = {
  shield: { icon: '🛡️', name: '방패', color: '#38bdf8' },
  heal: { icon: '➕', name: '힐', color: '#4ade80' },
  boost: { icon: '🚀', name: '증강', color: '#f97316' },
};
