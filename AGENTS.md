# AGENTS.md

This is a StartOS service-package repository — it builds a `.s9pk` for StartOS.

Develop it inside a StartOS packaging workspace created by `start-cli s9pk init-workspace`,
which provides the packaging guide and agent context one level up. If you're reading this in a
bare clone with no workspace, the full guide is at <https://docs.start9.com/packaging>.

**Start every task at the recipe index** — `../start-technologies/projects/start-sdk/docs/src/recipes.md`
(or <https://docs.start9.com/packaging/recipes.html>). It maps an intent ("prompt the user to create
admin credentials", "expose a web UI") to the constructs, the reference pages, and a named production
package to copy. Find the recipe before you read this package's neighbours: a package you reach by
grepping may be non-conformant, and the recipe outranks it.

Freshly scaffolded? Work the
[New Package Checklist](../start-technologies/projects/start-sdk/docs/src/new-package-checklist.md)
(or <https://docs.start9.com/packaging/new-package-checklist.html>) from top to bottom. It is a
guide page, not a file in this repo — read it, don't copy it in.

Keep `README.md` (technical reference for an AI support or administering agent) and
`instructions.md` (end-user docs) in sync with your changes. This file restates neither:
whoever changes the package has both, so it carries only what they don't — repo mechanics,
a change that looks right and is not, where the next thing gets added, a naming trap, a
build or test invocation particular to this repo.

**Fix a defect you spot rather than reporting it** — you have the package open and the
context to be sure. File **a GitHub issue on this repo** only when the call isn't yours to
make: you can't pin the cause down, two defensible fixes exist, or it's too large to ride on
the work in hand. An open issue is a report, not a queue — implement one when you're asked
to or when it's labelled `Approved`, then close it with `Closes #<n>`.

Don't record work in the repo instead: no `TODO.md`, no `NOTES.md`, no `PLAN.md`. What you
verified, tried, and decided belongs in the commit message and the PR body.

## This repo

- **Put anything the reconciler must react to in a hashed field** — mounts in the subcontainer descriptor, the nginx config in `exec.env.CONF_HASH`, the shared-volume grants in the `volumes` oneshot's `uses`. nginx never picks up a change the reconciler cannot see; without `uses`, a first grant never mounts, since the SDK refreshes on a catalog change only a container that already tried a shared mount.
- **Point nginx at `volumeMount(id)`, never `volumePath(name)`, keep it a mount rather than a link, and keep `volumePath` at `/mnt/volumes/<name>`.** A volume name may hold `"`, `\` or `$`; `disable_symlinks from=` serves nothing through a link; every package mounts volumes at that path.
- **Probe the running container as the nginx worker.** A site check can restart without nginx, and a fresh handle has no shared-volume mounts.
- **Keep `disable_symlinks on from=<source base>` in every folder site's server block.** A shared volume is writable by other services and devices, so a link there could otherwise publish any file the nginx worker can read; the site checks report links for the same reason.
- **Quote every user-supplied value in the nginx config, and keep `"`, `\` and `$` out of the input patterns that feed it.** A space outside quotes, or any of those three inside them, makes nginx reject the whole config and takes every site down.
- **Keep `recursive_error_pages` off.** With it on, a site without its own `404.html` loops on `error_page 404 /404.html` and answers every missing path with a 500.
- **Keep every source mount read-only and every source dependency `kind: 'exists'`.** The files are only read off the volumes, which does not need those services running.
- **Keep `include /etc/nginx/modules/*.conf;` at the top of `nginxFile`.** Alpine ships brotli as a dynamic module; without that line nginx rejects the `brotli` directives and every site goes down.
