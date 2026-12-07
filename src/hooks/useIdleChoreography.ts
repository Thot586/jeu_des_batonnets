import { useEffect, useRef, useState } from 'react';
import type { Gesture, Rest } from '../components/Character/Character';
import { getPersonality } from '../game/personalities';
import type { AvatarId, PlayerId } from '../game/types';
import { FRAME } from '../art/motion';

/** Durée du tic (tous les tics tiennent en 16 images). */
const FIDGET_MS = 16 * FRAME;
/** Se relever d'une position assise : 4 images. Se réveiller et se relever : 9. Sursauter et se relever : 10. */
const RISE_MS = 4 * FRAME;
const WAKE_MS = 9 * FRAME;
const STARTLE_MS = 10 * FRAME;

/** Un nombre au hasard entre deux bornes, en millisecondes. */
const between = (min: number, max: number): number => min + Math.random() * (max - min);

type Pair<T> = [T, T];
type Side = 'left' | 'right';

/** Le coup en cours : qui joue, et à quelle étape (voir useRound). */
export interface MoveMoment {
  mover: PlayerId;
  stage: 'reach' | 'fly' | 'pull' | 'stow';
}

interface IdleOptions {
  /** Vrai pendant l'attente d'une personne (rien n'est visé, aucun coup en cours). */
  active: boolean;
  /** Celui dont c'est le tour. */
  actor: PlayerId;
  avatars: readonly [AvatarId, AvatarId];
  reducedMotion?: boolean;
  /** Faux pour les portraits (écran de réglages) : on y bâille, mais on ne s'y assoit pas. */
  canRest?: boolean;
  /** Coup en cours, qui finit par réveiller celui qui ne joue pas. */
  move?: MoveMoment | null;
}

export interface IdleLife {
  gestures: Pair<Gesture | null>;
  rests: Pair<Rest>;
  /** Coup d'œil vers l'autre (celui qui vient de se lever regarde son voisin qui dort encore). */
  looks: Pair<Side | null>;
}

const other = (who: PlayerId): PlayerId => (who === 0 ? 1 : 0);
const sideOf = (who: PlayerId): Side => (who === 0 ? 'left' : 'right');

/**
 * Petite vie des personnages pendant l'attente. Rien n'arrive à heure fixe :
 * - vers 8 à 10 s, celui dont c'est le tour s'occupe (son tic), l'autre parfois aussi ;
 * - vers 15 à 19 s, il bâille, et le bâillement est parfois contagieux (jamais en même temps) ;
 * - vers 35 à 45 s, ils s'assoient et piquent du nez : d'abord celui qui n'a rien à faire ;
 * - assis, ils bâillent une dernière fois, puis s'allongent et s'endorment (vers 60 à 85 s).
 *
 * Le moindre geste (souris, doigt, clavier) ne réveille que celui dont c'est le tour :
 * il se relève et jette un coup d'œil à son voisin, qui continue de dormir.
 * Le voisin ne se lève que quand le coup se joue : assis, il le voit venir et se lève ;
 * endormi, c'est le bruit des bâtonnets qui glissent de la table qui le réveille en sursaut.
 * En mouvement réduit, on se relève sans délai : le jeu n'attend jamais une animation.
 */
