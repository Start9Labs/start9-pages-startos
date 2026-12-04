import { createHash } from 'crypto'
import { manifest as FilebrowserManifest } from 'filebrowser-quantum-startos/startos/manifest'
import { manifest as NextcloudManifest } from 'nextcloud-startos/startos/manifest'
import { manifest as NextexplorerManifest } from 'nextexplorer-startos/startos/manifest'
import { SubContainer, T } from '@start9labs/start-sdk'
import { StoreConfig, storeJson } from './fileModels/store.json'
import { i18n } from './i18n'
import { sdk } from './sdk'
import { serviceSourceNames } from './utils'

const nginxUser = 'nginx'
const indexNames = ['index.html', 'index.htm']

export const main = sdk.setupMain(async ({ effects }) => {
  console.info(i18n('Starting Start9 Pages...'))

  // A health check can restart without rebuilding the serving container.
  let serving: { folder: FolderProbe; volumes: Map<string, Volume> } | undefined
  let hadSharedVolumes = false

  // Reactive nginx daemon: the stored `pages` list is read INSIDE the builder,
  // where `constRetry` drives a reconcile rather than firing `effects.restart()`
  // — so adding, removing, or editing a page updates the daemon in place and the
  // service stays `running`. nginx serves every page from one process (all
  // `listen` ports live in a single config), so a single reconciled daemon is the
  // right shape: per-page daemons would mean N nginx containers each binding one
  // of the MultiHost ports, more moving parts for no correctness gain. What the
  // reconciler must react to is surfaced through HASHED fields — the dependency
  // mounts ride in the subcontainer descriptor, and the effective nginx config
  // content rides in `exec.env.CONF_HASH` — so nginx restarts exactly when a page
  // add/remove/edit changes the config it serves.
  return sdk.Daemons.dynamic(effects, async ({ effects }) => {
    const pages = (await storeJson.read((s) => s.pages).const(effects)) || []
    const grants = await sdk.getSharedVolumes(effects).const()
    hadSharedVolumes ||= grants.length > 0

    // ========================
    // Handle dependency mounts
    // ========================

    let mounts = sdk.Mounts.of().mountVolume({
      volumeId: 'main',
      subpath: null,
      mountpoint: '/data',
      readonly: false,
    })

    const used = (source: ServiceSource['selection']) =>
      pages.some((p) => p.source.selection === source)
    const installed = {
      filebrowser:
        used('filebrowser') && (await isInstalled(effects, 'filebrowser')),
      nextcloud: used('nextcloud') && (await isInstalled(effects, 'nextcloud')),
      nextexplorer:
        used('nextexplorer') && (await isInstalled(effects, 'nextexplorer')),
    }

    if (installed.filebrowser) {
      mounts = mounts.mountDependency<typeof FilebrowserManifest>({
        dependencyId: 'filebrowser',
        volumeId: 'data',
        subpath: null,
        mountpoint: mountpoints.filebrowser,
        readonly: true,
      })
    }
    if (installed.nextcloud) {
      mounts = mounts.mountDependency<typeof NextcloudManifest>({
        dependencyId: 'nextcloud',
        volumeId: 'nextcloud',
        subpath: 'data',
        mountpoint: `${mountpoints.nextcloud}/data`,
        readonly: true,
      })
    }
    if (installed.nextexplorer) {
      mounts = mounts.mountDependency<typeof NextexplorerManifest>({
        dependencyId: 'nextexplorer',
        volumeId: 'data',
        subpath: null,
        mountpoint: mountpoints.nextexplorer,
        readonly: true,
      })
    }

    // ===========
    // Setup nginx
    // ===========

    const serverBlocks: string[] = [
      `server {
    listen 80;
    listen [::]:80;
    server_name _;
    return 444; # silently close connection
}`,
    ]

    for (const page of pages) {
      const { port, cors, source } = page

      if (source.selection === 'redirect') {
        const { target, keepPath, permanent } = source.value
        const to = keepPath
          ? `${target.replace(/\/+$/, '')}$request_uri`
          : target
        serverBlocks.push(`server {
    listen ${port};
    listen [::]:${port};
    server_name _;
    return ${permanent ? 301 : 302} "${to}";
}`)
        continue
      }

      // Adding any `add_header` in a server block replaces the http-level set
      // for that server, so when CORS is on we repeat the security headers.
      const corsHeaders = cors
        ? `
    add_header X-Frame-Options SAMEORIGIN;
    add_header X-Content-Type-Options nosniff;
    add_header Referrer-Policy strict-origin-when-cross-origin;
    add_header X-XSS-Protection "1; mode=block";
    add_header Access-Control-Allow-Origin "*";
    add_header Access-Control-Allow-Methods "GET, HEAD, OPTIONS";
    add_header Access-Control-Allow-Headers "*";`
        : ''

      const block = `server {
    listen ${port};
    listen [::]:${port};
    server_name _;
    absolute_redirect off;
    root "${rootOf(source)}";
    # Visitors read only real files and folders beneath the source; links resolve nowhere.
    disable_symlinks on from="${sourceBase(source)}";
    index ${indexNames.join(' ')};${corsHeaders}
    error_page 404 /404.html;
    error_page 418 = @range_request;
    location / {
        if ($http_range) {
            return 418;
        }
        try_files $uri $uri.html $uri/ =404;
        autoindex on;
    }
    location @range_request {
        # Compression turns range responses into full 200 responses.
        gzip off;
        brotli off;
        brotli_static off;
        # Index files resolve here: an index redirect would re-enter location / with error_page spent.
        try_files $uri $uri.html ${indexNames.map((name) => `\${uri}${name}`).join(' ')} $uri/ =404;
        autoindex on;
    }
}`
      serverBlocks.push(block)
    }

    const defaultConf = serverBlocks.join('\n\n')

    // The daemon runs off a lazy subcontainer, so the config can't be written
    // into its rootfs from here. Instead we write it to the `main` volume (also
    // mounted at /data in the container) and point nginx at it with `-c`. A
    // sha256 of the effective config rides in `exec.env.CONF_HASH`, which the
    // reconciler hashes — so nginx restarts precisely when the config changes.
    await sdk.volumes.main.writeFile('nginx/nginx.conf', nginxFile)
    await sdk.volumes.main.writeFile('nginx/conf.d/default.conf', defaultConf)

    const confHash = createHash('sha256')
      .update(nginxFile)
      .update(defaultConf)
      .digest('hex')

    /**
     *  ======================== Daemons ========================
     */
    const primary = sdk.SubContainer.of(
      effects,
      { imageId: 'pages' },
      mounts,
      'primary',
    )

    const daemons = sdk.Daemons.of(effects)
      .addOneshot('volumes', {
        subcontainer: primary,
        exec: {
          fn: async (sub) => {
            const volumes = new Map<string, Volume>()
            for (const { id, name } of grants) {
              const outcome = await sub.tryMountSharedVolume({
                id,
                mountpoint: volumeMount(id),
                readonly: true,
              })
              const mounted = outcome.kind !== 'unavailable'
              if (mounted && Buffer.byteLength(name) <= mountpointNameMaxBytes)
                await sub.tryMountSharedVolume({
                  id,
                  mountpoint: volumePath(name),
                  readonly: true,
                })
              volumes.set(id, { name, mounted })
            }
            serving = { folder: new FolderProbe(sub), volumes }
            return null
          },
        },
        // A first grant leaves no shared mount for the reconciler to refresh.
        uses: grants.map(({ id, name }) => [id, name]),
        requires: [],
      })
      .addDaemon('primary', {
        subcontainer: primary,
        exec: {
          command: [
            'nginx',
            '-c',
            '/data/nginx/nginx.conf',
            '-g',
            'daemon off;',
          ],
          env: { CONF_HASH: confHash },
        },
        ready: {
          display: i18n('Hosting'),
          fn: () =>
            sdk.healthCheck.checkPortListening(effects, 80, {
              successMessage: i18n('Ready to serve web pages'),
              errorMessage: i18n('Unavailable'),
            }),
        },
        requires: ['volumes'],
      })

    const unreachable = (
      source: FolderSource,
      volumes: Map<string, Volume>,
    ) => {
      if (source.selection !== 'volume')
        return installed[source.selection]
          ? null
          : i18n(
              "${source} is not installed. Install it and upload this website's files to it, or choose a different Source in Manage Websites.",
              { source: sourceName(source, volumes) },
            )
      const volume = volumes.get(source.value.volume)
      if (!volume)
        return i18n(
          'Start9 Pages no longer has access to the shared volume this website is served from. Give it access under Shared Volumes in StartOS, or choose a different Source in Manage Websites.',
        )
      if (!volume.mounted)
        return i18n(
          'The shared volume ${name} is not available. The website is served again once it is.',
          { name: volume.name },
        )
      return null
    }

    let all: ReturnType<typeof daemons.addHealthCheck> = daemons
    for (const page of pages.filter(hasFolder)) {
      all = all.addHealthCheck(`site-${page.port}`, {
        ready: {
          display: i18n('Website: ${name}', { name: page.name }),
          trigger: sdk.trigger.cooldownTrigger(30_000),
          fn: async () => {
            const { folder, volumes } = serving!
            const problem = unreachable(page.source, volumes)
            if (problem) return { result: 'failure' as const, message: problem }
            return diagnose(folder, page.source, volumes).catch((e) => {
              console.error(e)
              return {
                result: 'failure' as const,
                message: i18n(
                  'Could not check "${path}" in ${source}: ${error}',
                  {
                    path: page.source.value.path,
                    source: sourceName(page.source, volumes),
                    error: String(e?.message ?? e),
                  },
                ),
              }
            })
          },
        },
        requires: ['primary'],
      })
    }
    // Dropping the check leaves its last published result on the service page.
    if (!hadSharedVolumes) return all
    return all.addHealthCheck('shared-volumes', {
      ready: {
        display: i18n('Shared Volumes'),
        gracePeriod: 0,
        trigger: sdk.trigger.onceTrigger,
        fn: () => sharedVolumeHealth(serving!.volumes),
      },
      requires: ['primary'],
    })
  })
})

