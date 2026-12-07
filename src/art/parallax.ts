import { subscribePointer } from './pointer';

/**
 * Parallaxe du théâtre de papier.
 *
 * La position de la souris est ramenée entre -1 et 1 sur chaque axe et publiée dans
 * deux variables CSS de la page (--px, --py). Chaque plan du décor se décale d'autant
 * de pixels que sa distance à la scène : le fond suit la souris, le premier plan s'y oppose.
 *
 * La caméra rejoint la souris en douceur, à chaque image affichée :
 * en LAG_MS, elle parcourt environ les 2/3 du chemin qui reste.
 * Souris seulement, et rien du tout si l'utilisateur demande moins de mouvement.
 */
const LAG_MS = 220;

export const startParallax = (): (() => void) => {
  const root = document.documentElement;
  const finePointer = window.matchMedia('(hover: hover) and (pointer: fine)');
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  if (!finePointer.matches || reduced.matches) return () => undefined;

  let targetX = 0;
  let targetY = 0;
  let x = 0;
  let y = 0;
  let raf = 0;
  let last = 0;

  const write = () => {
    root.style.setProperty('--px', x.toFixed(3));
    root.style.setProperty('--py', y.toFixed(3));
  };

  const step = (now: number) => {
    const dt = last ? Math.min(64, now - last) : 16;
    last = now;
    const k = 1 - Math.exp(-dt / LAG_MS);
    x += (targetX - x) * k;
    y += (targetY - y) * k;
    const settled = Math.abs(targetX - x) < 0.004 && Math.abs(targetY - y) < 0.004;
    if (settled) {
      x = targetX;
      y = targetY;
    }
    write();
    if (settled) {
      raf = 0;
      last = 0;
    } else {
      raf = window.requestAnimationFrame(step);
    }
  };

  const unsubscribe = subscribePointer((px, py) => {
    targetX = Math.max(-1, Math.min(1, (px / window.innerWidth) * 2 - 1));
    targetY = Math.max(-1, Math.min(1, (py / window.innerHeight) * 2 - 1));
    if (!raf) raf = window.requestAnimationFrame(step);
  });

  // Si la préférence change en cours de route, la caméra revient au centre et s'arrête.
  const onReduce = () => {
    if (!reduced.matches) return;
    targetX = targetY = x = y = 0;
    write();
  };
  reduced.addEventListener('change', onReduce);

  return () => {
    unsubscribe();
    reduced.removeEventListener('change', onReduce);
    window.cancelAnimationFrame(raf);
    root.style.removeProperty('--px');
    root.style.removeProperty('--py');
  };
};
