#!/bin/bash
# RG Code: gerar/instalar o app e trazer dados do T3 Code oficial.
#
#   fork/rgcode.sh install      gera o app, instala em /Applications e apaga tudo que o build deixou
#   fork/rgcode.sh import-t3    copia projetos, conversas e configurações do T3 oficial (~/.t3) para o RG Code
#   fork/rgcode.sh clean        apaga sobras de build (dist, saídas temporárias)
#
# Os dados do RG Code ficam em ~/.rgcode e NÃO são tocados por `install`: reinstalar nunca perde nada.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
APP_NAME="RG Code"
APP_PATH="/Applications/${APP_NAME}.app"
RG_HOME="${HOME}/.rgcode"
T3_HOME="${HOME}/.t3"

use_toolchain() {
  export NVM_DIR="${HOME}/.nvm"
  # shellcheck disable=SC1091
  . "${NVM_DIR}/nvm.sh" >/dev/null
  nvm use "$(node -p "require('${REPO}/package.json').engines.node" 2>/dev/null || echo 26)" >/dev/null 2>&1 || nvm use 26 >/dev/null
  # shellcheck disable=SC1091
  [ -f "${HOME}/.config/vite-plus/env" ] && . "${HOME}/.config/vite-plus/env"
}

app_running() { pgrep -f "${APP_PATH}/Contents/MacOS/" >/dev/null 2>&1; }

quit_app() {
  if app_running; then
    echo "Fechando ${APP_NAME}..."
    osascript -e "quit app \"${APP_NAME}\"" >/dev/null 2>&1 || true
    for _ in $(seq 1 30); do app_running || return 0; sleep 1; done
    echo "Não consegui fechar ${APP_NAME}. Feche manualmente e rode de novo." >&2
    exit 1
  fi
}

clean() {
  rm -rf "${REPO}/apps/server/dist" "${REPO}/apps/web/dist" "${REPO}/apps/desktop/dist-electron" \
    "${REPO}/release" "${TMPDIR:-/tmp}"/rgcode-build.*
  echo "Sobras de build apagadas."
}

install() {
  use_toolchain
  OUT="$(mktemp -d "${TMPDIR:-/tmp}/rgcode-build.XXXXXX")"
  trap 'rm -rf "${OUT}"' EXIT
  unset GITHUB_REPOSITORY T3CODE_DESKTOP_UPDATE_REPOSITORY
  echo "Gerando ${APP_NAME} (alguns minutos)..."
  (cd "${REPO}" && node scripts/build-desktop-artifact.ts --platform mac --target dir --arch arm64 \
    --output-dir "${OUT}")
  local built
  built="$(find "${OUT}" -maxdepth 3 -name "${APP_NAME}.app" -type d | head -1)"
  [ -n "${built}" ] || { echo "O build não gerou ${APP_NAME}.app" >&2; exit 1; }
  quit_app
  rm -rf "${APP_PATH}"
  ditto "${built}" "${APP_PATH}"
  xattr -dr com.apple.quarantine "${APP_PATH}" 2>/dev/null || true
  clean
  echo "Instalado em ${APP_PATH}. Seus dados em ${RG_HOME} foram mantidos."
}

import_t3() {
  local src="${T3_HOME}/userdata" dst="${RG_HOME}/userdata"
  [ -f "${src}/statev2.sqlite" ] || { echo "Não achei dados do T3 em ${src}" >&2; exit 1; }
  quit_app
  if [ -f "${dst}/statev2.sqlite" ] && [ "${1:-}" != "--yes" ]; then
    read -r -p "O RG Code já tem dados. Substituir pelo que está no T3 oficial? [s/N] " answer
    [ "${answer}" = "s" ] || { echo "Nada foi alterado."; exit 0; }
  fi
  mkdir -p "${dst}"
  if [ -f "${dst}/statev2.sqlite" ]; then
    local backup="${RG_HOME}/backup-$(date +%Y%m%d-%H%M%S)"
    mkdir -p "${backup}" && cp -p "${dst}"/statev2.sqlite* "${backup}/" 2>/dev/null || true
    echo "Backup do RG Code anterior em ${backup}"
  fi
  rm -f "${dst}"/statev2.sqlite "${dst}"/statev2.sqlite-wal "${dst}"/statev2.sqlite-shm
  # .backup gives a consistent copy even while the official app is writing to it.
  sqlite3 "${src}/statev2.sqlite" ".backup '${dst}/statev2.sqlite'"
  for f in settings.json keybindings.json; do
    [ -f "${src}/${f}" ] && cp -p "${src}/${f}" "${dst}/${f}"
  done
  [ -d "${src}/attachments" ] && rsync -a "${src}/attachments/" "${dst}/attachments/"
  echo "Projetos, conversas e configurações copiados do T3 oficial."
  echo "Logins de provedores (Claude, Codex) vêm das próprias ferramentas; senhas salvas no T3 não são copiadas."
}

case "${1:-}" in
  install) install ;;
  import-t3) shift; import_t3 "${1:-}" ;;
  clean) clean ;;
  *) sed -n '2,8p' "$0"; exit 1 ;;
esac
