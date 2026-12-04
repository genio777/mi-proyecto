#!/usr/bin/env bash
set -euo pipefail

capture_diagnostics() {
  mkdir -p android-test-results
  adb logcat -d > android-test-results/logcat.txt 2>&1 || true
  adb exec-out screencap -p > android-test-results/screenshot.png 2>/dev/null || true
}
trap capture_diagnostics EXIT

adb logcat -c
adb shell input keyevent 82

if [[ -n "${CARGAGRATIS_ANDROID_PREVIOUS_APK:-}" ]]; then
  # This fixture is exclusive to an emulator; never install or write it on a phone.
  if [[ "$(adb shell getprop ro.kernel.qemu | tr -d '\r')" != 1 ]]; then
    echo 'La comprobación de coexistencia exige un emulador Android; no se instalará el APK anterior.' >&2
    exit 1
  fi
  test -f "$CARGAGRATIS_ANDROID_PREVIOUS_APK"
  CARGAGRATIS_TEST_APP_ID=$(python3 - <<'PY'
import json
import re
from pathlib import Path
app_id = json.loads(Path('android/app/src/main/assets/capacitor.config.json').read_text())['appId']
if not re.fullmatch(r'es\.cargagratis\.app\.pruebas\.v[0-9]+', app_id):
    raise SystemExit('La coexistencia exige un APK de pruebas con identidad independiente')
print(app_id)
PY
  )
  mkdir -p android-test-results
  printf 'Coexistencia pendiente: anterior es.cargagratis.app; nueva %s.\n' "$CARGAGRATIS_TEST_APP_ID" > android-test-results/coexistencia-resultado.txt
  # No replacement, uninstall or preference writes: only a private test sentinel.
  adb install "$CARGAGRATIS_ANDROID_PREVIOUS_APK"
  adb shell pm path es.cargagratis.app | tr -d '\r' | grep -q '^package:'
  CARGAGRATIS_PRIVATE_SENTINEL="cargagratis-coexistencia-$$-$RANDOM"
  adb shell run-as es.cargagratis.app mkdir -p files
  printf '%s\n' "$CARGAGRATIS_PRIVATE_SENTINEL" | adb shell run-as es.cargagratis.app tee files/cargagratis-coexistencia.txt > /dev/null
  [[ "$(adb shell run-as es.cargagratis.app cat files/cargagratis-coexistencia.txt | tr -d '\r')" == "$CARGAGRATIS_PRIVATE_SENTINEL" ]]
  printf 'APK anterior instalado; fichero privado de prueba creado antes de instalar y ejecutar la nueva aplicación.\n' >> android-test-results/coexistencia-resultado.txt
fi

./android/gradlew -p android :app:connectedDebugAndroidTest -Pandroid.testInstrumentationRunnerArguments.class=es.cargagratis.app.NativeSmokeTest --stacktrace
python3 android-tests/assert-results.py

if [[ -n "${CARGAGRATIS_ANDROID_PREVIOUS_APK:-}" ]]; then
  adb shell pm path es.cargagratis.app | tr -d '\r' | grep -q '^package:'
  [[ "$(adb shell run-as es.cargagratis.app cat files/cargagratis-coexistencia.txt | tr -d '\r')" == "$CARGAGRATIS_PRIVATE_SENTINEL" ]]
  printf 'CORRECTO: seis pruebas nativas aprobadas con el APK anterior instalado; su instalación y fichero privado permanecen intactos.\n' >> android-test-results/coexistencia-resultado.txt
fi