const isInstalled = (effects: T.Effects, id: ServiceSource['selection']) =>
  sdk.getServiceManifest(effects, id, (m) => m !== null).const()

const sourceName = (source: FolderSource, volumes: Map<string, Volume>) =>
  source.selection === 'volume'
    ? (volumes.get(source.value.volume)?.name ?? source.value.volume)
    : serviceSourceNames[source.selection]

function sharedVolumeHealth(volumes: ReadonlyMap<string, Volume>) {
  if (!volumes.size)
    return {
      result: 'disabled' as const,
      message: i18n('No shared volumes granted.'),
    }

  const names = (mounted: boolean) =>
    [...volumes.values()]
      .filter((v) => v.mounted === mounted)
      .map((v) => v.name)
      .join(', ')
  const mounted = names(true)
  const unavailable = names(false)
  return {
    result: unavailable ? ('failure' as const) : ('success' as const),
    message: [
      mounted && i18n('Mounted read-only: ${names}', { names: mounted }),
      unavailable && i18n('Not available: ${names}', { names: unavailable }),
    ]
      .filter(Boolean)
      .join('; '),
  }
}

class FolderProbe {
  constructor(private readonly sub: { exec: SubContainer<any>['exec'] }) {}

  private async run(cmd: string[], answers: (number | null)[]) {
    const res = await this.sub.exec(cmd, { user: nginxUser })
    if (!answers.includes(res.exitCode))
      throw new Error(
        `${cmd.join(' ')} exited ${res.exitCode ?? res.exitSignal}: ${String(res.stderr).trim()}`,
      )
    return res
  }

