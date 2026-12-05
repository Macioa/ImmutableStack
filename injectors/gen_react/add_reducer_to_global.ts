import path from "path";
import { inject_file, Injection, InjectType } from "../index";
import { ImmutableGenerator } from "@/commands/immutable_gen";

const addReducerToGlobal = async (generator: ImmutableGenerator) => {
  const { name, generate, ui_path } = generator,
    { singleUpperCamel } = name,
    { appstate } = generate,
    file = path.join(ui_path, "src/store/index.tsx"),
    additions: [RegExp, string][] = [
      [
        /import\s.*/,
        `\nimport type { ${appstate} } from '@state/${singleUpperCamel}';\nimport { ${singleUpperCamel}Reducer } from '@state/${singleUpperCamel}';`,
      ],
      [/reducer\:\scombineReducers\(\{/, `\n${singleUpperCamel}Store: ${singleUpperCamel}Reducer,`],
      [/type\s+[A-Za-z0-9_]+State\s+\=\s+\{/, `\n  ${singleUpperCamel}Store: ${appstate};`],
    ],
    // Regenerating an entity must not wire its reducer into the store twice, so the file is
    // checked once and either gets all three additions or none
    wire = (content: string) =>
      new RegExp(`\\b${singleUpperCamel}Store:`).test(content)
        ? content
        : additions.reduce(
            (acc, [pattern, addition]) => acc.replace(pattern, (match) => `${match}${addition}`),
            content,
          ),
    injections: Injection[] = [[InjectType.REPLACE, /[\s\S]*/, wire]];

  return inject_file({ file, injections }, "addReducerToGlobal");
};

export { addReducerToGlobal };
