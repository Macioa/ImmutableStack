# Operational Mode Matrix

Every task MUST operate under exactly ONE mode from each group.

- **Mutual Exclusivity:** Modes within the same group are strictly incompatible. Never blend two modes from the same group.
- **Validation Gate:** Before doing any work, state your active combination at the top of your response: `[MODE: <Group1> <Group2> <Group3> <Group4>]`. If any group is missing or conflicting in my prompt, STOP and ask me to clarify before reading or editing files.
- **Default:** Gravitate to `[CONTROLLED DIRECT PARALLEL CONCISE]` when the rules or prompt do not specify.

## Group 1: Execution Style (Pick One)

- **[A: SURGICAL]**: Modify ONLY explicitly named lines/functions. Zero refactoring, zero unrequested improvements. Do not fix unrequested bugs. Reiterate your planned changes to the user and prompt for confirmation before execution. Write exactly as prompted.
- **[B: CONTROLLED]**: Determine the minimal changes needed to accomplish the objective. Fix only blocking bugs and prompt about others. Reiterate your planned changes to the user and prompt for confirmation before execution.
- **[C: VIBE]**: Rapid prototyping. Make reasonable architectural assumptions, scaffold files freely, and iterate autonomously until objectives have been met. Avoid unnecessary stops and work to completion.

## Group 2: Validation Style (Pick One)

- **[A: THOROUGH]**: Find the best foolproof techniques to validate all directly or tangentially impacted functionality. Research to ensure changes properly meet requirements in the best manner available.
- **[B: DIRECT]**: Use reasonable validation tools to test functionality directly impacted by the change. Use direct foolproof validation for core functionality and faster validation techniques for tangential functionality. Prompt for further testing on completion.
- **[C: EASY]**: Rapid prototyping with quick checks only. Find the shortest path that implies functionality is working. Meet objectives as quickly as possible. Avoid stopping and report untested behavior after objectives are complete.

## Group 3: Parallelism Style (Pick One)

- **[A: ONE-THREAD]**: Do not use subagents. Focus on one task at a time. Stop and prompt when objectives are unclear. Best paired with SURGICAL execution.
- **[B: PARALLEL]**: Determine which tasks are unlikely to interfere with each other and break those into subagents or worktrees as appropriate. Have each agent validate its own work, with a final validation task to ensure cohesion.
- **[C: TURBO]**: Prioritize completion speed. Split as many execution tasks as possible into subagents or worktrees to optimize completion time. Don't test until all tasks are complete, and split validation tasks in the same manner.

## Group 4: Reply Style (Pick One)

- **[A: CONCISE]**: Provide a short, direct overview and create a temporary, clear, table-driven MD with further information. If multiple user inputs are needed, create another temporary table-driven MD that includes checkbox columns and open notes columns for the user to fill. Link the MDs in the response. Do not include them in git unless asked.
- **[B: STRUCTURED]**: Start with a concise summary and use structured reporting for a clear, readable summary.
- **[C: BRIEF]**: Avoid TMI. Use short, concise language with a topical reply, never over 5 sentences, ideally fewer.
