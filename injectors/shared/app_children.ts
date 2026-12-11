/**
 * Adds a child to an application.ex supervision list, once. Matches the plain list
 * (`children = [`) and the list add_queue wraps (`children = ImmQueue.children([`), and logs
 * when neither is found instead of skipping silently.
 *
 * @module injectors/shared/app_children
 * @example
 * ```ts
 * import { with_child } from "@/injectors/shared/app_children";
 * const next = with_child("MyApp.Vault.TokenStore.Keeper")(applicationEx);
 * ```
 */
import { log } from "@/utils/logger";

const CHILDREN_LIST_START = /children =\s*(?:ImmQueue\.children\(\s*)?\[\s*\n/;

const warn_missing_list = (child: string) =>
  log(
    { level: 1, color: "RED" },
    `\nCould not find the children list in application.ex: add ${child} to it by hand.\n`,
  );

const with_child = (child: string) => (content: string) => {
  const found = CHILDREN_LIST_START.test(content);
  if (content.includes(child)) return content;
  if (!found) return (warn_missing_list(child), content);
  return content.replace(CHILDREN_LIST_START, (start) => `${start}      ${child},\n`);
};

export { with_child, CHILDREN_LIST_START };