  private async ok(cmd: string[]) {
    return (await this.run(cmd, [0, 1])).exitCode === 0
  }

  private async findIn(path: string, query: string[]) {
    const { stdout } = await this.run(
      ['find', '-H', path, ...query, '-print0'],
      [0],
    )
    return String(stdout)
      .split('\0')
      .filter(Boolean)
      .map((p) => p.slice(path.length + 1))
      .sort()
  }

  isDir = (path: string) => this.ok(['test', '-d', path])
  isLink = (path: string) => this.ok(['test', '-L', path])
  exists = (path: string) => this.ok(['test', '-e', path])
  entries = (path: string) =>
    this.findIn(path, ['-mindepth', '1', '-maxdepth', '1'])

  async readableFile(path: string) {
    return (
      (await this.ok(['test', '-f', path])) && this.ok(['test', '-r', path])
    )
  }

  async folders(path: string) {
    return (
      await this.findIn(path, [
        '-mindepth',
        '1',
        '-maxdepth',
        '1',
        '-type',
        'd',
      ])
    ).filter((name) => !name.startsWith('.'))
  }

  async nestedIndex(path: string) {
    const found = await this.findIn(path, [
      '-mindepth',
      '2',
      '-maxdepth',
      '4',
      '-type',
      'f',
      '(',
      ...indexNames.flatMap((name, i) =>
        i ? ['-o', '-name', name] : ['-name', name],
      ),
      ')',
    ])
    return found.sort((a, b) => a.split('/').length - b.split('/').length)[0]
  }

  async nextcloudAccounts() {
    return (
      await this.findIn(`${mountpoints.nextcloud}/data`, [
        '-mindepth',
        '2',
        '-maxdepth',
        '2',
        '-type',
        'd',
        '-name',
        'files',
      ])
    ).map((p) => p.split('/')[0])
  }
}

