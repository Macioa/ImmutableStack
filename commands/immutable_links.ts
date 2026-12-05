/**
 * immutable -links
 *
 * Prints quick links to the project's common back end and front end folders and files
 * (migrations, schemas, router, components, state, store, ...). Run from the umbrella root.
 */
import { exitOnError } from "@/utils/exit";
import { getAppData } from "@/readers/get_app_data";
import { run_links } from "@/composite/links/command";

const main = async () => run_links((await getAppData()) || {});

main().catch(exitOnError);
