import { invalidate } from '@react-three/fiber';

/** With the wait for the screen's next refresh this comes to about 30 pictures a second. */
const GAP_MS = 25;
let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * Called from a useFrame by whatever is moving: draws once more, soon. The page only draws on demand, so when nobody
 * calls this it stops. invalidate() straight from a useFrame would draw at the screen's full speed.
 */
export function keepDrawing(): void {
  timer ??= setTimeout(() => { timer = undefined; invalidate(); }, GAP_MS);
}
