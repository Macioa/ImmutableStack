import path from "path";
import { join } from "@/utils/path";
import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

// Mixes the cursor reaction timelines
const gen_evolution_reactions = async (
  { AppNameSnake, AppDir }: AppData,
  uiName: string = "ui",
) => {
  const filename = "reactions.ts";
  const dir = join(path.join(AppDir, `${AppNameSnake}_${uiName}`), "src/evolution");
  const content = `import type {
  Artboard,
  LinearAnimationInstance,
  RiveCanvas,
} from "@rive-app/canvas-advanced-lite";

const NAMES = ["lean_right", "lean_left", "lean_down", "lean_up", "excited"];
const GAIN = 40; // the reactions are baked at this multiple of their real offset

export const makeReactions = (rive: RiveCanvas, artboard: Artboard) =>
  NAMES.map(
    (n) =>
      new rive.LinearAnimationInstance(
        artboard.animationByName(\`evolution_\${n}\`),
        artboard,
      ),
  );

// apply(mix) lerps, so later reactions fade earlier ones. Solving the weights back to front
// makes the result exactly base + sum(weight * offset).
export const applyReactions = (
  reactions: LinearAnimationInstance[],
  time: number,
  { x, y, energy }: { x: number; y: number; energy: number },
) => {
  const weights = [x, -x, y, -y, energy].map(
    (v) => Math.max(0, Math.min(1, v)) / GAIN,
  );
  const { mixes } = weights.reduceRight<{ left: number; mixes: number[] }>(
    (s, v) => ({ left: s.left - v, mixes: [v / s.left, ...s.mixes] }),
    { left: 1, mixes: [] },
  );
  reactions.forEach((reaction, i) => {
    if (mixes[i] < 0.0005) return;
    reaction.time = time;
    reaction.apply(mixes[i]);
  });
};
`;
  return generateFile({ filename, dir, content }, "gen_evolution_reactions");
};

export { gen_evolution_reactions };
