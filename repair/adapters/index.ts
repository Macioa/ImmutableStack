/**
 * Maps LLM names (the llm setting) to their repair adapter functions.
 *
 * @module repair/adapters/index
 * @example
 * ```ts
 * import adapters from "@/repair/adapters";
 * const repairFn = adapters["openai"];
 * ```
 */
import { API_Fn } from "..";
import openai from "./openai";

interface Adapters {
  [key: string]: API_Fn;
}

const adapters: Adapters = {
  openai,
};

export default adapters;
export type { API_Fn };
