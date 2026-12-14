#!/usr/bin/env bash
# ==============================================================================
# VZ Convert (convert.vz.gay) — script3.sh
# Rollout otomatis 4 Pool Azure Container Apps (media, niche, office, asset):
#   1. Deteksi commit SHA terbaru dari GitHub REST API (cabang main).
#   2. Mengunci image GHCR immutable per pool:
#      - Prioritas 1: tag commit SHA (:<commit-sha>) jika tersedia di GHCR.
#      - Prioritas 2: digest immutable (@sha256:...) dari manifest :latest di GHCR
#        agar Azure (baik Workload Profiles maupun Express Environment) tidak pernah
#        terjebak cache tag mutable :latest walau commit terakhir tidak menyentuh containers/.
#   3. Otomatis menyesuaikan --revision-suffix (Workload Profiles) vs ROLLOUT_REV
#      (kompatibel penuh untuk Workload Profiles & Express), tetap minReplicas: 0.
#   4. Verifikasi revisi aktif, image digest, & endpoint /health keempat pool.
#
# Cara pakai:
#   chmod +x script3.sh
#   ./script3.sh
#
# Opsional override tag manual / digest / branch / RG:
#   ./script3.sh <commit-sha-atau-tag-atau-sha256:...>
#   GITHUB_BRANCH=main RESOURCE_GROUP=rg-vzconvert-hybrid-id ./script3.sh
# ==============================================================================
set -euo pipefail

GITHUB_OWNER="${GITHUB_OWNER:-nabhan-rp}"
GITHUB_REPO="${GITHUB_REPO:-vzconvert}"
GITHUB_BRANCH="${GITHUB_BRANCH:-main}"
RESOURCE_GROUP="${RESOURCE_GROUP:-rg-vzconvert-hybrid-id}"
IMAGE_TAG="${1:-${IMAGE_TAG:-auto}}"
REV_SUFFIX="${REV_SUFFIX:-}"

if ! command -v az >/dev/null 2>&1; then
  echo "Error: Azure CLI (az) tidak ditemukan. Jalankan di Azure Cloud Shell atau instal Azure CLI terlebih dahulu." >&2
  exit 1
fi

sanitize_revision_suffix() {
  local raw="$1"
  local clean
  clean="$(printf '%s' "${raw}" | tr '[:upper:]' '[:lower:]' | sed -E 's/[^a-z0-9-]+/-/g; s/^-+//; s/-+$//; s/-+/-/g')"
  if [[ -z "${clean}" || ! "${clean}" =~ ^[a-z] ]]; then
    clean="r-${clean}"
  fi
  printf '%s' "${clean:0:32}"
}

detect_latest_github_commit() {
  local api_url="https://api.github.com/repos/${GITHUB_OWNER}/${GITHUB_REPO}/commits/${GITHUB_BRANCH}"
  local json=""

  if command -v curl >/dev/null 2>&1; then
    if [[ -n "${GITHUB_TOKEN:-}" ]]; then
      json="$(curl -fsSL --max-time 8 \
        -H "Accept: application/vnd.github+json" \
        -H "Authorization: Bearer ${GITHUB_TOKEN}" \
        -H "User-Agent: vzconvert-script3" \
        "${api_url}" 2>/dev/null || true)"
    else
      json="$(curl -fsSL --max-time 8 \
        -H "Accept: application/vnd.github+json" \
        -H "User-Agent: vzconvert-script3" \
        "${api_url}" 2>/dev/null || true)"
    fi
  fi

  local sha=""
  local msg=""
  if [[ -n "${json}" ]]; then
    if command -v python3 >/dev/null 2>&1; then
      read -r sha msg < <(
        printf '%s' "${json}" | python3 -c '
import json, sys
try:
    d = json.load(sys.stdin)
    sha = (d.get("sha") or "")[:40]
    msg = ((d.get("commit") or {}).get("message") or "").splitlines()[0][:72]
    print(sha, msg)
except Exception:
    print("")
' 2>/dev/null || true
      )
    elif command -v node >/dev/null 2>&1; then
      read -r sha msg < <(
        printf '%s' "${json}" | node -e '
const fs = require("fs");
try {
  const d = JSON.parse(fs.readFileSync(0, "utf8"));
  const sha = String(d.sha || "").slice(0, 40);
  const msg = String(d.commit?.message || "").split(/\r?\n/)[0].slice(0, 72);
  console.log(`${sha} ${msg}`);
} catch {}
' 2>/dev/null || true
      )
    else
      sha="$(printf '%s' "${json}" | sed -n 's/.*"sha"[[:space:]]*:[[:space:]]*"\([0-9a-fA-F]\{7,40\}\)".*/\1/p' | head -n1)"
    fi
  fi

  if [[ -z "${sha}" ]] && command -v git >/dev/null 2>&1 && git rev-parse --is-inside-work-tree >/dev/null 2>&1; then
    sha="$(git rev-parse HEAD 2>/dev/null || true)"
    msg="(deteksi dari git lokal)"
  fi

  printf '%s|%s' "${sha}" "${msg}"
}

