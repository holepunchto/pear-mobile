# pear-mobile

Embeddable Pear runtime for mobile applications. Provides storage path and bare workers via worklets.

```sh
npm install pear-mobile react-native-bare-kit
```

This module integrates Pear into React-Native-based Mobile applications.

See [pear-runtime](https://github.com/holepunchto/pear-runtime) for Pear's embeddable runtime module for Desktop Devices.

## MVP - EXPERIMENTAL

This library is MVP and Experimental.

## OS Support

- Android
- iOS

## Requirements

`react-native-bare-kit` MUST be declared in the project root's `package.json` `dependencies` field. React Native's autolinking only scans the application's own dependencies, so that is what decides whether the native module is compiled into the build. A copy that arrives transitively is enough for the JavaScript `require` and not enough for the natives, which fails at runtime rather than at build time.

`react-native-bare-kit` also sets `minSdk 29` in its own Gradle config, so the application's Android minimum SDK has to be at least 29. In an Expo project that is done with `expo-build-properties`:

```sh
npx expo install expo-build-properties
```

```json
{
  "expo": {
    "plugins": [
      [
        "expo-build-properties",
        {
          "android": {
            "minSdkVersion": 29
          }
        }
      ]
    ]
  }
}
```

In a plain React Native project, raise `minSdkVersion` in `android/build.gradle` directly.

Native code selects the bundle to load. See [pear-runtime-react-native](https://github.com/holepunchto/pear-runtime-react-native) for the Expo config plugin and boot guard.

## Usage

In React Native, start the worker from the root component. If you use the [native boot guard](https://github.com/holepunchto/pear-runtime-react-native#boot-control), confirm the running bundle before calling `PearRuntime.run()`.

```js
import PearRuntime from 'pear-mobile'
import { useEffect } from 'react'
import bundle from './worker.bundle.js'

export default function App() {
  useEffect(() => {
    const IPC = PearRuntime.run('/worker.bundle', bundle, [])
    return () => IPC.destroy()
  }, [])

  return null
}
```

In the Bare worker, create the runtime and listen for updates.

```js
const PearRuntime = require('pear-mobile')
const { version, upgrade, productName } = require('./package.json')

const pear = new PearRuntime({ version, upgrade, name: productName })
pear.updater.on('updated', async () => {
  await pear.updater.applyUpdate()
  console.log('Restart the app to load the update.')
})
```

## Quick Starts

```sh
git clone https://github.com/holepunchto/hello-pear-react-native
```

For end-to-end instructions from building to deploying with [Pear](https://docs.pears.com) see [hello-pear-react-native](https://github.com/holepunchto/hello-pear-react-native) boilerplate.

## Features

- Peer-to-Peer Over-the-Air (P2P OTA) updates (via [pear-runtime-updater](https://www.github.com/holepunchto/pear-runtime-updater))
- Run workers in [Bare](https://github.com/holepunchto/bare) Threads
- Application storage management

## Application metadata

The runtime takes its identity from the application's `package.json`:

```json
{
  "name": "example-app",
  "productName": "ExampleApp",
  "version": "1.0.0",
  "upgrade": "pear://<real-drive-key>"
}
```

- **`upgrade`** must be a real Pear link, created with `pear touch`. It is parsed when the updater is constructed, so a placeholder value throws at construction even when `updates` is `false`. Disabling updates does not make the field optional.
- **`productName`** is what gets passed as `name`, and it must match the application directory inside every architecture payload exactly. See [Making updates](#making-updates).
- **`version`** is compared against the payload manifest version to decide whether an update applies. It must be valid [SemVer][semver], and it also has to stay in sync with the native app version that boot control compares against, see [pear-runtime-react-native](https://github.com/holepunchto/pear-runtime-react-native#version-synchronization).

## API

### React Native

#### `const IPC = PearRuntime.run(filename, bundle, argv)`

Starts a [Bare](https://github.com/holepunchto/bare) worker and returns a duplex stream. The worker accesses the other end of the stream through `Bare.IPC`.

- **`filename`** is the bundle's path inside the worker, such as `'/worker.bundle'`.
- **`bundle`** is the [bundled worker](#workers) imported by the app.
- **`argv`** is an array of strings passed to the worker as `Bare.argv`. Pass `[]` for no arguments.

### Bare

#### `const pear = new PearRuntime(opts)`

Creates the runtime inside the worker. Only `upgrade` and `name` are required.

| Option       | Description                                                                                                | Default                                            |
| ------------ | ---------------------------------------------------------------------------------------------------------- | -------------------------------------------------- |
| `upgrade`    | Pear link to the update drive. Supply a valid link even when updates are disabled.                         | Required                                           |
| `name`       | The app's `productName`. Must match the directory in each [platform payload](#payload-layout).             | Required                                           |
| `version`    | The running bundle's `package.json` version, used for update and [`minver` checks](#native-compatibility). | `'0.0.0-0'`                                        |
| `updates`    | Set to `false` to disable automatic update checks.                                                         | `true`                                             |
| `skipUpdate` | A sync or async callback. Return `true` to skip the current update check.                                  | No callback                                        |
| `dir`        | Base directory for the runtime's files.                                                                    | The app's persistent directory from `bare-storage` |
| `app`        | Directory where `applyUpdate()` installs `app.bundle`, `package.json` and assets.                          | `<dir>/pear-runtime/ota`                           |
| `storage`    | App data directory exposed as `pear.storage`.                                                              | `<dir>/app-storage`                                |
| `store`      | [Corestore](https://github.com/holepunchto/corestore) for the update drive.                                | A new store at `<dir>/pear-runtime/corestore`      |
| `swarm`      | [Hyperswarm](https://github.com/holepunchto/hyperswarm) for replicating the update drive.                  | A new swarm                                        |

> [!IMPORTANT]
> When using [pear-runtime-react-native](https://github.com/holepunchto/pear-runtime-react-native#boot-control), keep the default `dir` and `app` unless your native loader uses matching paths. Changing these options only affects the worker.
>
> The native loader looks for updates in `pear-runtime/ota/` and records boot state in `pear-runtime/boot.json`. Both paths are relative to Application Support on iOS and `context.filesDir` on Android. To choose a different directory for app data alone, set `storage`.

If you supply either `store` or `swarm`, you must supply both and handle replication and lifecycle yourself.

#### `pear.storage`

The path your app can use to store its data.

#### `pear.updater`

The [pear-runtime-updater](https://github.com/holepunchto/pear-runtime-updater) instance. Once `updated` fires, you can call `await pear.updater.applyUpdate()` immediately. It reads `package.json` from the downloaded bundle's checkout and writes it beside `app.bundle` before swapping the directory into place.

#### `await pear.ready()`

Waits for the updater to open and the default swarm to start looking for peers. The first update check may still be in progress.

#### `await pear.clearUpgradeDrive()`

Clears cached update content while retaining drive metadata. Call this when the updater is idle. The next update may need to download the full payload.

#### `await pear.close()`

Closes the updater and Corestore and destroys the Hyperswarm. This also applies to instances you supplied.

## Workers

Bare workers run as worklets through `react-native-bare-kit`. The worker is bundled ahead of time and imported by the app, which has two consequences:

- The bundle must exist before the first native build.
- It must be rebuilt after every change to the worker or to any of the worker's dependencies.

A stale worker bundle is not detected by anything, so it is worth wiring into a script:

```sh
npx bare-pack --host ios-arm64 --host ios-arm64-simulator --host ios-x64-simulator \
  --host android-arm64 --linked --out ./src/worker.bundle.js ./workers/main.js
```

Worker bundles are usually generated and gitignored, which means a CI or EAS checkout does not have one. Adding the bundling step to the EAS lifecycle covers that:

```json
{
  "scripts": {
    "eas-build-post-install": "npm run bundle:bare"
  }
}
```

## Making updates

VERY EXPERIMENTAL, MOST DEFINITELY WILL CHANGE.

Update listening and apply logic lives in [pear-runtime-updater](https://www.github.com/holepunchto/pear-runtime-updater).

Publish releases in [increasing SemVer order](https://github.com/holepunchto/pear-runtime-react-native#version-synchronization). With the default OTA directory, `pear-mobile` reads `tried` from `pear-runtime/boot.json` at startup. After a fallback, it skips releases at or below that version. The updater checks again when the drive advances.

First allocate a pear link if you haven't using [`pear`](https://github.com/holepunchto/pear):

```sh
pear touch
```

Store this link in the `package.json` `upgrade` field of a project.

### Payload layout

The updater resolves exactly one path inside the drive, and nothing else:

```
/by-arch/<platform>-<arch>/app/<productName>
```

So for `productName` `ExampleApp` a deployment folder looks like this:

```
/package.json
/pear.json
/by-arch
  /[...platform-arch]
    /app
      /ExampleApp
        /app.bundle
        /assets
```

The `<productName>` directory is mandatory. Without it the updater finds no entries under its prefix and throws `update not found`.

Root `package.json` is mandatory too. There is no update at all without a manifest version to compare, and `pear-mobile` copies that manifest in next to the installed `app.bundle` before applying, which is what the native boot control later reads.

The host is computed on the device from the Bare runtime's own platform and architecture, so a missing architecture is not a fallback situation: devices of that architecture simply find no update. A payload must therefore cover every architecture the app ships to, including the simulator hosts for anyone testing OTA in a simulator.

### Building the payload

For React Native, bundling needs a `metro.config.js` in the project root that extends `@react-native/metro-config`. In an Expo project, extend both:

```js
const { getDefaultConfig: getRNConfig, mergeConfig } = require('@react-native/metro-config')
const { getDefaultConfig: getExpoConfig } = require('expo/metro-config')

module.exports = mergeConfig(getRNConfig(__dirname), getExpoConfig(__dirname))
```

In a plain React Native project, drop the Expo half and use `getRNConfig(__dirname)` alone. Either way `@react-native/metro-config` belongs in the project devDependencies at the version matching the project React Native, together with `@react-native-community/cli`, which `npx react-native bundle` delegates to and fails without:

```sh
npm install --save-dev @react-native/metro-config @react-native-community/cli
```

> [!IMPORTANT]
> Bundle the frontend into a directory named exactly `productName`, once per platform:

```sh
npx react-native bundle --platform ios --dev false --entry-file index.js \
  --bundle-output out/ios/ExampleApp/app.bundle --assets-dest out/ios/ExampleApp
npx react-native bundle --platform android --dev false --entry-file index.js \
  --bundle-output out/android/ExampleApp/app.bundle --assets-dest out/android/ExampleApp
```

Then let [pear-build](https://github.com/holepunchto/pear-build) assemble the deployment folder:

```sh
npx pear-build \
  --package ./package.json \
  --config ./pear.json \
  --ios-arm64 ./out/ios/ExampleApp \
  --ios-arm64-simulator ./out/ios/ExampleApp \
  --ios-x64-simulator ./out/ios/ExampleApp \
  --android-arm64 ./out/android/ExampleApp \
  --target dist
```

`pear-build` copies `package.json` and `pear.json` into the target, mirrors each input directory under the right host, and validates the directory name against `productName`, so a mismatch fails the build instead of producing a payload the updater cannot resolve. `--config` is mandatory for mobile builds, which are detected by `react-native-bare-kit` appearing in the app's dependencies.

### Native compatibility

`pear.json` sits beside `package.json` and holds the oldest app version an OTA payload is compatible with:

```json
{
  "updates": {
    "minver": "0.0.0-0"
  }
}
```

Before downloading the payload, the updater compares the running `version` with `updates.minver` from the same drive checkout. If `version` is lower, it skips the update and `pear` emits `minver-required` with `{ minver, version }`. Your app decides whether to prompt the user to install a newer store build.

Leave `minver` alone for an ordinary JS-only payload. Raise it to the version of the native release that introduced the change when a payload needs a newer native build.

### Stage and seed

Now go to the deployment folder and stage this onto the link with `pear stage`

```sh
pear stage {link-from-touch} {path-to-payload}
```

Now seed it. Any build out there on a lower version will trigger the update flow.

[semver]: https://semver.org

## LICENSE

Apache-2.0
