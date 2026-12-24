export class CacheEpochTracker {
  private epoch = 0;

  current(): number {
    return this.epoch;
  }

  bump(): number {
    this.epoch += 1;
    return this.epoch;
  }

  isFresh(capturedEpoch: number): boolean {
    return capturedEpoch === this.epoch;
  }
}

export function shouldHydrateFromFrameZeroCache(
  catalogAlreadyLoadedFresh: boolean,
  capturedEpoch: number,
  currentEpoch: number,
  existingCount: number,
): boolean {
  if (catalogAlreadyLoadedFresh) return false;
  if (capturedEpoch !== currentEpoch) return false;
  if (existingCount > 0) return false;
  return true;
}
