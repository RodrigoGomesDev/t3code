#!/bin/bash
# Kov: gerar/instalar o app e cuidar do disco.
#
#   fork/kov.sh install      gera o app, instala em /Applications e apaga tudo que o build deixou
#                               (se o app estiver aberto, a troca acontece quando você fechar o app)
#   fork/kov.sh disk         mostra quanto o Kov ocupa no disco, parte por parte
#   fork/kov.sh prune        apaga o que pode ser apagado sem perder nada (pergunta antes; --yes não pergunta)
#   fork/kov.sh clean        apaga sobras de build (dist, saídas temporárias)
#   fork/kov.sh import-t3    copia projetos, conversas e configurações do T3 (~/.t3) para o Kov
#
# Os dados do Kov ficam em ~/.kov e NÃO são tocados por `install`: reinstalar nunca perde nada.
set -euo pipefail

REPO="$(cd "$(dirname "$0")/.." && pwd)"
APP_NAME="Kov"
APP_PATH="/Applications/${APP_NAME}.app"
RG_HOME="${HOME}/.kov"
SUPPORT_DIR="${HOME}/Library/Application Support/kov"
T3_HOME="${HOME}/.t3"

use_toolchain() {
  export NVM_DIR="${HOME}/.nvm"
  # shellcheck disable=SC1091
  . "${NVM_DIR}/nvm.sh" >/dev/null
  nvm use "$(node -p "require('${REPO}/package.json').engines.node" 2>/dev/null || echo 26)" >/dev/null 2>&1 || nvm use 26 >/dev/null
  # shellcheck disable=SC1091
  [ -f "${HOME}/.config/vite-plus/env" ] && . "${HOME}/.config/vite-plus/env"
}

# pgrep cannot see the app's processes from every context (e.g. a sandboxed agent); ps can.
app_running() { ps -axo command= | grep -F "${APP_PATH}/Contents/MacOS/" | grep -vq -F "grep"; }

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
    "${REPO}/release" "${TMPDIR:-/tmp}"/kov-build.*
  echo "Sobras de build apagadas."
}

# The app was called RG Code before: move its data and remove the old app, once.
migrate_from_rgcode() {
  local old_app="/Applications/RG Code.app"
  if ps -axo command= | grep -F "${old_app}/Contents/MacOS/" | grep -vq -F "grep"; then
    echo "Feche o RG Code (Cmd+Q) antes de instalar o Kov." >&2
    exit 1
  fi
  if [ -d "${HOME}/.rgcode" ] && [ ! -e "${RG_HOME}" ]; then
    mv "${HOME}/.rgcode" "${RG_HOME}"
    echo "Dados do RG Code movidos para ${RG_HOME}."
  fi
  local support="${HOME}/Library/Application Support"
  if [ -d "${support}/rgcode" ] && [ ! -e "${support}/kov" ]; then
    mv "${support}/rgcode" "${support}/kov"
  fi
  if [ -d "${old_app}" ]; then
    rm -rf "${old_app}"
    echo "App antigo RG Code removido."
  fi
}

