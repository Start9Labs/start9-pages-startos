import { sdk } from '../sdk'
import { StoreConfig, storeJson } from '../fileModels/store.json'
import { z } from '@start9labs/start-sdk'
import { i18n } from '../i18n'
import { serviceSourceNames } from '../utils'

const { InputSpec, Value, List, Variants } = sdk

const pathPattern = {
  regex:
    '^(\\.|[a-zA-Z0-9_ -][a-zA-Z0-9_ .-]*|([a-zA-Z0-9_ .-][a-zA-Z0-9_ -]+\\.*)+)(/[a-zA-Z0-9_ -][a-zA-Z0-9_ .-]*|/([a-zA-Z0-9_ .-][a-zA-Z0-9_ -]+\\.*)+)*/?$',
  description: i18n('Must be a valid file path'),
}

const userPattern = {
  regex: "^(?! )(?!.* $)(?!\\.\\.?$)[a-zA-Z0-9 _.@'-]+$",
  description: i18n(
    "May only contain letters, digits, spaces and the characters _ . @ - ', with no space at the start or end.",
  ),
}

const targetPattern = {
  regex: '^https?://[^\\s"$\\\\{};]+$',
  description: i18n(
    'Must start with http:// or https://, with no spaces, quotes, $, backslashes, braces or semicolons',
  ),
}

const folderLocation = (description: string, placeholder: string) =>
  Value.text({
    name: i18n('Folder Location'),
    required: true,
    minLength: 1,
    default: null,
    description,
    placeholder,
    patterns: [pathPattern],
  })

type ServiceSourceId = keyof typeof serviceSourceNames
const sources = Object.keys(serviceSourceNames) as ServiceSourceId[]

const readPages = async () =>
  (await storeJson.read((s) => s.pages).once()) ?? []

const volumeIdsByPort = (pages: StoreConfig['pages']) =>
  new Map(
    pages.flatMap(({ port, source }) =>
      source.selection === 'volume'
        ? [[port, source.value.volume] as const]
        : [],
    ),
  )

