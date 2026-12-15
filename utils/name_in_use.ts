/**
 * add_* commands only take names not yet used: any existing path means the name is taken. Exits non-zero before anything is generated, so a rerun never alters existing code.
 * A reserved name (one whose generated keys would overwrite another app's, e.g. API_URL) exits the same way.
 *
 * @module utils/name_in_use
 * @example
 * ```ts
 * import { exit_if_name_in_use } from "@/utils/name_in_use";
 * exit_if_name_in_use([apiDir], { label: "API", name: "admin" });
 * exit_if_name_reserved({ label: "API", name: "billing", reserved: ["api", "web"] });
 * ```
 */
import { existsSync } from "fs";

/**
 * add_* commands only take names not yet used: any existing path means the name is taken.
 * Exits non-zero before anything is generated, so a rerun never alters existing code.
 */
const exit_if_name_in_use = (paths: string[], { label, name }: { label: string; name: string }) => {
  const taken = paths.find((path) => existsSync(path));
  if (!taken) return;
  console.error(
    `Error: ${label} name "${name}" is already in use (${taken}). Choose a unique name.`,
  );
  process.exit(1);
};

const exit_if_name_reserved = ({
  label,
  name,
  reserved,
}: {
  label: string;
  name: string;
  reserved: string[];
}) => {
  if (!reserved.includes(name)) return;
  console.error(
    `Error: ${label} name "${name}" is reserved (${reserved.join(", ")}). Choose another name.`,
  );
  process.exit(1);
};

export { exit_if_name_in_use, exit_if_name_reserved };
