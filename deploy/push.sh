#!/usr/bin/env bash
# Build dist/, bake it into the nginx image and push it; Flux's war.pick.haus
# deployment pulls :latest (imagePullPolicy Always), so restart it after a push:
#   kubectl -n websites rollout restart deploy/war-pick-haus
set -euo pipefail
cd "$(dirname "$0")/.."
IMAGE=code.pick.haus/pickadmin/warlords2-web
SHA=$(git rev-parse --short HEAD)
git fetch --quiet --tags || true
VERSION=$(deploy/version.sh)
APP_VERSION="$VERSION" npm run build
docker build --platform linux/amd64 -t "$IMAGE:$SHA" -t "$IMAGE:latest" .
docker push "$IMAGE:$SHA"
docker push "$IMAGE:latest"
# the release is recorded once its image is up
git tag -f "v$VERSION" HEAD >/dev/null
git push --quiet origin "v$VERSION"
echo "released $VERSION"
