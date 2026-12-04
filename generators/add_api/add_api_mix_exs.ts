import { join } from "../../utils/path";
import { generateFile } from "..";
import { ApiAppData } from "./add_api_endpoint";
import { dbNames } from "@/utils/db_names";

const add_api_mix_exs = async (apiAppData: ApiAppData) => {
  const { AppDir, AppNameSnake, ApiNameSnake, ApiNameCamel } = apiAppData;
  // The API uses the main database: its test alias names that repo (only the database app lists it in ecto_repos)
  const { Repo } = dbNames(apiAppData, AppNameSnake);
  const filename = "mix.exs";
  const apiAppName = `${AppNameSnake}_${ApiNameSnake}`;
  const dir = join(AppDir || "", `${apiAppName}`);
  const content = `defmodule ${ApiNameCamel}.MixProject do
  use Mix.Project

  def project do
    [
      compilers: Mix.compilers() ++ [:custom_compiler],
      app: :${apiAppName},
      version: "0.1.0",
      build_path: "../../_build",
      config_path: "../../config/config.exs",
      deps_path: "../../deps",
      lockfile: "../../mix.lock",
      elixir: "~> 1.18",
      elixirc_paths: elixirc_paths(Mix.env()),
      start_permanent: Mix.env() == :prod,
      aliases: aliases(),
      deps: deps()
    ]
  end

  def application do
    [
      mod: {${ApiNameCamel}.Application, []},
      extra_applications: [:logger, :runtime_tools]
    ]
  end

  defp elixirc_paths(:test), do: ["lib", "test/support"]
  defp elixirc_paths(_), do: ["lib"]

  defp deps do
    [
      {:cors_plug, "~> 3.0"},
      {:phoenix, "~> 1.8.17"},
      {:phoenix_ecto, "~> 4.5"},
      {:phoenix_live_dashboard, "~> 0.9.1"},
      {:telemetry_metrics, "~> 1.0"},
      {:telemetry_poller, "~> 1.0"},
      {:gettext, "~> 1.0"},
      {:${AppNameSnake}, in_umbrella: true},
      {:jason, "~> 1.2"},
      {:bandit, "~> 1.5"}
    ]
  end

  defp aliases do
    [
      setup: ["deps.get"],
      test: ["ecto.create --quiet -r ${Repo}", "ecto.migrate --quiet -r ${Repo}", "test"]
    ]
  end
end`;

  return generateFile({ filename, dir, content }, "add_api_mix_exs");
};

export { add_api_mix_exs };

