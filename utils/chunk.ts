/**
 * Splits an array into chunks of a given size.
 *
 * @module utils/chunk
 * @example
 * ```ts
 * import { chunkArray } from "@/utils/chunk";
 * chunkArray([1, 2, 3, 4, 5], 2); // [[1, 2], [3, 4], [5]]
 * ```
 */
const chunkArray = (arr: any[], size: number) =>
  Array.from({ length: Math.ceil(arr.length / size) }, (_, i) =>
    arr.slice(i * size, i * size + size),
  );

export { chunkArray };
