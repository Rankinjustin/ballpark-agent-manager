import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const invalidate = vi.hoisted(() => vi.fn());
vi.mock('@react-three/fiber', () => ({ invalidate }));
import { keepDrawing } from '../src/scene/keepDrawing';

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

it('draws once more per call round, never at once, and stops when nobody asks', () => {
  for (let i = 0; i < 25; i++) keepDrawing(); // a whole team moving in one frame
  expect(invalidate).not.toHaveBeenCalled(); // at once would mean the screen's full speed
  vi.advanceTimersByTime(40);
  expect(invalidate).toHaveBeenCalledTimes(1);
  keepDrawing();
  vi.advanceTimersByTime(40);
  expect(invalidate).toHaveBeenCalledTimes(2);
  vi.advanceTimersByTime(10_000);
  expect(invalidate).toHaveBeenCalledTimes(2);
});
