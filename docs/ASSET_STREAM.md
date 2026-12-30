# Private files (AssetStream)

`immutable -init` gives every project private, versioned file downloads. `-add_auth` connects them to
its users, accounts, tags and groups.

```elixir
{:ok, _} = MyApp.AssetStream.store("report-42", "/tmp/report.pdf", owner: {:user, user.id})
{:ok, _} = MyApp.AssetStream.store("handbook", path, owner: {:account, account.id}, tags: ["staff"])
{:ok, _} = MyApp.AssetStream.store("logo", path, public: true)
```

```ts
import { assets } from "@requests/assetStream";
const file = await assets.request("report-42", { priority: 1 });
const again = await assets.request("report-42", { force: true });
```

## 3D models

```ts
const file = await assets.request("robot");
const { scene } = await new GLTFLoader().parseAsync(await file.arrayBuffer(), "");
```

Use `.glb`, which holds its textures: a `.gltf` with separate files doesn't load this way. Draco and
Meshopt models work too. Projects made before this need `blob:` in `connect_src` and
`worker_src: "'self' blob:"` in `config/config.exs`. Without them textures are missing, and a Draco model
never finishes loading.

## Who can read a file

| File | Without auth | After `-add_auth` |
|---|---|---|
| `public: true` | Everyone | Everyone signed in |
| `owner: {:user, id}` | Nobody | That user |
| `owner: {:account, id}` | Nobody | The account's members, or with tags or groups only those who hold one |
| Tags or groups without an owner | Nobody | Users who hold one app-wide |

## Where files are kept

| Settings (`external_service_keys/assets.exs`) | Files are in |
|---|---|
| none | `storage/` in the umbrella, or `ASSET_DIR` |
| `ASSET_BUCKET`, `AWS_REGION` | A private S3 bucket. Its CORS rules must allow the UI's origin and expose `ETag` and `Content-Range` |
| those, `ASSET_EDGE_URL` and `ASSET_EDGE_SECRET` | The bucket, sent by an edge function (`mix imm_asset_stream.gen.edge`) |

If the bucket's CORS rules don't expose `Content-Range`, a download that is interrupted starts over from
zero, and the browser's console says so.

More than one server needs the bucket: local files are only on the server that stored them. A page that
reads from S3 or the edge needs that origin in `CSP_CONNECT_SRC`.

## Generated parts

| Part | Where |
|---|---|
| `MyApp.AssetStream`, its definition and catalog | `apps/my_app/lib/my_app/asset_stream*` |
| Table `asset_revisions` | The main database |
| Auth and token adapters | `apps/my_app_web/lib/my_app_web/asset_stream/`; `-add_auth` switches to its own in `apps/my_app_auth` |
| Download manager and progress slice | `requests/assetStream.ts`, `state/assetStream.ts` |

The logic is in the libraries `imm_asset_stream_ex` and `imm_asset_stream_ts`. Mobile apps go without:
React Native's `fetch` can't stream a file. Projects made before AssetStream are left as they are.
