/**
 * Writes the core app's `mix release.component` task: releases one component with the declared
 * databases it depends on (through in_umbrella deps), so their repos start with it. Each
 * component's dockerfile runs it. Databases that are not declared, or that the component does
 * not depend on, stay out.
 *
 * @module generators/init_docker/gen_release_component_task
 * @example
 * ```ts
 * import { gen_release_component_task } from "@/generators/init_docker/gen_release_component_task";
 * await gen_release_component_task(appData);
 * ```
 */
import { join } from "../../utils/path";
import { generateFile } from "..";
import { AppData } from "@/readers/get_app_data";

const releaseComponentTask = () => `defmodule Mix.Tasks.Release.Component do
  @shortdoc "Releases one component with the declared databases it depends on"
  @moduledoc """
  Releases one component (\`mix release <name>\`) together with the databases it depends on,
  so their repos start with it, and moves the release to a directory. A database joins only
  when it is declared in \`config :imm_release_manager, components:\` (\`db: {:my_app_db, db: []}\`)
  and the component reaches its app through \`in_umbrella\` deps. Others stay out. The release
  is started as \`bin/<name>\` whichever databases it holds.

  ## Examples

      mix release.component web /release   # web, plus db when web depends on it
      mix release.component web            # prints the components it would release
  """
  use Mix.Task
  alias ImmReleaseManager.{Ui, Umbrella}

  # imm_release_manager is the umbrella root's dep: loaded when the task runs there, not when this app compiles
  @compile {:no_warn_undefined, [Ui, Umbrella]}

  @impl Mix.Task
  def run([name]), do: Mix.shell().info(Enum.join(components(name), " "))

  def run([name, dest]) do
    names = components(name)
    built = Enum.join(names, "__")
    rel = Path.join(["_build", "#{System.get_env("MIX_ENV") || "prod"}-#{built}", "rel", built])

    Mix.Task.run("release", ["--" | names])
    File.rm_rf!(dest)
    File.cp_r!(rel, dest)
    if built != name, do: start_as(dest, built, name)
  end

  @doc "The component's name, then the names of the declared databases it depends on."
  def components(name) do
    apps = Umbrella.apps()
    app = Umbrella.find!(Umbrella.components(apps), Map.keys(apps) ++ Ui.apps(), name)
    needs = Umbrella.shared(apps, [app])
    [name | for({db, db_app, _aspects} <- Umbrella.dbs(), db_app in needs, do: Atom.to_string(db))]
  end

  # The release script is named after the release (web__db): start it as bin/<name> too
  defp start_as(dest, built, name) do
    bin = Path.join(dest, "bin/#{name}")
    File.cp!(Path.join(dest, "bin/#{built}"), bin)
    File.chmod!(bin, 0o755)
  end
end
`;

const gen_release_component_task = ({ LibDir }: AppData) =>
  generateFile(
    {
      dir: join(LibDir, "lib", "mix", "tasks"),
      filename: "release.component.ex",
      content: releaseComponentTask(),
    },
    "gen_release_component_task",
  );

export { gen_release_component_task };
