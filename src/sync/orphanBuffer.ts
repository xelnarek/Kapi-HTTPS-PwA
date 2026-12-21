import type { GateDelivery, GateUnit } from '../types/gate';

/**
 * Buforuje osierocone jednostki gate_units, gdy dotrą przed swoim gate_deliveries,
 * i scala je natychmiast po pojawieniu się dostawy nadrzędnej.
 */
export class OrphanUnitBuffer {
  private readonly byDeliveryId = new Map<string, Map<string, GateUnit>>();

  bufferUnit(unit: GateUnit): void {
    let bucket = this.byDeliveryId.get(unit.deliveryId);
    if (!bucket) {
      bucket = new Map<string, GateUnit>();
      this.byDeliveryId.set(unit.deliveryId, bucket);
    }
    bucket.set(unit.id, unit);
  }

  reconcileWithDelivery(delivery: GateDelivery): GateUnit[] {
    const bucket = this.byDeliveryId.get(delivery.id);
    if (!bucket || bucket.size === 0) return [];
    const merged = Array.from(bucket.values());
    this.byDeliveryId.delete(delivery.id);
    return merged;
  }

  partitionUnits(
    knownDeliveryIds: Set<string>,
    incomingUnits: GateUnit[],
  ): { ready: GateUnit[]; bufferedCount: number } {
    const ready: GateUnit[] = [];
    for (const unit of incomingUnits) {
      if (knownDeliveryIds.has(unit.deliveryId)) {
        ready.push(unit);
      } else {
        this.bufferUnit(unit);
      }
    }
    return { ready, bufferedCount: this.getBufferedCount() };
  }

  getBufferedCount(): number {
    let total = 0;
    for (const bucket of this.byDeliveryId.values()) {
      total += bucket.size;
    }
    return total;
  }

  clear(): void {
    this.byDeliveryId.clear();
  }
}

export const orphanUnitBuffer = new OrphanUnitBuffer();
