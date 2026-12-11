export type PinStateMap = Record<string, number>;

export interface ParsedPinPacket {
  pins: PinStateMap;
  rawJson: string;
  receivedAt: number;
  triggeredPins: string[]; // 직전 상태 대비 활성(디지털 LOW 등)으로 변한 핀 목록
}

/**
 * 아두이노에서 수신된 JSON 문자열을 안전하게 파싱합니다.
 */
export function parsePinJson(raw: string): PinStateMap | null {
  try {
    const parsed = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
      return null;
    }

    const result: PinStateMap = {};
    for (const [key, value] of Object.entries(parsed)) {
      if (typeof value === 'number' && !Number.isNaN(value)) {
        result[key] = value;
      }
    }
    return result;
  } catch {
    return null;
  }
}

/**
 * 직전 핀 상태(prev)와 현재 핀 상태(next)를 비교해
 * 디지털 핀(D로 시작)이 1 -> 0 (Active-Low 충격)으로 떨어진 핀들을 찾아냅니다.
 */
export function detectTriggeredPins(
  prev: PinStateMap | null,
  next: PinStateMap
): string[] {
  if (!prev) return [];

  const triggered: string[] = [];
  for (const [pin, val] of Object.entries(next)) {
    // 디지털 핀(D2, D3 등)이 평상시 HIGH(1)에서 충격 시 LOW(0)로 변한 순간 포착
    if (pin.startsWith('D') && prev[pin] === 1 && val === 0) {
      triggered.push(pin);
    }
  }
  return triggered;
}