resolve_ghcr_digest() {
  local repo_path="$1"
  local tag="$2"
  if ! command -v curl >/dev/null 2>&1; then
    return 0
  fi

  local token_json="" token="" digest=""
  if [[ -n "${GHCR_TOKEN:-}" ]]; then
    token_json="$(curl -fsSL --max-time 10 \
      -u "${GITHUB_OWNER}:${GHCR_TOKEN}" \
      "https://ghcr.io/token?service=ghcr.io&scope=repository:${repo_path}:pull" 2>/dev/null || true)"
  else
    token_json="$(curl -fsSL --max-time 10 \
      "https://ghcr.io/token?service=ghcr.io&scope=repository:${repo_path}:pull" 2>/dev/null || true)"
  fi
  token="$(printf '%s' "${token_json}" | sed -n 's/.*"token"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' | head -n1)"
  if [[ -z "${token}" ]]; then
    return 0
  fi

  digest="$(curl -fsSI --max-time 10 \
    -H "Authorization: Bearer ${token}" \
    -H "Accept: application/vnd.oci.image.index.v1+json, application/vnd.docker.distribution.manifest.v2+json" \
    "https://ghcr.io/v2/${repo_path}/manifests/${tag}" 2>/dev/null \
    | tr -d '\r' | awk 'tolower($1)=="docker-content-digest:" {print $2; exit}')"
  printf '%s' "${digest}"
}

resolve_pool_image_ref() {
  local pool="$1"
  local requested_tag="$2"
  local latest_sha="$3"
  local repo_path="${GITHUB_OWNER,,}/${GITHUB_REPO,,}-${pool}"
  local image_base="ghcr.io/${repo_path}"

  if [[ "${requested_tag}" == "auto" || "${requested_tag}" == "latest" ]]; then
    if [[ -n "${latest_sha}" ]]; then
      local sha_digest
      sha_digest="$(resolve_ghcr_digest "${repo_path}" "${latest_sha}")"
      if [[ -n "${sha_digest}" ]]; then
        printf '%s' "${image_base}:${latest_sha}"
        return 0
      fi
    fi

    local latest_digest
    latest_digest="$(resolve_ghcr_digest "${repo_path}" "latest")"
    if [[ -n "${latest_digest}" ]]; then
      printf '%s' "${image_base}@${latest_digest}"
      return 0
    fi

    printf '%s' "${image_base}:latest"
    return 0
  fi

  if [[ "${requested_tag}" == sha256:* ]]; then
    printf '%s' "${image_base}@${requested_tag}"
    return 0
  fi

  printf '%s' "${image_base}:${requested_tag}"
}

echo "==> [1/3] Memverifikasi sesi Azure CLI & mendeteksi commit terbaru GitHub..."
SUB_INFO="$(az account show --query "{name:name, id:id}" -o tsv)"
GH_INFO="$(detect_latest_github_commit)"
LATEST_SHA="${GH_INFO%%|*}"
LATEST_MSG="${GH_INFO#*|}"
UTC_STAMP="$(date -u +%y%m%d%H%M%S)"

if [[ -n "${LATEST_SHA}" ]]; then
  SHA7="${LATEST_SHA:0:7}"
  echo "    GitHub (${GITHUB_OWNER}/${GITHUB_REPO}@${GITHUB_BRANCH}) : ${LATEST_SHA}"
  [[ -n "${LATEST_MSG}" ]] && echo "    Commit  : ${LATEST_MSG}"