export const inputSpec = InputSpec.of({
  pages: Value.list(
    List.obj(
      { name: i18n('Websites') },
      {
        displayAs: '{{name}}',
        uniqueBy: { all: ['port', 'name'] },
        spec: InputSpec.of({
          port: Value.hidden(z.number().nullable()),
          name: Value.text({
            name: i18n('Name'),
            minLength: 1,
            description: i18n(
              'A unique name to identify this website (e.g. "Marketing Site")',
            ),
            placeholder: 'My Website',
            required: true,
            default: null,
          }),
          source: Value.dynamicUnion(async ({ effects }) => {
            const installed = Object.fromEntries(
              await Promise.all(
                sources.map(
                  async (id) =>
                    [
                      id,
                      await sdk
                        .getServiceManifest(effects, id, (m) => m !== null)
                        .once(),
                    ] as const,
                ),
              ),
            ) as Record<ServiceSourceId, boolean>
            const name = (id: ServiceSourceId) =>
              installed[id]
                ? serviceSourceNames[id]
                : i18n('${name} (not installed)', {
                    name: serviceSourceNames[id],
                  })

            const grants = await sdk.getSharedVolumes(effects).once()
            const grantIds = new Set(grants.map(({ id }) => id))
            const savedIds = new Set(
              volumeIdsByPort(await readPages()).values(),
            )
            const revoked = [...savedIds].filter((id) => !grantIds.has(id))
            // StartOS maps select labels back to IDs; labels must be unique.
            const volumes: Record<string, string> = Object.fromEntries([
              ...grants.map(({ id, name }) => [id, `"${name}"`]),
              ...revoked.map((id) => [
                id,
                `(${i18n('A volume no longer shared')}, ${id})`,
              ]),
            ])

            return {
              name: i18n('Source'),
              default:
                sources.find((id) => installed[id]) ??
                (grants.length ? 'volume' : null),
              description: i18n(
                "Where this website's files are stored. NextExplorer, FileBrowser Quantum and Nextcloud are separate services: install the one you choose and upload the website's files to it before you add the website here. A shared volume is storage you create in StartOS and give Start9 Pages access to under Shared Volumes. Start9 Pages serves the files from there, read-only, and never copies them.\n- NextExplorer: a folder in one of its locations\n- FileBrowser Quantum: a folder in its file storage\n- Nextcloud: a folder in one Nextcloud user's files\n- Shared volume: a folder on a shared volume Start9 Pages has access to\n- Redirect: no files; every request is sent on to another URL",
              ),
              disabled: Object.keys(volumes).length ? false : ['volume'],
              variants: Variants.of({
                nextexplorer: {
                  name: name('nextexplorer'),
                  spec: InputSpec.of({
                    path: folderLocation(
                      i18n(
                        "The folder that holds the website's index.html, starting with the NextExplorer location name (usually Files). If the folder has no index.html or index.htm, visitors see a list of its files.",
                      ),
                      'e.g. Files/websites/marketing-site',
                    ),
                  }),
                },
                filebrowser: {
                  name: name('filebrowser'),
                  spec: InputSpec.of({
                    path: folderLocation(
                      i18n(
                        "The folder that holds the website's index.html, as a path from the top of FileBrowser Quantum's files. If the folder has no index.html or index.htm, visitors see a list of its files.",
                      ),
                      'e.g. websites/marketing-site',
                    ),
                  }),
                },
                nextcloud: {
                  name: name('nextcloud'),
                  spec: InputSpec.of({
                    user: Value.text({
                      name: i18n('Nextcloud User'),
                      required: true,
                      minLength: 1,
                      default: 'admin',
                      description: i18n(
                        'The account name, not the display name, of the Nextcloud user whose files hold the website.',
                      ),
                      placeholder: 'e.g. admin',
                      patterns: [userPattern],
                    }),
                    path: folderLocation(
                      i18n(
                        "The folder that holds the website's index.html, as a path inside that user's Nextcloud files. If the folder has no index.html or index.htm, visitors see a list of its files.",
                      ),
                      'e.g. websites/marketing-site',
                    ),
                  }),
                },
                volume: {
                  name: grants.length
                    ? i18n('Shared volume')
                    : i18n('Shared volume (none shared with Start9 Pages)'),
                  spec: InputSpec.of({
                    volume: Value.dynamicSelect(() => ({
                      name: i18n('Shared Volume'),
                      description: i18n(
                        'The shared volume that holds the website. Give Start9 Pages access to a volume under Shared Volumes in StartOS; read-only access is enough.',
                      ),
                      default: grants[0]?.id ?? null,
                      values: volumes,
                      disabled: revoked,
                    })),
                    path: folderLocation(
                      i18n(
                        "The folder that holds the website's index.html, as a path from the top of the shared volume. If the folder has no index.html or index.htm, visitors see a list of its files.",
                      ),
                      'e.g. websites/marketing-site',
                    ),
                  }),
                },
                redirect: {
                  name: i18n('Redirect'),
                  spec: InputSpec.of({
                    target: Value.text({
                      name: i18n('Target URL'),
                      required: true,
                      minLength: 1,
                      default: null,
                      description: i18n(
                        'Where visitors are sent, e.g. https://example.com',
                      ),
                      placeholder: 'https://example.com',
                      patterns: [targetPattern],
                    }),
                    keepPath: Value.toggle({
                      name: i18n('Keep Path'),
                      description: i18n(
                        'Send each visitor to the same path and query on the target, so /docs?page=2 goes to the target URL followed by /docs?page=2. Off sends every request to the target URL as written.',
                      ),
                      default: true,
                    }),
                    permanent: Value.toggle({
                      name: i18n('Permanent'),
                      description: i18n(
                        'Answer with 301 (permanent), which browsers and search engines remember. Off answers with 302 (temporary), for a move that may still change.',
                      ),
                      default: true,
                    }),
                  }),
                },
              }),
            }
          }),
          cors: Value.toggle({
            name: i18n('Allow CORS'),
            description: i18n(
              'Allow cross-origin requests from any domain. Required for use cases like Nostr NIP-05 verification. Leave off unless you know you need it.',
            ),
            default: false,
          }),
        }),
      },
    ),
  ),
})

export const manage = sdk.Action.withInput(
  // id
  'manage',

  // metadata
  async ({ effects }) => ({
    name: i18n('Manage Websites'),
    description: i18n('Add, edit, and remove websites'),
    warning: null,
    allowedStatuses: 'any',
    group: null,
    visibility: 'enabled',
  }),

  // form input specification
  inputSpec,

  // optionally pre-fill the input form
  async () => ({ pages: await readPages() }),

  // the execution function
  async ({ effects, input }) => {
    // The SDK's validator lets an empty string past `required` and `patterns`.
    if (
      input.pages.some(
        ({ name, source }) => !name || Object.values(source.value).includes(''),
      )
    ) {
      throw new Error(
        i18n(
          'Every website needs a name and every field of its source filled in',
        ),
      )
    }

    if (input.pages.some(({ source }) => source.selection === 'volume')) {
      const grants = await sdk.getSharedVolumes(effects).once()
      const grantIds = new Set(grants.map(({ id }) => id))
      const saved = volumeIdsByPort(await readPages())
      // Only an existing site may keep a revoked source ID.
      if (
        input.pages.some(
          ({ port, source }) =>
            source.selection === 'volume' &&
            !grantIds.has(source.value.volume) &&
            (port === null || saved.get(port) !== source.value.volume),
        )
      ) {
        throw new Error(i18n('Choose a volume shared with Start9 Pages.'))
      }
    }

    const usedPorts = new Set(
      input.pages.filter((p) => !!p.port).map((p) => p.port as number),
    )

    const pages = input.pages.map((page) => {
      const port = page.port || getPort(usedPorts)
      usedPorts.add(port)
      return { ...page, port }
    })

    await storeJson.write(effects, { pages })
  },
)

export function getPort(usedPorts: Set<number>) {
  let port = 8000
  while (usedPorts.has(port)) {
    port++
  }
  return port
}
