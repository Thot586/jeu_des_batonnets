/**
 * Position de la souris, diffusée aux marionnettes qui la suivent du regard.
 * Un seul écouteur pour toute la page, et au plus 1 mise à jour par image affichée :
 * le regard suit le curseur en continu.
 * Ignoré au toucher (pas de curseur à suivre).
 */
type Listener = (x: number, y: number) => void;

const listeners = new Set<Listener>();
let raf = 0;
let lastX = 0;
let lastY = 0;

const flush = () => {
  raf = 0;
  listeners.forEach((listener) => listener(lastX, lastY));
};

const onMove = (event: PointerEvent) => {
  if (event.pointerType !== 'mouse') return;
  lastX = event.clientX;
  lastY = event.clientY;
  if (!raf) raf = window.requestAnimationFrame(flush);
};

export const subscribePointer = (listener: Listener): (() => void) => {
  if (listeners.size === 0) window.addEventListener('pointermove', onMove, { passive: true });
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0) {
      window.removeEventListener('pointermove', onMove);
      window.cancelAnimationFrame(raf);
      raf = 0;
    }
  };
};
