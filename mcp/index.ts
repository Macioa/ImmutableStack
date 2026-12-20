#!/usr/bin/env node
/**
 * Immutable MCP server (stdio): one tool per `immutable` command, plus `git`, listed from tools.json. A call
 * runs the installed `immutable` (or IMMUTABLE_BIN) in the tool's cwd, streams each output line
 * as a progress notification when the client asks for progress, and returns the exit code and
 * the output's tail.
 *
 * @module mcp/index
 * @example
 * ```sh
 * IMMUTABLE_BIN=imm_stack_install node mcp/.build/immutable_mcp.js
 * ```
 */
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { CallToolRequestSchema, ListToolsRequestSchema } from "@modelcontextprotocol/sdk/types.js";
import TOOL_LIST from "./tools.json";
import { toArgv, Input } from "./args";
import { runImmutable } from "./run";
import { runGit } from "./git";

type ToolDef = { name: string; description: string; template?: string; inputSchema: object };
type Notify = (notification: { method: "notifications/progress"; params: object }) => Promise<void>;

const { tools: TOOLS } = TOOL_LIST as { tools: ToolDef[] };

/** template is for people, not part of the MCP tool shape */
const listed = () =>
  TOOLS.map(({ name, description, inputSchema }) => ({ name, description, inputSchema }));

const textResult = (text: string, isError = false) => ({
  content: [{ type: "text", text }],
  isError,
});

/** One progress notification per output line, when the client sent a progress token */
const progressSender = (token: string | number | undefined, notify: Notify) => {
  const counter = { count: 0 };
  return (line: string) =>
    token !== undefined &&
    notify({
      method: "notifications/progress",
      params: { progressToken: token, progress: ++counter.count, message: line },
    }).catch(() => {});
};

/** Runs the argv and reports the command, its exit code and the output's tail */
const runTool = async (argv: string[], cwd: unknown, onLine: (line: string) => void) => {
  const { code, tail } = await runImmutable(argv, { cwd: cwd ? String(cwd) : undefined, onLine });
  return textResult(`$ immutable ${argv.join(" ")}\nexit code: ${code}\n\n${tail}`, code !== 0);
};

/** Runs git (or immgit) from the project home and reports where it ran */
const gitReport = async (argv: string[], cwd: string, onLine: (line: string) => void) => {
  const { code, tail, home, bin } = await runGit(argv, { cwd, onLine });
  return textResult(
    `$ ${bin} ${argv.join(" ")}   (in ${home})\nexit code: ${code}\n\n${tail}`,
    code !== 0,
  );
};

const gitTool = (input: Input, onLine: (line: string) => void) => {
  const { cwd, args } = input,
    argv = Array.isArray(args) ? args.map(String) : [];
  if (!cwd || !argv.length) return textResult("git needs cwd and args", true);
  return gitReport(argv, String(cwd), onLine);
};

const callTool = async (name: string, input: Input, onLine: (line: string) => void) => {
  const argv = toArgv(name, input),
    { cwd } = input;
  if (name === "git") return gitTool(input, onLine);
  if (!argv) return textResult(`Unknown tool: ${name}`, true);
  if (name !== "settings" && !cwd) return textResult(`${name} needs cwd`, true);
  return runTool(argv, cwd, onLine);
};

const main = async () => {
  const server = new Server(
    { name: "immutable", version: "0.1.0" },
    { capabilities: { tools: {} } },
  );
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: listed() }));
  server.setRequestHandler(CallToolRequestSchema, async (request, extra) => {
    const { params } = request,
      { name, arguments: input = {} } = params,
      onLine = progressSender(params._meta?.progressToken, extra.sendNotification as Notify);
    return callTool(name, input as Input, onLine);
  });
  await server.connect(new StdioServerTransport());
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
