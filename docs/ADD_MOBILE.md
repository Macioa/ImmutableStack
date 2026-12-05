# Mobile apps (add_mobile)

```bash
immutable -add_mobile            # apps/<app>_mobile (component mobile)
immutable -add_mobile driver     # apps/<app>_driver_mobile (component driver_mobile)
```

A mobile app is an Expo (React Native) app beside the UIs in `apps/`. It is built the way a UI is:

| | UI | Mobile app |
|---|---|---|
| Folder | `apps/<app>_<name>_ui` | `apps/<app>_<name>_mobile` |
| Packages | `apps/package.json` (scripts only in its own) | the same |
| Store | `src/store/index.tsx` (`@reduxjs/toolkit`, `react-redux`) | the same file, from the same generator |
| Shared code | `@utils`, `@state`, `@requests`, `@components` from `apps/<app>/lib/typescript` | the same aliases (tsconfig paths; Metro watches the folder) |
| Web | Vite | react-native-web (`w` in the Expo dev server, or `expo export --platform web`) |

Nothing mobile is installed by `-init`. The first `-add_mobile` adds Expo's packages to
`apps/package.json` and the shared Android build stages (`docker/shared/mobile.dockerfile`).

## Running it

```bash
cd apps
pnpm start:mobile        # Expo dev server: a (Android emulator), w (web), or Expo Go
pnpm typecheck:mobile
pnpm export:mobile       # the web build, through react-native-web
```

`apps/<app>_mobile/.env` sets the server it talks to (`EXPO_PUBLIC_API_URL`, `EXPO_PUBLIC_SOCKET_URL`).
The default, `10.0.2.2:4000`, is the host as an Android emulator sees it; a device needs the host's LAN
address. The shared code reads `import.meta.env.VITE_UI_API_URL` (Vite's names): the app's Babel plugin
(`babel_import_meta_env.js`) maps them to these variables. Dev CORS allows Expo's web port (8081).

Shared code runs as it is, with one difference: it keeps the login token in `localStorage`, which native
apps do not have, so a native app forgets the token on restart.

## Entities and channels

- `immutable -gen_channel room` writes `useRoomChannel` to `lib/typescript/requests`: import it from
  `@requests/RoomChannel` in a mobile app as in a UI. The demo component it writes is HTML (UIs only).
- `immutable -gen` wires an entity's reducer into the store of the app named by the genfile's `ui_path`.
  Point `ui_path` at `apps/<app>_mobile` to wire it into a mobile app. Its state (`@state/<Entity>`) and
  requests (`@requests/<Entity>`) are shared; its components (`lib/typescript/components/<entity>`) are HTML.

## Component and releases

`config/config.exs` lists the app with the other components:

```elixir
mobile: {:my_app_mobile, mobile: [:android, :ios]}
```

It is no mix component (imm_release_manager v0.0.5+): `mix phx.server` and `mix release` leave it out, and
`mix release -- web mobile` is an error. Compose leaves it out too: an app is compiled, not run.

```bash
immutable -release prod mobile        # docker/build/prod/prod__mobile.dockerfile (Android, the default)
immutable -release prod mobile ios    # prints the steps for a Mac: iOS builds need macOS and Xcode
immutable -release prod               # every component but the mobile apps
```

A mobile app is released on its own: with other components, or with `-cloud`, `-release` stops with an error.

The dockerfile is multi-stage, on `reactnativecommunity/react-native-android`: the shared `mobile_deps`
stage (packages, cached until a manifest changes), `expo prebuild`, Gradle with a cache mount, then a
`FROM scratch` stage that holds only the `.apk` and `.aab`. Build it with `--output`:

```bash
infisical run --env=prod -- docker build -f docker/build/prod/prod__mobile.dockerfile --target mobile \
  --secret id=keystore,env=MOBILE_ANDROID_KEYSTORE_BASE64 \
  --secret id=keystore_password,env=MOBILE_ANDROID_KEYSTORE_PASSWORD \
  --secret id=key_alias,env=MOBILE_ANDROID_KEY_ALIAS \
  --secret id=key_password,env=MOBILE_ANDROID_KEY_PASSWORD \
  --output type=local,dest=docker/build/prod/mobile .
```

## Signing keys

`config/prod/external_service_keys/<name>.exs` names the Android signing keys (group `<name>_android`, so
`MOBILE_ANDROID_KEYSTORE_BASE64` and so on); Infisical holds their values. They are written for prod only:
Phoenix never uses them, and a blank key in dev would make the dev server pull from Infisical. Without
them the build is signed with the debug key, which is fine for testing but not for the stores.
