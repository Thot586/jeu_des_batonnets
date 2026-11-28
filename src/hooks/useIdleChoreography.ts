import { useEffect, useRef, useState } from 'react';
import type { Gesture, Rest } from '../components/Character/Character';
import { getPersonality } from '../game/personalities';
import type { AvatarId, PlayerId } from '../game/types';

const FRAME = 1000 / 12;
/** Durée du tic (tous les tics tiennent en 16 images). */
const FIDGET_MS = 16 * FRAME;
/** Se relever d'une position assise : 4 images. Se réveiller et se relever : 9 images. */
export const RISE_MS = 4 * FRAME;
export const WAKE_MS = 9 * FRAME;

/** Un nombre au hasard entre deux bornes, en millisecondes. */
const between = (min: number, max: number): number => min + Math.random() * (max - min);

type Pair<T> = [T, T];

export interface IdleLife {
  gestures: Pair<Gesture | null>;
  rests: Pair<Rest>;
}

/**
 * Petite vie des personnages pendant l'attente. Rien n'arrive à heure fixe :
 * - vers 8 à 10 s, celui qui attend son joueur s'occupe (son tic) ;
 * - l'autre a parfois son propre tic, à un autre moment ;
 * - vers 15 à 19 s, le premier bâille, à son rythme (Mousse lentement, Zeste vite) ;
 * - le bâillement est parfois contagieux : l'autre bâille aussi, mais seulement
 *   après avoir vu le premier finir, comme dans la vraie vie ;
 * - vers 35 à 45 s, ils s'assoient, l'un après l'autre : d'abord celui qui n'a rien à faire ;
 * - assis, ils finissent par bâiller encore, puis s'allongent et s'endorment (vers 60 à 85 s).
 *
 * Tout mouvement de souris, toucher ou touche du clavier remet le compteur à zéro,
 * et réveille ceux qui étaient assis ou endormis : ils se relèvent, puis la scène recommence.
 * Hors attente (coup visé, coup en cours, tour de l'ordinateur), personne ne dort.
 * En mouvement réduit, on se relève sans délai : le jeu n'attend jamais une animation.
 */
