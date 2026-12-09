import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { i18n } from './i18n'

const exec = promisify(execFile)

// nginx autoindex bypasses disable_symlinks.
export async function protectSiteMount(mountpoint: string) {
  await exec('mount', [
    '--internal-only',
    '-o',
    'remount,bind,ro=recursive,nosymfollow=recursive',
    '--target',
    mountpoint,
  ])
  const { stdout } = await exec('findmnt', [
    '--uniq',
    '--submounts',
    '--noheadings',
    '--raw',
    '--output',
    'VFS-OPTIONS',
    '--mountpoint',
    mountpoint,
  ])
  if (
    stdout
      .trim()
      .split('\n')
      .some((line) => {
        const options = line.split(',')
        return !options.includes('ro') || !options.includes('nosymfollow')
      })
  ) {
    throw new Error(`Expected a read-only, nosymfollow mount at ${mountpoint}`)
  }
}

export const serviceSourceNames = {
  nextexplorer: i18n('NextExplorer'),
  filebrowser: i18n('FileBrowser Quantum'),
  nextcloud: i18n('Nextcloud'),
}
