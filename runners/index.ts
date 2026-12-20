/**
 * Command execution runner with prereq support
 *
 * Provides utilities for executing shell commands with support for:
 * - Prerequisite commands that must succeed before main execution
 * - Recovery commands for failed prerequisites
 * - Batch execution with chunking and synchronization options
 * - Interactive prompts and timeout handling
 *
 * Note: caller should be filename (minus extension) that called the execution
 *
 * @module runners/index
 * @example
 * ```ts
 * import { execute } from "@/runners";
 * // Basic execution
 * execute({ command: "echo hello", dir: "/tmp", caller: "filename" })
 * // Multiple commands
 * execute({ command: ["cmd1", "cmd2"], dir: "/tmp", caller: "filename" })
 * // With prerequisites
 * execute({
 *   command: "main",
 *   dir: "/tmp",
 *   prereq: { command: "check", recover: "fix" },
 *   caller: "filename"
 * })
 * // With options
 * execute({
 *   command: "cmd",
 *   dir: "/tmp",
 *   options: { resolveOnErrorCode: true },
 *   caller: "filename"
 * })
 * ```
 */

import { spawn, type ChildProcessWithoutNullStreams } from "child_process";
import { mkdirSync } from "fs";
import { resolve as pathResolve } from "path";
import { getAppData } from "../readers/get_app_data";
import { chunkArray } from "../utils/chunk";
import { cacheLogCommand } from "../utils/history_cache";
import { log } from "@/utils/logger";
import { resolveShell } from "../utils/os_adapter";
import { getSetting } from "../utils/settings";
import mixOrDocker from "./nomix";

type Execution = {
  dir: string;
  command: string | string[];
  env?: NodeJS.ProcessEnv;
  options?: ExecutionOptions;
  prereq?: {
    command: string;
    dir?: string;
    recover?: string | string[];
  };
};

type PromptAndReply = [string, string];

type ExecutionOptions = {
  timeoutResolve?: number;
  timeoutReject?: number;
  prompts?: PromptAndReply[];
  forceReturnOnPrompt?: boolean;
  resolveOnErrorCode?: boolean;
};

const ExecutionDefaults: Execution = {
  dir: "",
  command: "",
  options: { forceReturnOnPrompt: true },
};

enum Arrow {
  NO = "\x1b[D",
  YES = "\x1b[C",
}

type SpawnOptions = { shell: ReturnType<typeof resolveShell>; env?: NodeJS.ProcessEnv };

type RejectOnError = { label: string; command: string; reject: (error: Error) => void };

/** Logs and rejects when the command cannot start or its stderr breaks */
const rejectOnError = (
  child: ChildProcessWithoutNullStreams,
  { label, command, reject }: RejectOnError,
) => {
  const rejectWith = (failure: string) => (error: Error) => {
    console.error(`${label} ${failure}: ${command}`, error);
    reject(error);
  };
  child.on("error", rejectWith("spawn failed"));
  child.stderr.on("error", rejectWith("stderr error"));
};

/** Runs a prereq command and resolves with its exit code */
const spawnPrereq = (command: string, dir: string, { shell, env }: SpawnOptions) =>
  new Promise<number>((resolve, reject) => {
    const executedDir = pathResolve(dir),
      [cmd, ...args] = command.split(" "),
      _madeDir = mkdirSync(executedDir, { recursive: true }),
      child = spawn(cmd, args, { cwd: executedDir, shell, env });

    child.on("close", (exitcode) => resolve(exitcode || 0));
    rejectOnError(child, { label: "Prereq", command, reject });
  });

/** Runs one recover command; rejects on a non-zero exit code */
const spawnRecover = (command: string, dir: string, { shell, env }: SpawnOptions) =>
  new Promise<void>((resolve, reject) => {
    const executedDir = pathResolve(dir),
      [cmd, ...args] = command.split(" "),
      child = spawn(cmd, args, { cwd: executedDir, shell, env });

    child.on("close", (exitcode) => {
      if (!exitcode) return resolve();
      console.error(`Recover command failed with exit code ${exitcode}: ${command}`);
      reject(new Error(`Recover command failed with exit code ${exitcode}`));
    });
    rejectOnError(child, { label: "Recover", command, reject });
  });