export const useIdleChoreography = (
  active: boolean,
  actor: PlayerId,
  avatars: readonly [AvatarId, AvatarId],
  reducedMotion = false,
  /** Faux pour les portraits (écran de réglages) : on y bâille, mais on ne s'y assoit pas. */
  canRest = true,
): IdleLife => {
  const [gestures, setGestures] = useState<Pair<Gesture | null>>([null, null]);
  const [rests, setRests] = useState<Pair<Rest>>(['awake', 'awake']);
  // Copie tenue à jour immédiatement : les réactions au clavier ou à la souris la lisent sans attendre le rendu.
  const restsRef = useRef<Pair<Rest>>(['awake', 'awake']);
  // Heure à laquelle chacun sera debout s'il est en train de se relever (le geste ne recommence pas).
  const upAtRef = useRef<Pair<number>>([0, 0]);
  const [left, right] = avatars;

  useEffect(() => {
    const yawnMs = (who: PlayerId) => getPersonality(who === 0 ? left : right).yawnFrames * FRAME;
    let timers: number[] = [];
    let lastActivity = 0;

    const clear = () => {
      timers.forEach((timer) => window.clearTimeout(timer));
      timers = [];
    };
    const at = (ms: number, run: () => void) => timers.push(window.setTimeout(run, ms));

    const setGesture = (who: PlayerId, gesture: Gesture | null) =>
      setGestures((current) => {
        const next: Pair<Gesture | null> = [...current];
        next[who] = gesture;
        return next;
      });
    const setRest = (who: PlayerId, rest: Rest) => {
      if (restsRef.current[who] === rest) return;
      const next: Pair<Rest> = [...restsRef.current];
      next[who] = rest;
      restsRef.current = next;
      setRests(next);
    };
    const play = (who: PlayerId, gesture: Gesture, start: number, duration: number) => {
      at(start, () => setGesture(who, gesture));
      at(start + duration, () => setGesture(who, null));
      return start + duration;
    };

    /** Relève tous ceux qui ne sont pas debout. Renvoie le temps qu'il leur faut. */
    const wake = (): number => {
      let longest = 0;
      ([0, 1] as const).forEach((who) => {
        const rest = restsRef.current[who];
        if (rest === 'awake') return;
        const fromSleep = rest === 'asleep' || rest === 'waking';
        const now = performance.now();
        if (rest === 'asleep' || rest === 'sitting') upAtRef.current[who] = now + (fromSleep ? WAKE_MS : RISE_MS);
        const ms = reducedMotion ? 0 : Math.max(0, upAtRef.current[who] - now);
        if (ms === 0) {
          setRest(who, 'awake');
          return;
        }
        setRest(who, fromSleep ? 'waking' : 'rising');
        at(ms, () => setRest(who, 'awake'));
        longest = Math.max(longest, ms);
      });
      return longest;
    };

    /** La longue attente, depuis la dernière activité : gestes, puis on s'assoit, puis on dort. */
    const plan = (cycle = 0) => {
      clear();
      setGestures([null, null]);

      // D'abord celui dont c'est le tour s'occupe (il attend son joueur), puis un peu au hasard.
      const lead: PlayerId = cycle === 0 || Math.random() < 0.65 ? actor : actor === 0 ? 1 : 0;
      const other: PlayerId = lead === 0 ? 1 : 0;

      const fidgetAt = between(7500, 10000);
      play(lead, 'fidget', fidgetAt, FIDGET_MS);
      const yawnAt = between(15000, 19000);
      const yawnEnd = play(lead, 'yawn', yawnAt, yawnMs(lead));
      if (Math.random() < 0.5) {
        const ownFidget = between(fidgetAt + FIDGET_MS + 1500, yawnAt - FIDGET_MS - 800);
        if (ownFidget > fidgetAt + FIDGET_MS) play(other, 'fidget', ownFidget, FIDGET_MS);
      }
      let lastEnd = yawnEnd;
      if (Math.random() < 0.55) lastEnd = play(other, 'yawn', yawnEnd + between(900, 2600), yawnMs(other));

      if (!canRest) {
        at(lastEnd + between(8000, 13000), () => plan(cycle + 1));
        return;
      }

      // On s'assoit : d'abord l'autre, qui n'a rien à faire, puis celui qui attend son joueur.
      const firstSits = lastEnd + between(12000, 16000);
      const secondSits = firstSits + between(3000, 6000);
      at(firstSits, () => setRest(other, 'sitting'));
      at(secondSits, () => setRest(lead, 'sitting'));

      // Assis, on bâille encore une fois, puis on s'allonge et on s'endort, dans le même ordre.
      const firstYawn = firstSits + between(24000, 30000);
      const firstDozes = play(other, 'yawn', firstYawn, yawnMs(other)) + between(1500, 3000);
      const secondYawn = Math.max(secondSits + 8000, firstDozes + between(1500, 3500));
      const secondDozes = play(lead, 'yawn', secondYawn, yawnMs(lead)) + between(2500, 5000);
      at(firstDozes, () => setRest(other, 'asleep'));
      at(secondDozes, () => setRest(lead, 'asleep'));
    };

    // Au lancement (ou quand l'attente cesse), ceux qui ne sont pas debout se relèvent d'abord.
    const rising = wake();
    if (!active) {
      setGestures([null, null]);
      return clear;
    }
    if (rising > 0) at(rising, () => plan());
    else plan();

    const onActivity = () => {
      const now = performance.now();
      if (now - lastActivity < 400) return;
      lastActivity = now;
      clear();
      setGestures([null, null]);
      const wait = wake();
      if (wait > 0) at(wait, () => plan());
      else plan();
    };

    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;
    events.forEach((name) => window.addEventListener(name, onActivity, { passive: true }));
    return () => {
      clear();
      events.forEach((name) => window.removeEventListener(name, onActivity));
    };
  }, [active, actor, left, right, reducedMotion, canRest]);

  return { gestures, rests };
};