const shown = (names: string[]) =>
  names.length === 0
    ? i18n('none')
    : names.length <= 10
      ? names.map((n) => `"${n}"`).join(', ')
      : `${names
          .slice(0, 10)
          .map((n) => `"${n}"`)
          .join(
            ', ',
          )} ${i18n('and ${count} more', { count: names.length - 10 })}`

async function diagnose(
  folder: FolderProbe,
  source: FolderSource,
  volumes: Map<string, Volume>,
): Promise<{ result: 'success' | 'failure'; message: string }> {
  const name = sourceName(source, volumes)
  const failure = (message: string) => ({ result: 'failure' as const, message })
  const base = sourceBase(source)

  if (source.selection === 'nextcloud') {
    const user = source.value.user
    if (!(await folder.isDir(base)))
      return failure(
        i18n(
          'Nextcloud has no account named "${user}". Accounts on this server: ${accounts}. In Manage Websites, enter the account name, not the display name.',
          { user, accounts: shown(await folder.nextcloudAccounts()) },
        ),
      )
  }

  const segments = source.value.path
    .split('/')
    .filter((s) => s !== '' && s !== '.')
  const path = segments.join('/') || '.'

  let dir = base
  for (const [i, segment] of segments.entries()) {
    const next = `${dir}/${segment}`
    if (await folder.isLink(next))
      return failure(
        i18n(
          '"${link}" in ${source} is a link. Start9 Pages serves only real folders and files: set Folder Location to the folder the link points to, or replace the link with the files.',
          { link: segments.slice(0, i + 1).join('/'), source: name },
        ),
      )
    if (await folder.isDir(next)) {
      dir = next
      continue
    }
    if (i === segments.length - 1 && (await folder.exists(next)))
      return failure(
        i18n(
          '"${path}" in ${source} is a file, not a folder. Set Folder Location to the folder that holds the website\'s files.',
          { path, source: name },
        ),
      )

    const siblings = await folder.folders(dir)
    const match = siblings.find(
      (s) => s.toLowerCase() === segment.toLowerCase(),
    )
    const hint = match
      ? ` ${i18n('Did you mean "${match}"? Folder names are case-sensitive.', { match })}`
      : ''
    const parent = segments.slice(0, i).join('/')

    if (i === 0 && source.selection === 'nextexplorer' && !siblings.length)
      return failure(
        i18n(
          "NextExplorer has no locations yet. Start NextExplorer, which creates its Files location, then upload this website's files there.",
        ),
      )

    if (i === 0 && source.selection === 'nextexplorer')
      return failure(
        i18n(
          'NextExplorer has no location named "${location}". Its locations: ${found}. Start Folder Location with the location name, e.g. Files/websites/my-site.',
          { location: segment, found: shown(siblings) },
        ) + hint,
      )

    return failure(
      (parent
        ? i18n(
            '"${path}" not found in ${source}: "${parent}" has no folder "${folder}". Its folders: ${found}. Create the folder in ${source} and upload the website\'s files to it, or correct Folder Location in Manage Websites.',
            {
              path,
              source: name,
              parent,
              folder: segment,
              found: shown(siblings),
            },
          )
        : i18n(
            '"${path}" not found in ${source}: it has no top-level folder "${folder}". Its top-level folders: ${found}. Create the folder in ${source} and upload the website\'s files to it, or correct Folder Location in Manage Websites.',
            { path, source: name, folder: segment, found: shown(siblings) },
          )) + hint,
    )
  }

  const entries = await folder.entries(dir)
  if (entries.length === 0)
    return failure(
      i18n(
        'The folder "${path}" in ${source} is empty. Upload the website\'s files to it.',
        { path, source: name },
      ),
    )

  const index = indexNames.find((file) => entries.includes(file))
  if (index) {
    if (await folder.isLink(`${dir}/${index}`))
      return failure(
        i18n(
          '"${link}" in ${source} is a link. Start9 Pages serves only real folders and files: set Folder Location to the folder the link points to, or replace the link with the files.',
          { link: [...segments, index].join('/'), source: name },
        ),
      )
    if (!(await folder.readableFile(`${dir}/${index}`)))
      return failure(
        i18n(
          'Start9 Pages cannot read "${file}" in "${path}" from ${source}.',
          {
            file: index,
            path,
            source: name,
          },
        ),
      )
    return {
      result: 'success',
      message: i18n('Serving "${path}" from ${source}', { path, source: name }),
    }
  }

  const miscased = entries.find((name) =>
    indexNames.includes(name.toLowerCase()),
  )
  if (miscased)
    return failure(
      i18n(
        '"${path}" in ${source} has "${file}", but only a lowercase index.html or index.htm is served as the home page. Rename it in ${source}.',
        { path, source: name, file: miscased },
      ),
    )

  const nested = await folder.nestedIndex(dir)
  if (nested) {
    const target = [...segments, ...nested.split('/').slice(0, -1)].join('/')
    return failure(
      i18n(
        '"${path}" in ${source} has no index.html, so visitors see a list of its files. The website\'s home page is at "${nested}" inside it: set Folder Location to "${target}" in Manage Websites.',
        { path, source: name, nested, target },
      ),
    )
  }

  return {
    result: 'success',
    message: i18n(
      'Serving "${path}" from ${source} as a list of its files, since it has no index.html or index.htm',
      { path, source: name },
    ),
  }
}