export const useIdleChoreography = ({
  active,
  actor,
  avatars,
  reducedMotion = false,
  canRest = true,
  move = null,
}: IdleOptions): IdleLife => {
  const [gestures, setGestures] = useState<Pair<Gesture | null>>([null, null]);
  const [looks, setLooks] = useState<Pair<Side | null>>([null, null]);
  const [rests, setRests] = useState<Pair<Rest>>(['awake', 'awake']);
  // Copie tenue à jour immédiatement : les réactions au clavier ou à la souris la lisent sans attendre le rendu.
  const restsRef = useRef<Pair<Rest>>(['awake', 'awake']);
  // Heure à laquelle chacun sera debout s'il est en train de se relever (le geste ne recommence pas).
  const upAtRef = useRef<Pair<number>>([0, 0]);
  const [left, right] = avatars;
  const mover = move?.mover ?? null;
  const stage = move?.stage ?? null;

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
      setGestures((current) => (current[who] === gesture ? current : who === 0 ? [gesture, current[1]] : [current[0], gesture]));
    const setLook = (who: PlayerId, look: Side | null) =>
      setLooks((current) => (current[who] === look ? current : who === 0 ? [look, current[1]] : [current[0], look]));
    const setRest = (who: PlayerId, rest: Rest) => {
      if (restsRef.current[who] === rest) return;
      const next: Pair<Rest> = [...restsRef.current];
      next[who] = rest;
      restsRef.current = next;
      setRests(next);
    };
    const isAwake = (who: PlayerId) => restsRef.current[who] === 'awake';
    const play = (who: PlayerId, gesture: Gesture, start: number, duration: number) => {
      at(start, () => setGesture(who, gesture));
      at(start + duration, () => setGesture(who, null));
      return start + duration;
    };
    const calm = () => {
      setGestures([null, null]);
      setLooks([null, null]);
    };

    /**
     * Relève quelqu'un : d'une position assise, du sommeil, ou en sursaut (réveillé par le bruit).
     * Un lever déjà commencé continue. Renvoie le temps qu'il lui faut.
     */
    const getUp = (who: PlayerId, startle = false): number => {
      const rest = restsRef.current[who];
      if (rest === 'awake') return 0;
      const now = performance.now();
      let next: Rest = rest;
      if (rest === 'sitting') next = 'rising';
      if (rest === 'asleep') next = startle ? 'startled' : 'waking';
      if (next !== rest) {
        upAtRef.current[who] = now + (next === 'rising' ? RISE_MS : next === 'waking' ? WAKE_MS : STARTLE_MS);
      }
      const ms = reducedMotion ? 0 : Math.max(0, upAtRef.current[who] - now);
      if (ms === 0) {
        setRest(who, 'awake');
        return 0;
      }
      setRest(who, next);
      at(ms, () => setRest(who, 'awake'));
      return ms;
    };

    /** Somnoler jusqu'au sommeil : un dernier bâillement assis, puis on s'allonge. Renvoie l'heure du coucher. */
    const dozeOff = (who: PlayerId, yawnAt: number) => {
      const asleepAt = play(who, 'yawn', yawnAt, yawnMs(who)) + between(1500, 3000);
      at(asleepAt, () => setRest(who, 'asleep'));
      return asleepAt;
    };

    /** La longue attente, depuis la dernière activité. Celui qui dort déjà continue de dormir. */
    const plan = (cycle = 0, glance = false) => {
      clear();
      calm();

      // D'abord celui dont c'est le tour s'occupe (il attend son joueur), puis un peu au hasard.
      const lead: PlayerId =
        cycle === 0 || Math.random() < 0.65 || !isAwake(other(actor)) ? actor : other(actor);
      const second = other(lead);
      const secondAwake = isAwake(second);
      const neighbourRest = restsRef.current[second];

      // Il vient de se lever et son voisin dort (ou somnole) encore : il le regarde un instant.
      if (glance && neighbourRest !== 'awake') {
        const lookAt = between(700, 1300);
        at(lookAt, () => setLook(lead, sideOf(second)));
        at(lookAt + between(1500, 2200), () => setLook(lead, null));
      }

      const fidgetAt = between(7500, 10000);
      play(lead, 'fidget', fidgetAt, FIDGET_MS);
      const yawnAt = between(15000, 19000);
      const yawnEnd = play(lead, 'yawn', yawnAt, yawnMs(lead));
      if (secondAwake && Math.random() < 0.5) {
        const ownFidget = between(fidgetAt + FIDGET_MS + 1500, yawnAt - FIDGET_MS - 800);
        if (ownFidget > fidgetAt + FIDGET_MS) play(second, 'fidget', ownFidget, FIDGET_MS);
      }
      let lastEnd = yawnEnd;
      if (secondAwake && Math.random() < 0.55) {
        lastEnd = play(second, 'yawn', yawnEnd + between(900, 2600), yawnMs(second));
      }

      if (!canRest) {
        at(lastEnd + between(8000, 13000), () => plan(cycle + 1));
        return;
      }

      // Le voisin qui somnolait déjà finit par s'endormir de son côté.
      let neighbourAsleepAt = 0;
      if (neighbourRest === 'sitting') neighbourAsleepAt = dozeOff(second, between(18000, 26000));

      // On s'assoit : d'abord celui qui n'a rien à faire, puis celui qui attend son joueur.
      const firstSits = lastEnd + between(12000, 16000);
      let leadSits = firstSits;
      if (secondAwake) {
        at(firstSits, () => setRest(second, 'sitting'));
        leadSits = firstSits + between(3000, 6000);
        neighbourAsleepAt = dozeOff(second, firstSits + between(24000, 30000));
      }
      at(leadSits, () => setRest(lead, 'sitting'));

      // Assis, il bâille une dernière fois et s'endort, jamais en même temps que son voisin.
      const leadYawn = Math.max(leadSits + between(24000, 30000), neighbourAsleepAt + between(1500, 3500));
      dozeOff(lead, leadYawn);
    };

    /** Celui dont c'est le tour se lève, puis la scène recommence ; l'autre n'est pas dérangé. */
    const rouseActor = () => {
      clear();
      calm();
      const justWoke = !isAwake(actor);
      const wait = getUp(actor);
      if (wait > 0) at(wait, () => plan(0, justWoke));
      else plan(0, justWoke);
    };

    // Un coup se joue : celui qui joue est debout ; l'autre se lève en le voyant faire (s'il était assis),
    // ou sursaute au bruit des bâtonnets qui quittent la table (s'il dormait).
    if (mover !== null && stage !== null) {
      calm();
      if (!isAwake(mover)) setRest(mover, 'awake');
      const watcher = other(mover);
      const rest = restsRef.current[watcher];
      if (rest === 'sitting' || rest === 'rising') getUp(watcher);
      else if (stage !== 'reach') getUp(watcher, true);
      return clear;
    }

    if (!active) {
      // Hors attente (coup visé ou choisi) : seul celui dont c'est le tour se lève.
      calm();
      getUp(actor);
      return clear;
    }

    rouseActor();

    const onActivity = () => {
      const now = performance.now();
      if (now - lastActivity < 400) return;
      lastActivity = now;
      rouseActor();
    };

    const events = ['pointermove', 'pointerdown', 'keydown', 'wheel'] as const;
    events.forEach((name) => window.addEventListener(name, onActivity, { passive: true }));
    return () => {
      clear();
      events.forEach((name) => window.removeEventListener(name, onActivity));
    };
  }, [active, actor, left, right, reducedMotion, canRest, mover, stage]);

  return { gestures, rests, looks };
};
