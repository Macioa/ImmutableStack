/**
 * Writes the evolution player, which loads Rive and plays the animation stages by scroll position.
 *
 * @module generators/init_react/evolution/gen_evolution_player
 * @example
 * ```ts
 * import { gen_evolution_player } from "@/generators/init_react/evolution/gen_evolution_player";
 * gen_evolution_player(appData, "ui");
 * ```
 */
import path from "path";
import { join } from "@/utils/path";
import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

/** Drives the Rive file: autoplay, stepping, scrubbing and cursor reactions */
const gen_evolution_player = async ({ AppNameSnake, AppDir }: AppData, uiName: string = "ui") => {
  const filename = "player.ts",
    dir = join(path.join(AppDir, `${AppNameSnake}_${uiName}`), "src/evolution"),
    content = `/**
 * Plays the evolution animation on a canvas with the Rive runtime: moves through its stages as the
 * page scrolls and parks on each.
 *
 * @module ${AppNameSnake}_${uiName}/evolution/player
 * @example
 * \`\`\`ts
 * import { startEvolution } from "./player";
 * const stop = startEvolution(document.getElementById("evolution"));
 * \`\`\`
 */
import RiveRuntime from "@rive-app/canvas-advanced-lite";
import wasmUrl from "@rive-app/canvas-advanced-lite/rive.wasm?url";
import rivUrl from "../assets/evolution.riv.br?brotli";
import timeline from "../assets/evolution_timeline.json";
import { applyReactions, makeReactions } from "./reactions";

type Drag = {
  id: number;
  x: number;
  y: number;
  pos: number;
  scrub: boolean;
  at: number;
  touch: boolean;
};

const { fps, fade, stages } = timeline;
const LAST = stages.length - 1;
const MOVE = (stages[1].arrive - stages[0].depart) / fps; // seconds per morph
const IDLE = 4000; // ms without input before autoplay resumes
const LOGO_LOOP = 60 / 18; // seconds for the logo's atom to repeat
const clamp = (v: number, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, v));
const ease = (from: number, to: number, k: number) =>
  from + (to - from) * Math.min(1, k);
const holdOf = (i: number) => (stages[i].depart - stages[i].arrive) / fps;

/** Timeline seconds for a morph position. Holds are baked in, so a parked stage loops inside its hold. */
const timeAt = (pos: number, parked: number, still: boolean) => {
  const i = Math.round(pos),
    k = Math.floor(pos),
    lo = (stages[i].arrive + (i === 0 ? fade : 0)) / fps,
    hi = i === LAST ? lo + LOGO_LOOP : stages[i].depart / fps;
  if (Math.abs(pos - i) > 1e-6) {
    const { depart } = stages[k];
    return (depart + (pos - k) * (stages[k + 1].arrive - depart)) / fps;
  }
  return still ? lo : lo + (parked % (hi - lo));
};

const loadRive = async () => {
  const [rive, bytes] = await Promise.all([
    RiveRuntime({ locateFile: () => wasmUrl }),
    fetch(rivUrl).then((r) => r.arrayBuffer()),
  ]);
  return { rive, file: await rive.load(new Uint8Array(bytes)) };
};

/** Plays the evolution inside \`host\`, which must hold a canvas. Returns a stop function. */
export const startEvolution = (host: HTMLElement | null) => {
  if (!host) return;
  const canvas = host.querySelector("canvas")!,
    abort = new AbortController(),
    { signal } = abort,
    motion = matchMedia("(prefers-reduced-motion: reduce)"),
    s = {
      pos: 0,
      target: null as number | null,
      hold: holdOf(0),
      parked: 0,
      auto: true,
      lastInput: 0,
      energy: 0,
      stir: 0,
      hover: false,
      held: false,
      button: 0,
      x: 0,
      y: 0,
      tx: 0,
      ty: 0,
      px: null as number | null,
      py: 0,
      drag: null as Drag | null,
      relaxAt: Infinity,
      last: 0,
      seen: true,
    },
    touched = () => Object.assign(s, { lastInput: performance.now(), auto: false }),
    restart = () => Object.assign(s, { pos: 0, target: null, hold: holdOf(0), auto: true }),
    step = (dir: number) => {
      const from = s.target ?? Math.round(s.pos);
      touched();
      if (from >= LAST && dir > 0) return void restart();
      s.target = clamp(from + dir, 0, LAST);
    },
    /** Pointer movement anywhere on the page: position sets the lean, distance adds energy */
    feel = (e: PointerEvent) => {
      if (motion.matches) return;
      const { width, height, left, top } = host.getBoundingClientRect(),
        reach = Math.max(width / 2, Math.min(innerWidth, innerHeight) * 0.45) || 1,
        moved = s.px == null ? 0 : Math.hypot(e.clientX - s.px, e.clientY - s.py);
      Object.assign(s, {
        stir: Math.min(1, s.stir + moved / 110),
        px: e.clientX,
        py: e.clientY,
        tx: clamp((e.clientX - left - width / 2) / reach, -1, 1),
        ty: clamp((e.clientY - top - height / 2) / reach, -1, 1),
        relaxAt: e.pointerType === "mouse" ? Infinity : performance.now() + 1200,
      });
    },
    relax = () => Object.assign(s, { tx: 0, ty: 0, px: null, relaxAt: Infinity }),
    release = (e: PointerEvent, cancelled: boolean) => {
      const { drag, held } = s,
        { left, width } = host.getBoundingClientRect();
      if (!drag || drag.id !== e.pointerId) return;
      Object.assign(s, { drag: null, held: false, lastInput: performance.now() });
      if (drag.scrub) return void (s.target = clamp(Math.round(s.pos), 0, LAST));
      if (cancelled || held) return;
      if (s.target == null && s.pos >= LAST) return void restart();
      step(e.clientX >= left + width / 2 ? 1 : -1);
    },
    /** A sideways drag scrubs the timeline */
    scrub = (drag: Drag, e: PointerEvent) => {
      const dx = e.clientX - drag.x,
        sideways = Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(e.clientY - drag.y);
      if (!drag.scrub && !s.held && sideways) {
        drag.scrub = true;
        s.target = null;
      }
      if (!drag.scrub) return;
      touched();
      s.pos = clamp(drag.pos - (dx / host.clientWidth) * 3, 0, LAST);
    },
    on = <K extends keyof HTMLElementEventMap>(
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
    ) => host.addEventListener(type, fn, { signal }),
    autoplay = (dt: number) => {
      const next = Math.floor(s.pos + 1e-6) + 1;
      if (s.hold > 0) {
        s.hold -= dt;
        if (s.hold <= 0 && s.pos >= LAST) restart();
        return;
      }
      s.pos = Math.min(next, s.pos + dt / MOVE);
      if (s.pos >= next - 1e-9) Object.assign(s, { pos: next, hold: holdOf(next) });
    },
    travel = (target: number, dt: number) => {
      const dir = Math.sign(target - s.pos);
      s.pos += (dir * dt) / MOVE;
      if ((target - s.pos) * dir <= 0) Object.assign(s, { pos: target, target: null });
    },
    stirred = () => Math.max(s.hover || s.held ? 1 : 0, s.stir),
    advance = (dt: number, now: number) => {
      const { pos: before, drag } = s,
        still = motion.matches;
      if (drag?.touch && !drag.scrub && now - drag.at > 280) s.held = true;
      if (now > s.relaxAt) relax();
      switch (true) {
        case drag?.scrub:
          break;
        case s.target != null:
          travel(s.target!, dt);
          break;
        case still || drag != null:
          break;
        case s.auto:
          autoplay(dt);
          break;
        case now - s.lastInput > IDLE:
          Object.assign(s, {
            auto: true,
            hold: Number.isInteger(s.pos) ? holdOf(s.pos) : 0,
          });
      }
      s.parked = s.pos === before ? s.parked + dt : 0;
      s.stir *= Math.exp(-dt * 1.1);
      s.energy = ease(s.energy, still ? 0 : stirred(), dt * 10);
      s.x = ease(s.x, still ? 0 : s.tx, dt * 8);
      s.y = ease(s.y, still ? 0 : s.ty, dt * 8);
      s.button = ease(s.button, s.pos >= LAST && s.hover ? 1 : 0, dt * 8);
    },
    onScreen = new IntersectionObserver(([entry]) => {
      s.seen = entry.isIntersecting;
    });

  window.addEventListener("pointermove", feel, { signal });
  window.addEventListener("pointerdown", feel, { signal });
  window.addEventListener(
    "scroll",
    () => {
      if (!motion.matches) s.stir = Math.min(1, s.stir + 0.25);
    },
    { passive: true, signal },
  );
  document.documentElement.addEventListener("mouseleave", relax, { signal });
  on("pointerenter", (e) => {
    s.hover = e.pointerType === "mouse";
  });
  on("pointerleave", () => {
    s.hover = false;
  });
  on("pointerdown", (e) => {
    if (e.button > 0) return;
    if (e.isTrusted) host.setPointerCapture(e.pointerId);
    s.drag = {
      id: e.pointerId,
      x: e.clientX,
      y: e.clientY,
      pos: s.pos,
      scrub: false,
      at: performance.now(),
      touch: e.pointerType !== "mouse",
    };
  });
  on("pointermove", (e) => {
    const { drag } = s;
    if (!drag || drag.id !== e.pointerId) return;
    scrub(drag, e);
  });
  on("pointerup", (e) => release(e, false));
  on("pointercancel", (e) => release(e, true));
  on("keydown", (e) => {
    const dir = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!dir) return;
    e.preventDefault();
    step(dir);
  });
  onScreen.observe(host);

  loadRive()
    .then(({ rive, file }) => {
      if (signal.aborted) return file.delete();
      const artboard = file.defaultArtboard(),
        renderer = rive.makeRenderer(canvas),
        main = new rive.LinearAnimationInstance(artboard.animationByName("evolution"), artboard),
        reactions = makeReactions(rive, artboard),
        machine = new rive.StateMachineInstance(
          artboard.stateMachineByName("interaction"),
          artboard,
        ),
        inputs = Object.fromEntries(
          Array.from({ length: machine.inputCount() }, (_, i) => machine.input(i)).map((input) => [
            input.name,
            input.asNumber(),
          ]),
        ),
        render = (dt: number) => {
          const density = Math.min(2, devicePixelRatio || 1),
            size = Math.max(1, Math.round(host.clientWidth * density)),
            time = timeAt(s.pos, s.parked, motion.matches);
          if (canvas.width !== size) Object.assign(canvas, { width: size, height: size });
          main.time = time;
          main.apply(1);
          applyReactions(reactions, time, s);
          Object.entries({
            leanX: s.x,
            leanY: s.y,
            energy: s.energy,
            button: s.button,
          }).forEach(([name, v]) => {
            inputs[name].value = v * 100;
          });
          machine.advance(dt);
          artboard.advance(dt);
          renderer.clear();
          renderer.save();
          renderer.align(
            rive.Fit.contain,
            rive.Alignment.center,
            { minX: 0, minY: 0, maxX: size, maxY: size },
            artboard.bounds,
          );
          artboard.draw(renderer);
          renderer.restore();
          canvas.classList.add("ready");
        },
        frame = (now: number) => {
          const dt = Math.min(0.1, (now - s.last) / 1000);
          if (signal.aborted)
            return void [main, ...reactions, machine, renderer, artboard, file].forEach((o) =>
              o.delete(),
            );
          rive.requestAnimationFrame(frame);
          s.last = now;
          if (!s.seen) return;
          advance(dt, now);
          render(dt);
        };
      rive.requestAnimationFrame(frame);
    })
    .catch((error) => console.error("Evolution animation did not load", error));

  return () => {
    onScreen.disconnect();
    abort.abort();
  };
};
`;
  return generateFile({ filename, dir, content }, "gen_evolution_player");
};

export { gen_evolution_player };
