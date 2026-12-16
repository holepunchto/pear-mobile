const { test } = require('brittle')
const Corestore = require('corestore')
const fs = require('bare-fs')
const path = require('bare-path')
const { platform, arch } = require('which-runtime')
const PearRuntime = require('../bare')

async function createRuntime(t, { version, tried } = {}) {
  const dir = await t.tmp()
  const root = path.join(dir, 'pear-runtime')
  if (tried) {
    fs.mkdirSync(root)
    fs.writeFileSync(path.join(root, 'boot.json'), JSON.stringify({ tried }))
  }
  const store = new Corestore(path.join(root, 'corestore'))
  const core = store.get({ name: 'upgrade' })
  await core.ready()
  const upgrade = 'pear://' + core.key.toString('hex')
  await core.close()
  const runtime = new PearRuntime({
    dir,
    store,
    swarm: { destroy: () => Promise.resolve() },
    upgrade,
    name: 'app',
    version,
    updates: false
  })
  t.teardown(async () => {
    await runtime.close()
    await store.close()
  })
  await runtime.ready()
  return runtime
}

test('skips releases at or below the last tried version and accepts a newer release', async (t) => {
  const runtime = await createRuntime(t, { version: '0.0.0-rc.0', tried: '0.2.0-rc.0' })
  const { updater } = runtime
  updater.updates = true
  const payload = `/by-arch/${platform}-${arch}/app/app/app.bundle`
  await updater.drive.put(payload, Buffer.from('broken'))

  for (const version of ['0.1.0', '0.2.0-rc.0', '0.2.0-rc.0+build']) {
    await updater.drive.put('/package.json', Buffer.from(JSON.stringify({ version })))
    await updater._update()
    t.absent(updater.updated)
  }

  await updater.drive.put('/package.json', Buffer.from('{"version":"0.2.1"}'))
  await updater.drive.put(payload, Buffer.from('fixed'))
  const writeManifest = runtime._writeManifest.bind(runtime)
  let written
  runtime._writeManifest = () => (written = writeManifest())
  await updater._update()
  await written
  t.is(updater.nextVersion, '0.2.1')
})

test('checks minver against the running version even when a newer version was tried', async (t) => {
  const runtime = await createRuntime(t, { version: '0.0.0-rc.0', tried: '0.2.0-rc.0' })
  const { updater } = runtime
  updater.updates = true
  const required = []
  runtime.on('minver-required', (update) => required.push(update))

  await updater.drive.put('/package.json', Buffer.from('{"version":"0.2.0"}'))
  await updater.drive.put('/pear.json', Buffer.from('{"updates":{"minver":"0.1.0"}}'))
  await updater._update()

  t.alike(required, [{ minver: '0.1.0', version: '0.0.0-rc.0' }])
  t.absent(updater.updated)
})

test('clearUpgradeDrive clears cached content and retains metadata', async (t) => {
  const runtime = await createRuntime(t)
  const drive = runtime.updater.drive
  await drive.put('/update', Buffer.from('downloaded update'))
  t.ok(await drive.has('/update'))

  await runtime.clearUpgradeDrive()

  t.absent(await drive.has('/update'))
  t.ok(await drive.exists('/update'))
})
