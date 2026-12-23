'use strict'
// UnpackSync counted an entry that failed or was skipped as no longer
// pending, although it never counted it as pending. The count never reached
// zero again, so the stream never emitted 'end'. GHSA-25mm-r35j-6hgm.
const t = require('tap')
const fs = require('fs')
const { resolve } = require('path')
const Header = require('../lib/header.js')
const Unpack = require('../lib/unpack.js')
const UnpackSync = Unpack.Sync

const ent = (h, body = '') => {
  const data = Buffer.from(body)
  const block = Buffer.alloc(512)
  new Header({ mode: 0o644, ...h, size: data.length }).encode(block, 0)
  const pad = Buffer.alloc((512 - (data.length % 512)) % 512)
  return Buffer.concat([block, data, pad])
}
const EOA = Buffer.alloc(1024)

const unpack = (t, chunks, sync, opt = {}) =>
  new Promise((res, rej) => {
    const cwd = opt.cwd || t.testdir()
    const warnings = []
    // fail the test instead of hanging if the stream never ends
    const timer = setTimeout(() => {
      rej(new Error('the stream did not end'))
    }, 10000)
    const fail = er => {
      clearTimeout(timer)
      rej(er)
    }
    const u = new (sync ? UnpackSync : Unpack)({
      cwd,
      ...opt,
      onwarn: (code, message) => {
        warnings.push([code, String(message)])
      },
    })
    u.on('error', fail)
    u.on('end', () => {
      clearTimeout(timer)
      res({ cwd, warnings })
    })
    try {
      u.end(Buffer.concat([...chunks, EOA]))
    } catch (er) {
      fail(er)
    }
  })

for (const sync of [false, true]) {
  t.test(sync ? 'sync' : 'async', async t => {
    t.test('the stream ends after an entry that fails', async t => {
      const { cwd, warnings } = await unpack(
        t,
        [
          ent({ path: 'l', type: 'Link', linkpath: 'missing' }),
          ent({ path: 'after.txt', type: 'File' }, 'ok'),
        ],
        sync
      )
      t.equal(warnings.length, 1)
      t.equal(warnings[0][0], 'TAR_ENTRY_ERROR')
      t.match(warnings[0][1], /^ENOENT/)
      t.equal(fs.readFileSync(resolve(cwd, 'after.txt'), 'utf8'), 'ok')
    })

    t.test('the stream ends after an entry that is skipped', async t => {
      const cwd = t.testdir({ f: 'old' })
      const { warnings } = await unpack(
        t,
        [ent({ path: 'f', type: 'File' }, 'new')],
        sync,
        { cwd, keep: true }
      )
      t.strictSame(warnings, [])
      t.equal(fs.readFileSync(resolve(cwd, 'f'), 'utf8'), 'old')
    })
  })
}