const mountpoints = {
  filebrowser: '/mnt/filebrowser',
  nextcloud: '/mnt/nextcloud',
  nextexplorer: '/mnt/nextexplorer',
}

const mountpointNameMaxBytes = 255
// Every package mounts a shared volume under its name here; Pages itself reads only `volumeMount`.
const volumePath = (name: string) => `/mnt/volumes/${name}`
// A volume name can contain characters nginx rejects, and nginx's `disable_symlinks from=` needs a real directory with no link in its path.
const volumeMount = (id: string) => `/mnt/volume-ids/${id}`

type Volume = { name: string; mounted: boolean }

type Page = StoreConfig['pages'][number]
type FolderSource = Exclude<Page['source'], { selection: 'redirect' }>
type ServiceSource = Exclude<FolderSource, { selection: 'volume' }>

const hasFolder = (page: Page): page is Page & { source: FolderSource } =>
  page.source.selection !== 'redirect'

const sourceBase = (source: FolderSource) =>
  source.selection === 'nextcloud'
    ? `${mountpoints.nextcloud}/data/${source.value.user}/files`
    : source.selection === 'volume'
      ? volumeMount(source.value.volume)
      : mountpoints[source.selection]

const rootOf = (source: FolderSource) =>
  `${sourceBase(source)}/${source.value.path}`

const nginxFile = `user  ${nginxUser};
worker_processes  auto;
include /etc/nginx/modules/*.conf;

error_log  /var/log/nginx/error.log notice;
pid        /var/run/nginx.pid;

events {
    worker_connections  1024;
}

http {
    include       /etc/nginx/mime.types;
    default_type  application/octet-stream;
    log_format  main  '$remote_addr - $remote_user [$time_local] "$request" '
                    '$status $body_bytes_sent "$http_referer" '
                    '"$http_user_agent" "$http_x_forwarded_for"';

    sendfile on;
    tcp_nopush on;
    tcp_nodelay on;
    keepalive_timeout 65;
    keepalive_requests 10000;
    types_hash_max_size 4096;
    server_names_hash_max_size 2048;
    server_names_hash_bucket_size 256;

    access_log  /var/log/nginx/access.log  main;

    brotli on;
    brotli_comp_level 5;           # 1–11, 4–6 is a good balance
    brotli_static on;              # serve precompressed .br files if present
    brotli_types
        text/plain
        text/css
        text/javascript
        application/javascript
        application/json
        application/xml
        application/xml+rss
        image/svg+xml
        font/woff
        font/woff2;

    gzip on;
    gzip_disable "msie6";
    gzip_vary on;
    gzip_proxied any;
    gzip_comp_level 6;
    gzip_buffers 16 8k;
    gzip_min_length 1024;
    gzip_http_version 1.1;

    gzip_types
        text/plain
        text/css
        text/xml
        text/javascript
        application/javascript
        application/json
        application/xml
        application/xml+rss
        application/atom+xml
        application/vnd.ms-fontobject
        application/x-font-ttf
        font/opentype
        image/svg+xml
        application/x-font-woff
        application/font-woff
        application/font-woff2;

    # Site files keep their names when replaced, so nothing may be cached for long
    map $sent_http_content_type $expires {
        "~*text/html"                 epoch;
        "~*application/json"          epoch;
        default                       1h;
    }
    expires $expires;

    add_header X-Frame-Options SAMEORIGIN;
    add_header X-Content-Type-Options nosniff;
    add_header Referrer-Policy strict-origin-when-cross-origin;
    add_header X-XSS-Protection "1; mode=block";

    include /data/nginx/conf.d/*.conf;
}`
