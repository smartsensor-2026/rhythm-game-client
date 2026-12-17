export interface PacketLog {
  id: number;
  receivedAt: number;
  intervalMs: number | null;
  rawJson: string;
  triggeredPins: string[];
}
