#!/usr/bin/env bash
# Deploy sakshamio/hpc-sim to Railway without modifying that repository.
#
# Clones it fresh into a temporary directory, copies this directory's overlay
# on top, and runs `railway up` from there. Nothing is ever committed or pushed
# to hpc-sim; the overlay lives here, in personal-site, where it is versioned.
#
#   ./deploy.sh api          # build and deploy the API service
#   ./deploy.sh ui <api_url> # build and deploy the UI, baking in the API URL
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
RAILWAY="${RAILWAY:-$HOME/.railway/bin/railway}"
PROJECT="${HPC_PROJECT:-hpc-sim}"
WHAT="${1:?usage: deploy.sh api|ui [api_url]}"

WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

echo "==> cloning hpc-sim into $WORK"
git clone -q --depth 1 https://github.com/sakshamio/hpc-sim.git "$WORK/repo"
mkdir -p "$WORK/repo/deploy/hpc-sim"
cp "$HERE"/*.Dockerfile "$HERE"/nginx-spa.conf "$WORK/repo/deploy/hpc-sim/"

cd "$WORK/repo"
case "$WHAT" in
  api)
    cat > railway.json <<'JSON'
{
  "$schema": "https://railway.com/railway.schema.json",
  "build": { "builder": "DOCKERFILE", "dockerfilePath": "deploy/hpc-sim/api.Dockerfile" },
  "deploy": { "restartPolicyType": "ON_FAILURE", "numReplicas": 1 }
}
JSON
    SERVICE=api
    ;;
  ui)
    API_URL="${2:?usage: deploy.sh ui <api_url>}"
    # Vite inlines this at build time, so it must be a build arg, not a
    # runtime variable.
    cat > railway.json <<JSON
{
  "\$schema": "https://railway.com/railway.schema.json",
  "build": {
    "builder": "DOCKERFILE",
    "dockerfilePath": "deploy/hpc-sim/ui.Dockerfile",
    "buildCommand": null
  },
  "deploy": { "restartPolicyType": "ON_FAILURE", "numReplicas": 1 }
}
JSON
    echo "VITE_API_URL=$API_URL" > .env.build
    SERVICE=ui
    ;;
  *) echo "unknown target: $WHAT" >&2; exit 2 ;;
esac

echo "==> deploying $SERVICE to project $PROJECT"
"$RAILWAY" link --project "$PROJECT" --environment production --service "$SERVICE" >/dev/null
"$RAILWAY" up --service "$SERVICE" --ci
