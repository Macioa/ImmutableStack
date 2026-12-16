/**
 * Lets the core app's contexts use an add_db database a genfile names: adds the database app as a
 * dependency of the core app, adds Scrivener pagination to its repo and checks the repo out in
 * the core app's tests (DataCase and test_helper). Each edit is made once; the main database
 * needs none of them.
 *
 * @module injectors/gen_phoenix/inject_gen_db
 * @example
 * ```ts
 * import { inject_gen_db } from "@/injectors/gen_phoenix/inject_gen_db";
 * await inject_gen_db(generator);
 * ```
 */
import path from "path";
import { edit_once_if_exists } from "../shared/whole_file";
import { ImmutableGenerator } from "@/commands/immutable_gen";

/** Applies edit to file unless marker is already there */
const once = (file: string, marker: string, edit: (content: string) => string) =>
  edit_once_if_exists(file, marker, edit, "inject_gen_db");

/** The generated context paginates through the repo, as the main Repo does */
const withRepoPagination = (content: string) =>
  content.replace(/\nend\s*$/, "\n\n  use Scrivener\nend\n");

const inject_gen_db = async ({ AppData, target }: ImmutableGenerator) => {
  const { Db } = target,
    { LibDir, AppNameSnake } = AppData,
    { OtpApp, Repo } = Db,
    dep = `{:${OtpApp}, in_umbrella: true}`,
    mainDep = new RegExp(`(\\{:${AppNameSnake}_db, in_umbrella: true\\},?\\n)`),
    owner = /( *)pid = Ecto\.Adapters\.SQL\.Sandbox\.start_owner!\([^\n]*\n *on_exit\([^\n]*\n/,
    mainMode = /( *)(Ecto\.Adapters\.SQL\.Sandbox\.mode\([^\n]*\n)/;

  return Db.Main
    ? []
    : Promise.all([
        once(path.join(LibDir, "mix.exs"), dep, (content) =>
          content.replace(mainDep, `$1      ${dep},\n`),
        ),
        once(path.join(LibDir, "test/support/data_case.ex"), `start_owner!(${Repo},`, (content) =>
          content.replace(
            owner,
            (match, indent) =>
              `${match}${indent}${OtpApp}_pid = Ecto.Adapters.SQL.Sandbox.start_owner!(${Repo}, shared: not tags[:async])\n` +
              `${indent}on_exit(fn -> Ecto.Adapters.SQL.Sandbox.stop_owner(${OtpApp}_pid) end)\n`,
          ),
        ),
        once(
          path.join(Db.DbDir, "lib", AppNameSnake, Db.RepoFile),
          "use Scrivener",
          withRepoPagination,
        ),
        once(path.join(LibDir, "test/test_helper.exs"), `mode(${Repo},`, (content) =>
          content.replace(mainMode, `$1$2$1Ecto.Adapters.SQL.Sandbox.mode(${Repo}, :manual)\n`),
        ),
      ]);
};

export { inject_gen_db };
