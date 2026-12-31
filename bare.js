const PearRuntimeUpdater = require('pear-runtime-updater')
const ReadyResource = require('ready-resource')
const Corestore = require('corestore')
const Hyperswarm = require('hyperswarm')
const { platform, arch } = require('which-runtime')
const path = require('bare-path')
const { Version } = require('bare-semver')
const dir = require('bare-storage')
const fs = require('bare-fs')
const host = platform + '-' + arch

module.exports = class PearRuntime extends ReadyResource {
  constructor(opts = {}) {
    super()
    if ((!opts.store && opts.swarm) || (opts.store && !opts.swarm)) {
      throw new Error('must pass store if passing swarm and vice versa')
    }
    if (!opts.dir) opts.dir = dir.persistent()
    this.opts = opts
    if (!opts.store) opts.store = new Corestore(path.join(opts.dir, 'pear-runtime/corestore'))
    this.store = opts.store

    this.swarm = opts.swarm || null
    this.bootstrap = opts.bootstrap
    this.dir = opts.dir
    this.storage = opts.storage || path.join(this.dir, 'app-storage')
    this.skipUpdate = opts.skipUpdate || null

    const appPath = opts.app || path.join(opts.dir, 'pear-runtime', 'ota')
    const tried = readLastTriedVersion(opts.dir)
    if (!fs.existsSync(appPath)) fs.mkdirSync(appPath, { recursive: true, force: true })
    this.updater = new MobileUpdater({
      ...opts,
      app: appPath,
      skipUpdate: async () => {
        if (this.skipUpdate && (await this.skipUpdate())) return true
        const { drive, version } = this.updater
        if (!tried || tried.compare(Version.parse(version)) <= 0) return false

        const manifest = await drive.get('/package.json')
        if (!manifest) return true
        const remote = Version.parse(JSON.parse(manifest).version)
        return tried.compare(remote) >= 0
      },
      checkMinVersion: true
    })
    this.updater.on('minver-required', (update) => this.emit('minver-required', update))

    this.ready().catch(noop)
  }

  async _open() {
    await this.updater.ready()
    if (this.swarm === null) {
      const keyPair = await this.store.createKeyPair('pear-runtime')
      this.swarm = new Hyperswarm({ keyPair, bootstrap: this.bootstrap })
      this.swarm.on('connection', (connection) => this.store.replicate(connection))
      this.swarm.join(this.updater.drive.core.discoveryKey, {
        client: true,
        server: false
      })
    }
  }

  async _close() {
    if (this.opts.swarm) await this.swarm.destroy()
    await this.updater.close()
    if (this.opts.store) await this.store.close()
  }

  async clearUpgradeDrive() {
    await this.ready()
    return this.updater.drive.clearAll()
  }
}

class MobileUpdater extends PearRuntimeUpdater {
  async applyUpdate() {
    while (this.updated && !this.applied && this.bundled) {
      const { next, length } = this
      const co = this.drive.checkout(length)
      let manifest
      try {
        manifest = await co.get('/package.json')
      } finally {
        await co.close()
      }
      if (next !== this.next) continue
      if (this.applied) return
      if (!manifest) throw new Error('Missing OTA package.json')
      fs.writeFileSync(path.join(next, 'by-arch', host, 'app', this.name, 'package.json'), manifest)
      return super.applyUpdate()
    }
  }
}

function readLastTriedVersion(dir) {
  try {
    const file = path.join(dir, 'pear-runtime', 'boot.json')
    const { tried } = JSON.parse(fs.readFileSync(file, 'utf8'))
    return tried ? Version.parse(tried) : null
  } catch {
    return null
  }
}

function noop() {}