/** Runs the recover commands one after another */
const runRecover = (recover: string | string[], dir: string, spawnOptions: SpawnOptions) =>
  (Array.isArray(recover) ? recover : [recover]).reduce<Promise<void>>(
    async (previous, recoverCmd) => {
      await previous;
      const recoverCommand = await mixOrDocker(
        recoverCmd,
        (await getAppData())?.AppNameSnake || "",
      );
      return spawnRecover(recoverCommand, dir, spawnOptions);
    },
    Promise.resolve(),
  );

/** Runs the prereq; when it fails, runs its recover commands or throws */
const runPrereq = async (
  prereq: NonNullable<Execution["prereq"]>,
  dir: string,
  spawnOptions: SpawnOptions,
) => {
  const prereqDir = prereq.dir || dir,
    prereqCommand = await mixOrDocker(prereq.command, (await getAppData())?.AppNameSnake || ""),
    prereqResult = await spawnPrereq(prereqCommand, prereqDir, spawnOptions);

  if (prereqResult === 0) return;
  if (!prereq.recover) throw new Error(`Prereq failed: ${prereq.command}`);
  await runRecover(prereq.recover, prereqDir, spawnOptions);
};

/** Logs the commands about to run and their directory */
const logExecuting = (commands: string[], dir: string) => {
  const commandList = commands.map((cmd) => `      ${cmd}`).join("\n");
  log({ level: 1, color: "PURPLE" }, `Executing:\n${commandList}`);
  log({ level: 1, color: "TEAL" }, `      in ${dir}...\n\n`);
};

const execute = async (execution: Execution, caller: string | null = null) => {
  const { dir, command: cInit, env, options, prereq } = { ...ExecutionDefaults, ...execution },
    { timeoutResolve, timeoutReject, forceReturnOnPrompt, resolveOnErrorCode } = {
      ...ExecutionDefaults.options,
      ...options,
    },
    shell = resolveShell(await getSetting("shell")),
    commands = Array.isArray(cInit) ? cInit : [cInit],
    processedCommands = [];

  if (prereq) await runPrereq(prereq, dir, { shell, env });
  for (const cmdInit of commands) {
    const command = await mixOrDocker(cmdInit, (await getAppData())?.AppNameSnake || "");
    processedCommands.push(command);
    cacheLogCommand({ command, dir }, caller);
  }

  logExecuting(processedCommands, dir);

  for (const command of processedCommands) {
    await new Promise((resolve, reject) => {
      const executedDir = pathResolve(dir),
        [cmd, ...args] = command.split(" "),
        _madeDir = mkdirSync(executedDir, { recursive: true }),
        child = spawn(cmd, args, { cwd: executedDir, shell, env });

      child.stdout.on("data", (data) => {
        log({ level: 5 }, data.toString());
        if (options?.prompts) {
          options.prompts.forEach(([prompt, response]) => {
            if (data.toString().includes(prompt)) {
              const r = response + (forceReturnOnPrompt ? "\n" : "");
              child.stdin.write(r);
            }
          });
        }
      });

      child.stderr.on("error", (error) => {
        console.error(`Could not run ${command}:\n      ${error}`);
        reject(error || `Could not run ${command}`);
      });

      child.on("close", (exitcode) => {
        if (!resolveOnErrorCode && exitcode) {
          console.error(`Process exited with exit code ${exitcode}:\n       ${command}`);
          reject(`Process exited with ${exitcode}`);
        } else resolve(dir);
      });

      if (timeoutResolve) setTimeout(() => resolve(dir), timeoutResolve);
      if (timeoutReject) setTimeout(() => reject(new Error("Time out")), timeoutReject);
    });
  }

  return dir;
};

const executeChunk = async (executions: Execution[], caller: string | null = null) => {
  const promises = executions.map((execution) => execute(execution, caller).catch(console.error));
  return Promise.all(promises);
};

const executeAll = async (executions: Execution[], chunkSize = 5, caller: string | null = null) => {
  const queue = chunkArray(executions, chunkSize);
  let res: any[] = [];
  for (const chunk of queue) {
    res = [...res, await executeChunk(chunk, caller)];
  }
  return res;
};

const executeAllSync = async (executions: Execution[], caller: string | null = null) => {
  let res: any[] = [];
  for (const exec of executions) {
    try {
      res.push(await execute(exec, caller));
    } catch (error) {
      console.error(error);
      res.push(error);
    }
  }
  return res;
};

export { Arrow, execute, executeAll, executeAllSync };
export type { Execution };