install() {
  migrate_from_rgcode
  use_toolchain
  OUT="$(mktemp -d "${TMPDIR:-/tmp}/kov-build.XXXXXX")"
  trap 'rm -rf "${OUT}"' EXIT
  unset GITHUB_REPOSITORY T3CODE_DESKTOP_UPDATE_REPOSITORY
  echo "Gerando ${APP_NAME} (alguns minutos)..."
  (cd "${REPO}" && node scripts/build-desktop-artifact.ts --platform mac --target dir --arch arm64 \
    --output-dir "${OUT}")
  local built
  built="$(find "${OUT}" -maxdepth 3 -name "${APP_NAME}.app" -type d | head -1)"
  [ -n "${built}" ] || { echo "O build não gerou ${APP_NAME}.app" >&2; exit 1; }
  if app_running; then
    # The app may be hosting the session that runs this script: never kill it. Stage the new
    # version and swap it in as soon as the app quits.
    local pending="${RG_HOME}/pending/${APP_NAME}.app"
    rm -rf "${RG_HOME}/pending" && mkdir -p "${RG_HOME}/pending"
    ditto "${built}" "${pending}"
    clean
    nohup bash -c '
      while ps -axo command= | grep -F "$1/Contents/MacOS/" | grep -vq -F "grep"; do sleep 2; done
      # Rename the old app aside instead of deleting it in place: a delete that leaves the
      # folder behind would make mv nest the new app inside it (Kov.app/Kov.app).
      old="$1.old-$$"
      mv "$1" "$old" || exit 1
      if mv "$2" "$1" && [ -f "$1/Contents/Info.plist" ]; then
        xattr -dr com.apple.quarantine "$1" 2>/dev/null
        rm -rf "$old" "$(dirname "$2")"
        msg="Versão nova instalada. Abra o app de novo."
      else
        rm -rf "$1"; mv "$old" "$1"
        msg="A troca de versão falhou; a versão anterior foi mantida."
      fi
      osascript -e "display notification \"$msg\" with title \"Kov\"" >/dev/null 2>&1
    ' _ "${APP_PATH}" "${pending}" >/dev/null 2>&1 &
    echo "${APP_NAME} está aberto: a versão nova foi preparada e entra quando você fechar o app (Cmd+Q)."
    return 0
  fi
  if [ -e "${APP_PATH}" ]; then mv "${APP_PATH}" "${APP_PATH}.old-$$"; fi
  ditto "${built}" "${APP_PATH}"
  rm -rf "${APP_PATH}.old-$$"
  xattr -dr com.apple.quarantine "${APP_PATH}" 2>/dev/null || true
  clean
  echo "Instalado em ${APP_PATH}. Seus dados em ${RG_HOME} foram mantidos."
}

import_t3() {
  local src="${T3_HOME}/userdata" dst="${RG_HOME}/userdata"
  [ -f "${src}/statev2.sqlite" ] || { echo "Não achei dados do T3 em ${src}" >&2; exit 1; }
  quit_app
  if [ -f "${dst}/statev2.sqlite" ] && [ "${1:-}" != "--yes" ]; then
    read -r -p "O Kov já tem dados. Substituir pelo que está no T3 oficial? [s/N] " answer
    [ "${answer}" = "s" ] || { echo "Nada foi alterado."; exit 0; }
  fi
  mkdir -p "${dst}"
  if [ -f "${dst}/statev2.sqlite" ]; then
    local backup="${RG_HOME}/backup-$(date +%Y%m%d-%H%M%S)"
    mkdir -p "${backup}" && cp -p "${dst}"/statev2.sqlite* "${backup}/" 2>/dev/null || true
    echo "Backup do Kov anterior em ${backup}"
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

# Size of a path in KiB, 0 when it is missing.
size_kb() { if [ -e "$1" ]; then du -sk "$1" 2>/dev/null | awk '{print $1}'; else echo 0; fi; }

human() {
  awk -v kb="$1" 'BEGIN {
    if (kb >= 1048576) printf "%.1f GB", kb / 1048576;
    else if (kb >= 1024) printf "%.0f MB", kb / 1024;
    else printf "%d KB", kb;
  }'
}

disk_line() { printf "  %10s  %s\n" "$(human "$(size_kb "$2")")" "$1"; }

disk() {
  echo "Kov no disco"
  echo
  echo "~/.kov"
  disk_line "conversas e estado (statev2)" "${RG_HOME}/userdata/statev2.sqlite"
  disk_line "anexos" "${RG_HOME}/userdata/attachments"
  disk_line "modelo de voz (ditado)" "${RG_HOME}/userdata/speech"
  disk_line "logs" "${RG_HOME}/userdata/logs"
  disk_line "capturas do navegador" "${RG_HOME}/userdata/browser-artifacts"
  disk_line "scratch (conversas sem projeto)" "${RG_HOME}/scratch"
  disk_line "worktrees" "${RG_HOME}/worktrees"
  disk_line "caches" "${RG_HOME}/caches"
  local backups=0 dir
  for dir in "${RG_HOME}"/backup-*; do
    [ -e "${dir}" ] && backups=$((backups + $(size_kb "${dir}")))
  done
  printf "  %10s  %s\n" "$(human "${backups}")" "backups (backup-*)"
  disk_line "total" "${RG_HOME}"
  echo
  echo "~/Library/Application Support/kov (Electron)"
  disk_line "cache HTTP" "${SUPPORT_DIR}/Cache"
  disk_line "cache de código" "${SUPPORT_DIR}/Code Cache"
  disk_line "navegador do preview (Partitions)" "${SUPPORT_DIR}/Partitions"
  disk_line "total" "${SUPPORT_DIR}"
  echo
  echo "fork/kov.sh prune mostra o que dá para apagar."
}

