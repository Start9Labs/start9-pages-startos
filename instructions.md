# Start9 Pages

## Documentation

- [Start9 Pages on GitHub](https://github.com/Start9Labs/start9-pages-startos) — package source, full reference README, and issue tracker.

## What you get on StartOS

Start9 Pages is a static website host. Point it at folders that already live in **NextExplorer**, **FileBrowser Quantum**, or **Nextcloud** on your server, or on a StartOS **shared volume**, and each folder becomes a published site. A site can also be a **redirect**, sending everyone who visits its address on to another URL:

- **One interface per site.** Every site you add gets its own set of network addresses — LAN IP, WAN IP, mDNS — on an auto-assigned port, plus the option to attach public domains and Tor `.onion` addresses.
- **No file copying.** Files are read directly from NextExplorer, FileBrowser Quantum, Nextcloud, or a shared volume (read-only mounts) — uploads, renames, and replacements there are reflected immediately.
- **Sensible defaults baked in.** Brotli and gzip compression, byte-range responses for media seeking and resumable downloads, long-lived caching for hashed JS/CSS/image/font assets, and standard security headers (`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `X-XSS-Protection`) apply to every site.

## Getting set up

**To host files, you need one of NextExplorer, FileBrowser Quantum, or Nextcloud installed first, or a shared volume Start9 Pages has access to**, with your website files already uploaded there. These are separate services, not part of Start9 Pages: install the one you choose from the Marketplace (see [Serving from a shared volume](#serving-from-a-shared-volume) for volumes). A redirect needs none of them. NextExplorer is the recommended one. Upload each site's files to a folder of their own, with the site's `index.html` directly inside it.

After install, Start9 Pages posts a critical task — **Add your first website!** — which opens the **Manage Websites** action. To add a site:

1. Click **Add** under **Websites**.
2. Give the site a **Name** — this labels its interface in StartOS.
3. Choose a **Source** — NextExplorer, FileBrowser Quantum, Nextcloud, Shared volume, or Redirect. A source you haven't installed is marked **(not installed)** (see [Redirecting an address](#redirecting-an-address)). For Shared volume, also choose the **Shared Volume**. For Nextcloud, also enter the **Nextcloud User** whose files you want served: the **Account name** Nextcloud lists for them, not their display name (default `admin`).
4. Enter the **Folder Location** — the path to the folder that holds the site's `index.html`, relative to the source's data root. For NextExplorer, start with the location name, e.g. `Files/websites/marketing-site`. For FileBrowser Quantum, it's the path inside FileBrowser Quantum's own storage (its `data` volume), e.g. `websites/marketing-site`, without any folder FileBrowser Quantum shows above it. For Nextcloud, it's the path inside that user's files (Start9 Pages resolves it to `data/<user>/files/<path>` under the hood). For a shared volume, it's the path from the volume's top level, e.g. `websites/marketing-site`.
5. _(Optional)_ Toggle **Allow CORS** on if the site needs to be readable by browsers running on other domains — most commonly for **Nostr NIP-05 identity verification**, where clients fetch `/.well-known/nostr.json` from your site. Off is the right default; only enable it on sites where you specifically need cross-origin access.
6. Save. Start9 Pages auto-assigns a port (starting at 8000), regenerates its nginx config, and exposes the site as a new interface.

If the folder contains `index.html` or `index.htm`, that file is served at the root. Folders without one are served as a browsable directory listing.

Pages can be flat files too: `about.html` is served at `/about` as well as `/about.html`. If both `about.html` and an `about` folder exist, `/about` serves `about.html`.

Start9 Pages does not follow symbolic links. A directory listing may show the link's name, but visitors can't open its target. Use a real folder for Folder Location and put the files you want to publish inside it.

If the folder contains `404.html`, that page is served whenever a visitor requests a path that doesn't exist. Sites without one fall back to nginx's stock 404 page.

You can host as many sites as you want by repeating the **Add** flow.

## Using Start9 Pages

### Visiting your hosted sites

Each site you add appears as its own interface in StartOS, named after the site. Each interface exposes the site in three ways:

- **Built-in addresses** — LAN IP, WAN IP, and mDNS, all on the site's auto-assigned port. To reach the site at these addresses you must (a) include the port in the URL and (b) trust your server's Root CA in your browser, since StartOS signs its own TLS certs for these.
- **Custom public domains** — attach one or more domains (e.g. `mydomain.com`) to the interface. This is what most people actually want: once a domain is bound you visit `https://mydomain.com` directly, no port and no Root CA trust required.
- **Tor `.onion` addresses** _(optional)_ — install the **Tor** service on your StartOS, then click **Add onion service** on the site's interface page to publish it as a hidden service. Visit the resulting `.onion` URL from any Tor-enabled browser; no port and no Root CA trust required.

### Redirecting an address

Choose **Redirect** as a site's **Source** to send its visitors somewhere else — for example an old domain you are retiring, attached to the site's interface, pointed at the site that replaced it.

- **Target URL** — where visitors go, starting with `https://` (or `http://`), e.g. `https://example.com`.
- **Keep Path** _(on by default)_ — a visitor to `/docs?page=2` goes to the target followed by `/docs?page=2`. Turn it off to send every visitor to the target URL exactly as written.
- **Permanent** _(on by default)_ — answers with a permanent redirect (301), which browsers and search engines remember. Turn it off for a temporary one (302) while the destination might still change.

Then attach the old domain to the site's interface as described above. StartOS issues its certificate, so the redirect works over `https://` as well as `http://`. **Allow CORS** has no effect on a redirect.

### Serving from a shared volume

A shared volume is storage you create in StartOS — on the server, an external drive, or a network share — and give services access to. To serve a site from one:

1. In StartOS, give Start9 Pages access to the volume under its **Shared Volumes**. **Read-only** access is enough.
2. Put the site's files in a folder on the volume, from another service or device that can write to it.
3. In **Manage Websites**, choose **Shared volume** as the Source, pick the volume, and enter the folder's path.

**Start9 Pages only reads a shared volume.** Even with read/write access it never changes, adds, or deletes anything on it.

Renaming the volume in StartOS needs no change here: the site follows it. If Start9 Pages loses access, the site keeps its settings but stops loading. Give access again, or choose another Source. If a volume is offline, the site comes back once the volume does. **Shared Volumes** lists which volumes mounted and which did not. After the last grant is revoked, the check says no volumes are granted.

### Editing or removing a site

Open **Manage Websites** again. Sites are listed in the order you added them; rename, repoint, or remove any of them from this same form. **Save** applies the new nginx config — nginx briefly restarts while the service remains running, and interfaces update to match.

You can also switch a site between sources (or change the Nextcloud user) without removing and re-adding it — change the Source on that row and save.

### Auto-assigned ports

Ports start at 8000 and increment as you add sites. Once assigned, a site keeps its port even if you reorder or rename it; removing a site frees its port for the next one you add.

### When a site doesn't load

Each site you add gets its own health check on the service page, named **Website: <name>**. It reports an uninstalled source service, a revoked or unmounted shared volume, or a missing Nextcloud account or folder. It also reports an empty folder or a home page that Start9 Pages can't read or finds in a subfolder.

## Limitations

- **Static files only.** There is no server-side runtime — no PHP, Node, CGI, or rewrites. Build dynamic sites to plain HTML/CSS/JS before uploading.
- **Files live in NextExplorer, FileBrowser Quantum, Nextcloud, or a shared volume, not in Start9 Pages.** Start9 Pages only stores the website list (which folder, which source, which port). Backups of Start9 Pages preserve that list; the file contents are backed up wherever they live. **A backup of Start9 Pages does not include a shared volume**: StartOS backs up shared volumes separately. A restored volume is a new copy, so give Start9 Pages access to it and choose it again in Manage Websites.
- **Start9 Pages does not create folders.** If a site's folder doesn't exist in the source service — never created, renamed, or deleted — the site returns 404.
