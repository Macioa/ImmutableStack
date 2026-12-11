/**
 * Writes the timeline data for the evolution animation stages.
 *
 * @module generators/init_react/evolution/gen_evolution_timeline
 * @example
 * ```ts
 * import { gen_evolution_timeline } from "@/generators/init_react/evolution/gen_evolution_timeline";
 * gen_evolution_timeline(appData, "ui");
 * ```
 */
import path from "path";
import { join } from "@/utils/path";
import { generateFile } from "@/generators/index";
import { AppData } from "@/readers/get_app_data";

/** Frames at which each stage of evolution.riv arrives and departs */
const gen_evolution_timeline = async ({ AppNameSnake, AppDir }: AppData, uiName: string = "ui") => {
  const filename = "evolution_timeline.json",
    dir = join(path.join(AppDir, `${AppNameSnake}_${uiName}`), "src/assets"),
    content = `{
  "fps": 60,
  "total": 2818,
  "fade": 18,
  "stages": [
    {
      "id": "1",
      "name": "Slime mold network",
      "arrive": 0,
      "depart": 90
    },
    {
      "id": "2",
      "name": "Trilobite",
      "arrive": 186,
      "depart": 276
    },
    {
      "id": "3",
      "name": "Lobe-finned fish (Tiktaalik)",
      "arrive": 372,
      "depart": 462
    },
    {
      "id": "4",
      "name": "Quadruped reptile / early mammal",
      "arrive": 558,
      "depart": 648
    },
    {
      "id": "5",
      "name": "Tree-dwelling primate",
      "arrive": 744,
      "depart": 834
    },
    {
      "id": "6",
      "name": "Homo sapiens",
      "arrive": 930,
      "depart": 1020
    },
    {
      "id": "7",
      "name": "Human with tool / wheel",
      "arrive": 1116,
      "depart": 1206
    },
    {
      "id": "8",
      "name": "Gear and locomotive",
      "arrive": 1302,
      "depart": 1392
    },
    {
      "id": "8.5",
      "name": "Early propeller biplane",
      "arrive": 1488,
      "depart": 1578
    },
    {
      "id": "9",
      "name": "Swept-wing jet",
      "arrive": 1674,
      "depart": 1764
    },
    {
      "id": "10",
      "name": "Project Ithacus rocket",
      "arrive": 1860,
      "depart": 1950
    },
    {
      "id": "11",
      "name": "Modular orbital spacecraft",
      "arrive": 2046,
      "depart": 2136
    },
    {
      "id": "12",
      "name": "Deep-space exploration vessel",
      "arrive": 2232,
      "depart": 2322
    },
    {
      "id": "Finale",
      "name": "App logo (phoenix and React atom)",
      "arrive": 2418,
      "depart": 2818
    }
  ]
}
`;
  return generateFile({ filename, dir, content }, "gen_evolution_timeline");
};

export { gen_evolution_timeline };
