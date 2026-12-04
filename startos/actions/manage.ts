import { sdk } from '../sdk'
import { storeJson } from '../fileModels/store.json'
import { z } from '@start9labs/start-sdk'
import { i18n } from '../i18n'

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

const sources = ['nextexplorer', 'filebrowser', 'nextcloud'] as const

const sourceNames = {
  nextexplorer: i18n('NextExplorer'),
  filebrowser: i18n('FileBrowser Quantum'),
  nextcloud: i18n('Nextcloud'),
}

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
            ) as Record<(typeof sources)[number], boolean>
            const name = (id: (typeof sources)[number]) =>
              installed[id]
                ? sourceNames[id]
                : i18n('${name} (not installed)', { name: sourceNames[id] })

            const grants = await sdk.getSharedVolumes(effects).once()
            const revoked = (
              (await storeJson.read((s) => s.pages).once()) ?? []
            )
              .flatMap((p) =>
                p.source.selection === 'volume' ? [p.source.value.volume] : [],
              )
              .filter((id) => !grants.some((v) => v.id === id))
            const volumes: Record<string, string> = Object.fromEntries([
              ...grants.map((v) => [v.id, v.name]),
              ...revoked.map((id) => [id, i18n('A volume no longer shared')]),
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
                    volume: Value.select({
                      name: i18n('Shared Volume'),
                      description: i18n(
                        'The shared volume that holds the website. Give Start9 Pages access to a volume under Shared Volumes in StartOS; read-only access is enough.',
                      ),
                      default: grants[0]?.id ?? null,
                      values: volumes,
                    }),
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
  async ({ effects }) => ({
    pages: (await storeJson.read((s) => s.pages).once()) || [],
  }),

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
