# AGENTS.md

This is a StartOS service-package repository — it builds a `.s9pk` for StartOS.

Develop it inside a StartOS packaging workspace created by `start-cli s9pk init-workspace`,
which provides the packaging guide and agent context one level up. If you're reading this in a
bare clone with no workspace, the full guide is at <https://docs.start9.com/packaging>.

## This repo

- **Put anything the reconciler must react to in a hashed field** — mounts in the subcontainer descriptor, the nginx config in `exec.env.CONF_HASH`, the shared-volume grants in the `volumes` oneshot's `uses`. nginx never picks up a change the reconciler cannot see; without `uses`, a first grant never mounts, since the SDK refreshes on a catalog change only a container that already tried a shared mount.
- **Point nginx at `volumeMount(id)`, never `volumePath(name)`.** A volume name may hold `"`, `\` or `$`.
- **Probe the running container as the nginx worker.** A site check can restart without nginx, and a fresh handle has no shared-volume mounts.
- **Keep `protectSiteMount` on each mount nginx serves.** `autoindex` ignores nginx's `disable_symlinks`.
- **Quote every user-supplied value in the nginx config, and keep `"`, `\` and `$` out of the input patterns that feed it.** A space outside quotes, or any of those three inside them, makes nginx reject the whole config and takes every site down.
- **Keep `recursive_error_pages` off.** With it on, a site without its own `404.html` loops on `error_page 404 /404.html` and answers every missing path with a 500.
- **Keep every source mount read-only and every source dependency `kind: 'exists'`.** The files are only read off the volumes, which does not need those services running.
- **Keep `include /etc/nginx/modules/*.conf;` at the top of `nginxFile`.** Alpine ships brotli as a dynamic module; without that line nginx rejects the `brotli` directives and every site goes down.
