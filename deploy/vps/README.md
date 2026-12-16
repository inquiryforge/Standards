# Serving the Site From a Server

`standards.inquiryforge.tech` is served from the InquiryForge VPS. The server does not need a copy of the data pushed to it: a timer pulls this repository from GitHub, rebuilds the site and API, and switches to the new version only after the build passes its checks.

## How It Works

```text
GitHub (inquiryforge/Standards, public)
   |  git fetch, every 15 minutes
   v
/opt/inquiryforge/standards-site/src         the repository (read only for everyone but the updater)
   |  tools/validate.py, then tools/build_site.py
   v
/opt/inquiryforge/standards-site/public/releases/<time>-<commit>/
   |  symlink switch, atomic
   v
/opt/inquiryforge/standards-site/public/current  ->  served by the standards-site container (nginx)
```

- The updater (`update-site.sh`) runs as the unprivileged `standards` user from a systemd timer, with a read-only view of the rest of the server.
- If a build fails a check, the live site keeps serving the previous release.
- The newest three releases are kept, so the previous version can be restored instantly.
- The container, its route and its certificate come from `compose.yml`. The updater script, `nginx.conf` and the systemd units are copied to the server by an administrator; they are not changed by what is pushed to this repository.

## Files

| File | Purpose |
| --- | --- |
| `compose.yml` | The nginx container and its Traefik route for `standards.inquiryforge.tech` |
| `nginx.conf` | Static file serving, open CORS on `/api/`, and cache rules |
| `update-site.sh` | Fetch, check, build and switch |
| `standards-site-update.service` | Runs the updater with a locked-down profile |
| `standards-site-update.timer` | Runs it every 15 minutes |

## Common Tasks

Update now: `sudo systemctl start standards-site-update.service`

See the live release: `cat /opt/inquiryforge/standards-site/deploy/current-release.json`

Go back one release (the newest first, so the second line is the previous one):

```bash
ls -1dt /opt/inquiryforge/standards-site/public/releases/[0-9]*
ln -sfn releases/<previous> /opt/inquiryforge/standards-site/public/.current.new
mv -T /opt/inquiryforge/standards-site/public/.current.new /opt/inquiryforge/standards-site/public/current
```

Stop updating (keeps serving the current release): `sudo systemctl disable --now standards-site-update.timer`

Status: live since 16/12/2026 at https://standards.inquiryforge.tech, registered on the server as inquiry-forge.standards-site.
