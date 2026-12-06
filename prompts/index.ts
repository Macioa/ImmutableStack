/**
 * Asks a question on the terminal and resolves with the answer, or the default when the answer is empty.
 *
 * @module prompts/index
 * @example
 * ```ts
 * import { promptUser } from "@/prompts";
 * const name = await promptUser("Project name", "my_app");
 * ```
 */
import { createInterface } from "readline";

export const promptUser = async (question: string, defaultValue?: string): Promise<string> => {
  const rl = createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  return new Promise((resolve) => {
    const defaultText = defaultValue ? ` (${defaultValue})` : "";
    rl.question(`${question}${defaultText}: `, (answer) => {
      rl.close();
      resolve(answer.trim() || defaultValue || "");
    });
  });
};
