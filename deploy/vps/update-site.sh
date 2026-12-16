#!/usr/bin/env bash
# Pull the Standards repo from GitHub and publish a fresh build of the site and API.
# Runs as the unprivileged "standards" user from a systemd timer. Safe to run any time:
# it exits at once when nothing changed, and it only switches the live site after the
# new build has passed its checks. The live site is never half-built.
set -euo pipefail

BASE=/opt/inquiryforge/standards-site
SRC="$BASE/src"
PUB="$BASE/public"
REL="$PUB/releases"
STATE="$BASE/state"
RECORD="$BASE/deploy/current-release.json"
REPO="https://github.com/inquiryforge/Standards.git"
KEEP=3

exec 9>"$STATE/update.lock"
flock -n 9 || { echo "another update is running"; exit 0; }

if [ ! -d "$SRC/.git" ]; then
  git clone --quiet --depth 1 "$REPO" "$SRC"
fi
cd "$SRC"
git fetch --quiet --depth 1 origin main
REMOTE=$(git rev-parse FETCH_HEAD)
DEPLOYED=$(cat "$STATE/deployed-sha" 2>/dev/null || true)
if [ "$REMOTE" = "$DEPLOYED" ] && [ -e "$PUB/current" ]; then
  echo "up to date at ${REMOTE:0:8}"
  exit 0
fi
git reset --quiet --hard FETCH_HEAD

STAMP=$(date -u +%Y%m%dT%H%M%SZ)
NAME="${STAMP}-${REMOTE:0:8}"
TMP="$REL/.build-$NAME"
mkdir -p "$REL"
rm -rf "$TMP"
trap 'rm -rf "$TMP"' ERR

python3 tools/validate.py > "$STATE/validate.log" 2>&1
python3 tools/build_site.py --out "$TMP"

# Checks before anything goes live.
python3 - "$TMP" <<'PY'
import json, os, sys
out = sys.argv[1]
for p in ("index.html", "api/index.html", "api/v1/index.json", "api/v1/openapi.json",
          "data/meta.json", "favicon.svg", "robots.txt", "404.html"):
    assert os.path.exists(os.path.join(out, p)), "missing " + p
catalog = json.load(open("catalog.json", encoding="utf-8"))["records"]
meta = json.load(open(os.path.join(out, "data", "meta.json"), encoding="utf-8"))
browsable = sum(1 for r in catalog if r["subject"])
assert meta["totals"]["records"] == browsable, (meta["totals"], browsable)
n = len(os.listdir(os.path.join(out, "api", "v1", "standards")))
assert n == len(catalog), (n, len(catalog))
print("checks passed:", browsable, "records,", n, "record files")
PY

mv "$TMP" "$REL/$NAME"
ln -sfn "releases/$NAME" "$PUB/.current.new"
mv -T "$PUB/.current.new" "$PUB/current"
echo "$REMOTE" > "$STATE/deployed-sha"

python3 - "$NAME" "$REMOTE" "$RECORD" <<'PY'
import json, sys, datetime
name, sha, path = sys.argv[1:4]
rec = {
    "app_id": "inquiry-forge.standards-site",
    "published": datetime.datetime.now(datetime.timezone.utc).isoformat(),
    "release": name,
    "source_repo": "https://github.com/inquiryforge/Standards",
    "source_commit": sha,
    "url": ["https://standards.inquiryforge.tech/"],
    "rollback": "/opt/inquiryforge/standards-site/deploy/ROLLBACK.txt",
}
open(path, "w", encoding="utf-8").write(json.dumps(rec, indent=2) + "\n")
PY

# Keep the newest releases, never the live one.
LIVE=$(readlink "$PUB/current" | sed 's#^releases/##')
ls -1dt "$REL"/[0-9]* 2>/dev/null | tail -n +$((KEEP + 1)) | while read -r old; do
  [ "$(basename "$old")" = "$LIVE" ] || rm -rf "$old"
done
echo "published $NAME"
