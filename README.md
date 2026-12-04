<p align="center">
  <img src="icon.svg" alt="Start9 Pages Logo" width="21%">
</p>

# Start9 Pages on StartOS

> Everything not listed in this document should behave the same as upstream
> nginx. If a feature, setting, or behavior is not mentioned here, the
> upstream documentation is accurate and fully applicable — see the
> Documentation section of `instructions.md` for links.

Start9 Pages is static web hosting for files you already have on this server. Point it at a folder in NextExplorer, FileBrowser Quantum, or Nextcloud, or on a StartOS shared volume, and it serves that folder as a website — one nginx process, one port and one address per site. A site can instead redirect: every request to its address is sent on to another URL.

- **Upstream repo:** <https://github.com/Start9Labs/start9-pages-startos>
- **Wrapper repo:** <https://github.com/Start9Labs/start9-pages-startos>

---

## Table of Contents

- [Image and Container Runtime](#image-and-container-runtime)
- [Volume and Data Layout](#volume-and-data-layout)
- [File Models](#file-models)
- [Dependencies](#dependencies)
- [Network Access and Interfaces](#network-access-and-interfaces)
- [Installation and First-Run Flow](#installation-and-first-run-flow)
- [Actions](#actions)
- [Tasks](#tasks)
- [Health Checks](#health-checks)
- [Backups and Restore](#backups-and-restore)
- [Limitations and Differences](#limitations-and-differences)
- [Quick Reference for AI Consumers](#quick-reference-for-ai-consumers)

---

## Image and Container Runtime

One image, built locally around nginx with Brotli.

| Property      | Value                                              |
| ------------- | -------------------------------------------------- |
| Image         | Built from `Dockerfile`                            |
| Architectures | x86_64, aarch64                                    |
| Command       | `nginx -c /data/nginx/nginx.conf -g 'daemon off;'` |

| Subcontainer | Purpose                                                                                                           |
| ------------ | ----------------------------------------------------------------------------------------------------------------- |
| `primary`    | The nginx daemon — the one to `attach` to — and the `volumes` oneshot that mounts shared volumes before it starts |

**The daemon is dynamic, and that is the point.** Adding, editing, or removing a site does not restart the service: the whole page list is read inside a reconciling daemon builder, so nginx is updated in place and the service stays running throughout.

One nginx process serves every site — all the `listen` directives live in one config — so a single reconciled daemon is the right shape. Per-site daemons would mean one nginx container per site, each binding one port, for no correctness gain.

The reconciler restarts nginx when its config or dependency mounts change, or a shared-volume grant changes. The nginx config hash rides in `exec.env.CONF_HASH` and the grants' ids and names ride in the `volumes` oneshot's `uses`. Catalog invalidations also refresh containers that attempted a shared-volume mount, even if the ids and names did not change.

**The config is written to the volume, not the container's root filesystem.** The daemon runs off a lazily-created subcontainer, so nothing can be written into its rootfs beforehand — instead both config files go to the `main` volume, which is also mounted in the container, and nginx is pointed at them explicitly.

## Volume and Data Layout

One volume of its own, plus a read-only view of whichever source each site uses.

| Volume | Mount Point | Purpose                                     |
| ------ | ----------- | ------------------------------------------- |
| `main` | `/data`     | `store.json` and the generated nginx config |

**None of the website content is here.** Each site's files stay on the source service's own volume, mounted read-only into this container — FileBrowser Quantum's at `/mnt/filebrowser`, Nextcloud's user files (its `data` directory, not its configuration) at `/mnt/nextcloud/data`, NextExplorer's at `/mnt/nextexplorer`. This package serves them; it never copies them.

**Start9 Pages mounts each shared volume read-only twice**, whatever access the grant gives: at `/mnt/volumes/<volume name>`, the path every package uses, and at `/mnt/volume-ids/<volume id>`, which is the one nginx and the site checks read. A read/write grant lets it do nothing a read-only grant doesn't. The `volumes` oneshot uses `tryMountSharedVolume` to skip an offline volume without failing the start. A name longer than Linux's 255-byte path component gets no name mount, which does not affect its sites. The id mount keeps volume names out of the nginx config, and is a real mount rather than a link because `disable_symlinks` (see below) serves nothing through a link. A site's path is relative to the volume's top level.

## File Models

One model, holding the whole site list.

| File         | Format | Modelled                | Written by                 |
| ------------ | ------ | ----------------------- | -------------------------- |
| `store.json` | JSON   | Yes — `FileHelper.json` | The Manage Websites action |

Each entry carries a port, a display name, whether CORS is on, and a source — a Nextcloud user and path, a FileBrowser Quantum or NextExplorer path, a shared volume's id and a path on it, or a redirect's target URL with whether the path is kept and whether the redirect is permanent. That list drives everything: the interfaces published, the dependencies enabled, the mounts attached, and the nginx config generated.

**The nginx config is generated, never edited.** Both files are rewritten from the site list on every reconcile, so a hand edit is replaced the next time anything changes.

What the generated config does that is worth knowing:

- **An extensionless URL falls back to a flat `.html` file before a folder.** `/about` serves `about.html` when there is no file named `about`, even if an `about/` folder exists; `/about/` still serves that folder's index.
- **A redirect site is a single `return`** — `301`, or `302` when it is not permanent, to the target URL, with `$request_uri` appended when the path is kept (after any trailing `/` on the target is dropped). CORS has no effect on it, and it mounts nothing.
- **A catch-all server block closes any connection that does not match a site**, silently, rather than serving something by accident.
- **Turning CORS on re-states the security headers.** nginx's `add_header` replaces the inherited set for a server block rather than adding to it, so the CORS block repeats the frame, sniffing, referrer, and XSS headers it would otherwise drop.
- **Links are not followed.** `disable_symlinks on`, from the source's top level, makes nginx refuse a link anywhere in a site's Folder Location or beneath it, so a site can only serve real files inside its own folder. A shared volume can be written by other services and devices; this is what keeps a link placed there from publishing files outside the site. A link answers 403, and the site's check names a link in the Folder Location or as the home page.
- **Byte-range requests bypass dynamic compression.** This preserves `206 Partial Content` responses for media seeking and resumable downloads, including file types normally compressed with gzip or Brotli.

## Dependencies

Three, all optional, defined in `startos/dependencies.ts`, and each enabled only while a site actually uses it — a disabled one imposes nothing. NextExplorer is the default source for a new site.

| Dependency     | Kind     | Version                     | Enabled when                                 |
| -------------- | -------- | --------------------------- | -------------------------------------------- |
| `filebrowser`  | `exists` | `>=#quantum:2.0.2-stable:3` | Any site is sourced from FileBrowser Quantum |
| `nextcloud`    | `exists` | `>=33.0.6:1`                | Any site is sourced from Nextcloud           |
| `nextexplorer` | `exists` | `>=2.2.7:0`                 | Any site is sourced from NextExplorer        |

Every source volume is mounted **read-only**: this package can serve those files but never modify them.

Shared volumes are not dependencies: StartOS grants them to Start9 Pages under its Shared Volumes, and nothing here is enabled or disabled by using one.

A site's path is resolved from the root of the source's own volume. For FileBrowser Quantum that root is what its UI shows; for Nextcloud the package prefixes `data/<user>/files/`; for NextExplorer the root is the directory whose subdirectories the UI lists under Locations, so the path starts with the location name — `Files/...` for the default location.

## Network Access and Interfaces

**There is no fixed interface list — one is published per site.** Each entry in the site list becomes its own interface on its own port and its own MultiHost, named as you named the site.

| Interface       | Id            | Type | Port          |
| --------------- | ------------- | ---- | ------------- |
| One per website | the site port | ui   | the site port |

None are masked. A fresh install with no sites publishes nothing at all.

**Each site gets its own address**, which is what makes it possible to give one site a domain and keep another on the LAN.

## Installation and First-Run Flow

Install starts nginx with no sites and raises a `critical` task: add your first website, with its files already in NextExplorer, FileBrowser Quantum, Nextcloud or a shared volume.

Before that is useful, the content has to exist somewhere this package can read — a folder in FileBrowser Quantum, Nextcloud, or NextExplorer, or on a shared volume granted to Start9 Pages, with an `index.html` in it. Those are separate services the user installs themselves, or storage the user creates and grants in StartOS. Then Manage Websites points a port at that folder.

The task is checked on every start, so removing every site brings it back.

## Actions

One action.

### Manage Websites

Add, edit, and remove the sites this package serves.

- **What it changes:** the `pages` list in `store.json`, and through it the published interfaces, the enabled dependencies, the container's mounts, and the generated nginx config.
- **Cost:** seconds. **No restart of the service** — the daemon reconciles in place, and nginx restarts only if the config content actually changed.
- **Repeat safety:** idempotent; the form is pre-filled with the current list.
- **Removing a site removes its interface and its address.** The files themselves are untouched, since they live on the source service.
- **CORS is per site**, off unless you turn it on. Turn it on only for a site whose assets are meant to be fetched from another origin.
- **Each site needs its own port**, and that port is what its address is built from.
- **The Source field marks each source service that isn't installed** with "(not installed)" and preselects the first installed one in the order NextExplorer, FileBrowser Quantum, Nextcloud. Saving a site whose source isn't installed is allowed: its health check says so until the service is installed.
- **Shared volume lists the volumes granted to Start9 Pages** by name and stores the chosen volume's id. Only a site already configured with a revoked volume can keep that selection. Its option shows the id and "A volume no longer shared". With no volumes granted or retained, Shared volume is disabled. When no source service is installed and a volume is granted, Shared volume is preselected.
- **Folder paths, Nextcloud account names and redirect targets are checked on save**, from `start-cli` as well as the form. A path may use letters, digits, spaces, `_`, `.`, `-` and `/`, and an account name the characters Nextcloud allows in one; a target must start with `http://` or `https://` and may not contain whitespace, `"`, `$`, `\`, braces or `;`. Anything else is refused.

## Tasks

One task, and it can come back.

| Task            | Severity   | Raised when             | Cleared when    |
| --------------- | ---------- | ----------------------- | --------------- |
| Manage Websites | `critical` | No sites are configured | The action runs |

Checked on every init rather than only at install. `critical` because with no sites the service publishes nothing and does nothing — it is running, but there is no address to visit.

## Health Checks

"Hosting", plus one check per folder site.

| Check            | Displayed         | Method                                         |
| ---------------- | ----------------- | ---------------------------------------------- |
| `primary`        | "Hosting"         | Port 80 is listening                           |
| `site-<port>`    | "Website: <name>" | Walks the site's source and folder, every 30 s |
| `shared-volumes` | "Shared Volumes"  | Reports the mount results once per nginx start |

**"Shared Volumes" names which volumes mounted and which did not.** An unavailable volume does not stop nginx: its sites answer 404 until it is back. Revoking the final grant marks the check disabled until the next grant or a full service restart.

The port checked is the catch-all block's, not any site's, so "Hosting" reports that nginx came up rather than that a given site works. A failure means nginx rejected the generated config, and the service logs name the directive.

**A source service that isn't installed is not mounted**, so nginx still starts and serves every other site; that site answers 404 until the service is installed, which re-mounts it without a restart.

**Each site's check probes as the nginx worker user** and reports the first problem, with the path as entered in Manage Websites:

1. The source service isn't installed, Start9 Pages no longer has access to the site's shared volume, or that volume could not be mounted.
2. Nextcloud has no account by that name. It lists the accounts that have files.
3. A folder on the path is missing. It names the missing folder, lists the folders beside it (NextExplorer's first segment is its location, so there it lists the locations), and suggests a name that differs only in case.
4. The path is a file, not a folder.
5. The folder is empty.
6. The folder holds `index.html` in other letter case. nginx serves only the lowercase name.
7. The folder has no `index.html`, but a subfolder up to three levels down does. It names the Folder Location that would serve it.

**A folder with no `index.html` or `index.htm` anywhere passes**, saying visitors get a file listing, since that is a supported way to share a folder. Redirect sites have no check.

**All checks green with a page returning 404** means the file is not in that folder: nothing at that path, as `<path>.html`, or as a folder.

## Backups and Restore

The `main` volume is copied wholesale — `sdk.Backups.ofVolumes('main')`. No dump step and nothing excluded.

- **Included:** `store.json` with the site list, and the generated nginx config.
- **Not included: none of the website content.** Those files belong to FileBrowser Quantum, Nextcloud, or NextExplorer, and are in _their_ backups. A shared volume is never in a service's backup; StartOS backs it up as an item of its own. A restored volume is a new copy with a new id and no grants, so a site on it needs the volume granted and chosen again in Manage Websites. A restore of this package alone gives you the site definitions pointing at folders that may not exist.
- **Restore:** the sites and their ports come back, and the config is regenerated on the first start. Restore the source services alongside it, or the sites will serve nothing.

## Limitations and Differences

1. **Static files only.** There is no scripting, no database, and no server-side anything — nginx serves what is in the folder.
2. **Content is never copied.** A site is a read-only view of another service's folder, and disappears if that folder does.
3. **The website content is not in this package's backup.**
4. **Sources are limited to FileBrowser Quantum, Nextcloud, NextExplorer and shared volumes**, besides redirects.
5. **Shared volumes need StartOS 0.4.3**, which this package requires.
6. **The generated nginx config is not editable** — it is rewritten on every reconcile.
7. **Each site needs a distinct port**, chosen when you add it.
8. **No riscv64 build.** x86_64 and aarch64 only.

---

## Quick Reference for AI Consumers

```yaml
package_id: start9-pages
image: ./Dockerfile # nginx with brotli
architectures:
  - x86_64
  - aarch64
subcontainers:
  - primary # the nginx daemon; reconciled in place, not restarted per change
volumes:
  main: /data # store.json and the generated nginx config; no site content
file_models:
  - store.json
startos_managed_env_vars:
  - CONF_HASH # sha256 of the effective nginx config; drives the reconcile
dependencies: # all optional, each enabled only while a site uses it; all mounted read-only
  - filebrowser # exists, >=#quantum:2.0.2-stable:3
  - nextcloud # exists, >=33.0.6:1
  - nextexplorer # exists, >=2.2.7:0
shared_volumes: true # each grant mounted read-only at /mnt/volumes/<name>; nginx reads it via /mnt/volume-ids/<id>
interfaces: {} # one ui interface per configured site, on that site's port
actions:
  - manage
tasks:
  - { action: manage, severity: critical } # re-raises whenever no site exists
health_checks:
  - primary # displayed "Hosting"; the catch-all block's port
  - site-<port> # one per folder site, displayed "Website: <name>"; names what is missing: the source service or shared volume, the account, a folder, or the index.html
  - shared-volumes # displayed "Shared Volumes"; names mount outcomes and goes disabled after the last grant is revoked
```
