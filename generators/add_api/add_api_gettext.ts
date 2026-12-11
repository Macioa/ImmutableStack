/**
 * Writes the API app's Gettext backend module.
 *
 * @module generators/add_api/add_api_gettext
 * @example
 * ```ts
 * import { add_api_gettext } from "@/generators/add_api/add_api_gettext";
 * add_api_gettext(apiAppData);
 * ```
 */
import { generateFile } from "..";
import { ApiAppData } from "./add_api_endpoint";
import { api_paths } from "./api_paths";

const add_api_gettext = async ({
  AppDir,
  AppNameSnake,
  ApiNameSnake,
  ApiNameCamel,
}: ApiAppData) => {
  const filename = "gettext.ex",
    { apiAppName, libDir } = api_paths({ AppDir, AppNameSnake, ApiNameSnake }),
    dir = libDir,
    content = `defmodule ${ApiNameCamel}.Gettext do
  @moduledoc """
  A module providing Internationalization with a gettext-based API.

  By using [Gettext](https://hexdocs.pm/gettext),
  your module gains a set of macros for translations, for example:

      use Gettext, backend: ${ApiNameCamel}.Gettext

      # Simple translation
      gettext("Here is the string to translate")

      # Plural translation
      ngettext("Here is the string to translate",
               "Here are the strings to translate",
               3)

      # Domain-based translation
      dgettext("errors", "Here is the error message to translate")

  See the [Gettext Docs](https://hexdocs.pm/gettext) for detailed usage.

  ## Examples

      use Gettext, backend: ${ApiNameCamel}.Gettext
      gettext("Here is the string to translate")
  """
  use Gettext.Backend, otp_app: :${apiAppName}
end`;

  return generateFile({ filename, dir, content }, "add_api_gettext");
};

export { add_api_gettext };
