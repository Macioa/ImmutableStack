/**
 * Gives the modules phx.new writes for the lib and web apps a `@moduledoc` with a purpose and an
 * `## Examples` section, keeping phx.new's own text where it has one (see utils/moduledoc).
 *
 * @module injectors/init_phoenix/inject_phx_moduledocs
 * @example
 * ```ts
 * import { inject_phx_moduledocs } from "@/injectors/init_phoenix/inject_phx_moduledocs";
 * await inject_phx_moduledocs(appData);
 * ```
 */
import path from "path";
import { existsSync } from "fs";
import { AppData } from "../../readers/get_app_data";
import { inject_file, InjectType } from "../index";
import { ModuleDoc, withModuledoc } from "../../utils/moduledoc";

/** [function name, one-line @doc] for public functions phx.new leaves undocumented */
type FnDoc = [fn: string, doc: string];
type PhxModule = [file: string, module: string, doc: ModuleDoc, fnDocs?: FnDoc[]];

/** Puts each @doc above the function's first clause, once */
const withFunctionDocs = (content: string, fnDocs: FnDoc[] = []) =>
  fnDocs.reduce(
    (acc, [fn, doc]) =>
      acc.includes(`@doc "${doc}"`)
        ? acc
        : acc.replace(new RegExp(`^(  def ${fn}\\b)`, "m"), `  @doc "${doc}"\n$1`),
    content,
  );

const libModules = ({ LibDir, AppNameSnake, AppNameCamel }: AppData): PhxModule[] => [
  [
    path.join(LibDir, "lib", `${AppNameSnake}.ex`),
    AppNameCamel,
    {
      purpose: "",
      examples: `# A context in apps/${AppNameSnake}/lib/${AppNameSnake}/notes.ex
defmodule ${AppNameCamel}.Notes do
  def list_notes(repo), do: repo.all(${AppNameCamel}.Notes.Note)
end`,
    },
  ],
  [
    path.join(LibDir, "lib", AppNameSnake, "application.ex"),
    `${AppNameCamel}.Application`,
    {
      purpose: `Starts the lib app: joins the cluster hosts (${AppNameCamel}.Secrets or CLUSTER_HOSTS) through
libcluster, and supervises the cluster monitor and ${AppNameCamel}.PubSub.`,
      examples: `# Started by OTP from mix.exs (mod: {${AppNameCamel}.Application, []})
CLUSTER_HOSTS=a@localhost,b@localhost iex --sname a -S mix phx.server
Phoenix.PubSub.broadcast(${AppNameCamel}.PubSub, "topic", :message)`,
    },
  ],
];

const webModules = ({ WebDir, AppNameSnake, AppNameCamel }: AppData): PhxModule[] => {
  const web = `${AppNameCamel}Web`,
    lib = path.join(WebDir, "lib", `${AppNameSnake}_web`);
  return [
    [
      path.join(WebDir, "lib", `${AppNameSnake}_web.ex`),
      web,
      {
        purpose: "",
        examples: `defmodule ${web}.NoteController do
  use ${web}, :controller

  def index(conn, _params), do: json(conn, %{notes: []})
end`,
      },
      [
        ["static_paths", "Static asset folders and files served from priv/static."],
        ["router", `Imports for use ${web}, :router.`],
        ["channel", `Imports for use ${web}, :channel.`],
        ["controller", `Imports and aliases for use ${web}, :controller.`],
        ["live_view", `Imports for use ${web}, :live_view.`],
        ["verified_routes", "Sets up ~p verified routes against this app's endpoint and router."],
      ],
    ],
    [
      path.join(lib, "application.ex"),
      `${web}.Application`,
      {
        purpose: `Starts the web app: telemetry, the endpoint and, in dev, the Vite dev servers for the UIs.
Their supervisor compiles only in dev, since releases have no Mix.`,
        examples: `# Started by OTP from mix.exs (mod: {${web}.Application, []})
iex -S mix phx.server
Supervisor.which_children(${web}.Supervisor)`,
      },
    ],
    [
      path.join(lib, "endpoint.ex"),
      `${web}.Endpoint`,
      {
        purpose: `The web app's HTTP endpoint: serves static files and the UIs, the /socket channels and
the router, with the session and request plugs in front. The Phoenix and LiveView JS clients are
served from their packages under /vendor.`,
        examples: `${web}.Endpoint.url()
${web}.Endpoint.broadcast("room:lobby", "new_msg", %{body: "hi"})`,
      },
    ],
    [
      path.join(lib, "router.ex"),
      `${web}.Router`,
      {
        purpose: `Routes requests to the web app's controllers: the UI at /, cluster status at /nodes and
JSON under /api. LiveView pages, live("/path", SomeLive), go in a scope that pipes through
:browser. Generated routes are added below the IMMUTABLE ROUTER marker.`,
        examples: `scope "/api", ${web} do
  pipe_through(:api)
  get("/notes", NoteController, :index)
end`,
      },
    ],
    [
      path.join(lib, "telemetry.ex"),
      `${web}.Telemetry`,
      {
        purpose: `Supervises the telemetry poller and lists the Phoenix, Ecto and VM metrics shown by the
LiveDashboard.`,
        examples: `${web}.Telemetry.metrics()
live_dashboard("/dashboard", metrics: ${web}.Telemetry)`,
      },
      [
        ["start_link", "Starts the telemetry supervisor and its poller."],
        ["metrics", "The Phoenix, Ecto and VM metrics shown by the LiveDashboard."],
      ],
    ],
    [
      path.join(lib, "controllers", "error_json.ex"),
      `${web}.ErrorJSON`,
      {
        purpose: "",
        examples: `${web}.ErrorJSON.render("404.json", %{})
# => %{errors: %{detail: "Not Found"}}`,
      },
      [
        [
          "render",
          "Renders a JSON error body from the status in the template name, e.g. 404.json.",
        ],
      ],
    ],
    [
      path.join(lib, "gettext.ex"),
      `${web}.Gettext`,
      {
        purpose: "",
        examples: `use Gettext, backend: ${web}.Gettext
gettext("Here is the string to translate")`,
      },
    ],
  ];
};

const injectModuledoc = ([file, module, doc, fnDocs]: PhxModule) =>
  existsSync(file)
    ? inject_file(
        {
          file,
          injections: [
            [
              InjectType.REPLACE,
              /[\s\S]*/,
              (content: string) => withFunctionDocs(withModuledoc(content, module, doc), fnDocs),
            ],
          ],
        },
        "inject_phx_moduledocs",
      )
    : Promise.resolve([]);

const inject_phx_moduledocs = (appData: AppData) =>
  Promise.all([...libModules(appData), ...webModules(appData)].map(injectModuledoc));

export { inject_phx_moduledocs };