# Everything prune may delete: one "label|path" per line. Never conversations, settings,
# attachments, secrets, sign-ins or the dictation model.
prune_candidates() {
  local path
  for path in "${RG_HOME}"/backup-*; do
    [ -e "${path}" ] && echo "backup $(basename "${path}")|${path}"
  done
  for path in "${RG_HOME}"/userdata/logs/*.ndjson.[0-9]*; do
    [ -e "${path}" ] && echo "logs antigos (já rotacionados)|${path}"
  done
  for path in "${APP_PATH}".old-*; do
    [ -e "${path}" ] && echo "versão antiga do app|${path}"
  done
  for path in "${TMPDIR:-/tmp}"/kov-build.*; do
    [ -e "${path}" ] && echo "sobra de build|${path}"
  done
  for path in "${REPO}/apps/server/dist" "${REPO}/apps/web/dist" "${REPO}/apps/desktop/dist-electron" \
    "${REPO}/release"; do
    [ -e "${path}" ] && echo "sobra de build ${path#"${REPO}"/}|${path}"
  done
  # The app holds these open while it runs; it rebuilds them on the next start.
  if ! app_running; then
    for path in "${SUPPORT_DIR}/Cache" "${SUPPORT_DIR}/Code Cache" "${SUPPORT_DIR}/GPUCache" \
      "${SUPPORT_DIR}/DawnGraphiteCache" "${SUPPORT_DIR}/DawnWebGPUCache" \
      "${SUPPORT_DIR}/GraphiteDawnCache"; do
      [ -e "${path}" ] && echo "cache do Electron $(basename "${path}")|${path}"
    done
  fi
  return 0
}

prune() {
  local list total=0 label path kb
  list="$(prune_candidates)"
  if [ -z "${list}" ]; then
    echo "Nada para apagar."
    return 0
  fi
  echo "Pode ser apagado:"
  # Items that share a label sit next to each other and print as one line.
  local run_label="" run_kb=0 run_count=0
  print_run() {
    [ "${run_count}" -gt 0 ] || return 0
    if [ "${run_count}" -gt 1 ]; then
      printf "  %10s  %s, %d arquivos\n" "$(human "${run_kb}")" "${run_label}" "${run_count}"
    else
      printf "  %10s  %s\n" "$(human "${run_kb}")" "${run_label}"
    fi
  }
  while IFS='|' read -r label path; do
    kb="$(size_kb "${path}")"
    total=$((total + kb))
    if [ "${label}" != "${run_label}" ]; then
      print_run
      run_label="${label}" run_kb=0 run_count=0
    fi
    run_kb=$((run_kb + kb)) run_count=$((run_count + 1))
  done <<< "${list}"
  print_run
  printf "  %10s  %s\n" "$(human "${total}")" "total"
  if app_running; then
    echo "(O Kov está aberto: os caches do Electron só entram com o app fechado.)"
  fi
  if [ "${1:-}" != "--yes" ]; then
    read -r -p "Apagar tudo isso? [s/N] " answer
    [ "${answer}" = "s" ] || { echo "Nada foi apagado."; return 0; }
  fi
  while IFS='|' read -r label path; do
    rm -rf "${path}"
  done <<< "${list}"
  echo "Apagado: $(human "${total}")."
}

case "${1:-}" in
  install) install ;;
  disk) disk ;;
  prune) shift; prune "${1:-}" ;;
  import-t3) shift; import_t3 "${1:-}" ;;
  clean) clean ;;
  *) sed -n '2,10p' "$0"; exit 1 ;;
esac