else
  SHA7="auto"
  echo "    GitHub API tidak terjangkau / rate-limit; fallback ke suffix waktu UTC."
fi

if [[ "${IMAGE_TAG}" != "auto" && "${IMAGE_TAG}" != "latest" && "${IMAGE_TAG}" =~ ^[0-9a-fA-F]{7,40}$ ]]; then
  SHA7="${IMAGE_TAG:0:7}"
fi

if [[ -z "${REV_SUFFIX}" ]]; then
  REV_SUFFIX="$(sanitize_revision_suffix "r${UTC_STAMP}-${SHA7}")"
else
  REV_SUFFIX="$(sanitize_revision_suffix "${REV_SUFFIX}")"
fi

echo "    Langganan      : ${SUB_INFO}"
echo "    Resource Group : ${RESOURCE_GROUP}"
echo "    Mode Tag       : ${IMAGE_TAG}"
echo "    Rollout Marker : ${REV_SUFFIX}"

echo "==> [2/3] Memperbarui 4 Azure Container Apps (media, niche, office, asset) dengan image GHCR immutable..."
for pool in media niche office asset; do
  APP_NAME="vzconvert-${pool}"
  IMAGE_REF="$(resolve_pool_image_ref "${pool}" "${IMAGE_TAG}" "${LATEST_SHA}")"
  WP_NAME="$(az containerapp show \
    --name "${APP_NAME}" \
    --resource-group "${RESOURCE_GROUP}" \
    --query "properties.workloadProfileName" \
    -o tsv 2>/dev/null || true)"

  echo "    -> Update ${APP_NAME} => ${IMAGE_REF} (marker: ${REV_SUFFIX}, env: ${WP_NAME:-Express})"

  if [[ -n "${WP_NAME}" ]]; then
    az containerapp update \
      --name "${APP_NAME}" \
      --resource-group "${RESOURCE_GROUP}" \
      --image "${IMAGE_REF}" \
      --revision-suffix "${REV_SUFFIX}" \
      --set-env-vars "ROLLOUT_REV=${REV_SUFFIX}" \
      --min-replicas 0 \
      --output table
  else
    # Azure Express Container Apps Environment tidak selalu menerima --revision-suffix;
    # kombinasikan immutable image SHA/digest + ROLLOUT_REV agar revisi baru pasti tertarik.
    az containerapp update \
      --name "${APP_NAME}" \
      --resource-group "${RESOURCE_GROUP}" \
      --image "${IMAGE_REF}" \
      --set-env-vars "ROLLOUT_REV=${REV_SUFFIX}" \
      --min-replicas 0 \
      --output table
  fi
done

echo "==> [3/3] Memverifikasi revisi aktif & endpoint /health keempat pool..."
HEALTHY_COUNT=0
for pool in media niche office asset; do
  APP_NAME="vzconvert-${pool}"
  FQDN="$(az containerapp show \
    --name "${APP_NAME}" \
    --resource-group "${RESOURCE_GROUP}" \
    --query "properties.configuration.ingress.fqdn" \
    -o tsv)"
  LATEST_REV="$(az containerapp show \
    --name "${APP_NAME}" \
    --resource-group "${RESOURCE_GROUP}" \
    --query "properties.latestRevisionName" \
    -o tsv)"
  RUNNING_IMAGE="$(az containerapp show \
    --name "${APP_NAME}" \
    --resource-group "${RESOURCE_GROUP}" \
    --query "properties.template.containers[0].image" \
    -o tsv)"

  echo ""
  echo "=== ${APP_NAME} (rev: ${LATEST_REV}) ==="
  echo "    Image : ${RUNNING_IMAGE}"
  echo "    URL   : https://${FQDN}/health"
  if command -v curl >/dev/null 2>&1; then
    sleep 2
    if curl -fsS --max-time 60 "https://${FQDN}/health"; then
      echo ""
      HEALTHY_COUNT=$((HEALTHY_COUNT + 1))
    else
      echo "    Peringatan: cold-start /health timeout, coba curl ulang beberapa detik lagi."
    fi
  fi
done

echo ""
echo "Selesai! Keempat pool Azure Container Apps diperbarui dengan image immutable (marker: ${REV_SUFFIX}, sehat: ${HEALTHY_COUNT}/4)."
