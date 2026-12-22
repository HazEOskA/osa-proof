#!/usr/bin/env bash
# Build the OSA Proof debug APK. Requires JDK 17 + Android SDK 35
# (JAVA_HOME / ANDROID_HOME), Node/Bun for the client build.
# Proxy settings are taken from the environment at build time and
# never written into the repo.
set -euo pipefail
cd "$(dirname "$0")/.."

: "${JAVA_HOME:?Set JAVA_HOME to a JDK 17}"
: "${ANDROID_HOME:?Set ANDROID_HOME to the Android SDK}"
export PATH="$JAVA_HOME/bin:$PATH"

bun run build:client
bun x cap sync android

echo "sdk.dir=$ANDROID_HOME" > android/local.properties

GRADLE_ARGS=(assembleDebug --console=plain --no-daemon -Dorg.gradle.workers.max=1)
# Launcher JVM opts must match org.gradle.jvmargs, otherwise Gradle
# forks a single-use daemon (dies in memory-constrained CI).
export GRADLE_OPTS="${GRADLE_OPTS:--Xms64m -Xmx384m -XX:MaxMetaspaceSize=256m -Dfile.encoding=UTF-8}"
export LANG="${LANG:-C.UTF-8}"
if [ -n "${OSA_MAVEN_PROXY:-}" ]; then
  rm -f "${GRADLE_USER_HOME:-$HOME/.gradle}/gradle.properties"
elif [ -n "${https_proxy:-${HTTPS_PROXY:-}}" ]; then
  PROXY_URL="${https_proxy:-$HTTPS_PROXY}"
  # Parse host/port/user/pass without echoing credentials.
  read -r P_HOST P_PORT P_USER P_PASS <<EOF
$(python3 - "$PROXY_URL" <<'PY'
import sys
from urllib.parse import urlparse, unquote
u = urlparse(sys.argv[1])
print(u.hostname or "", u.port or 3128, unquote(u.username or ""), unquote(u.password or ""))
PY
)
EOF
  GRADLE_ARGS+=(
    "-Dhttps.proxyHost=$P_HOST" "-Dhttps.proxyPort=$P_PORT"
    "-Dhttp.proxyHost=$P_HOST" "-Dhttp.proxyPort=$P_PORT"
  )
  # Gradle only honours proxy credentials from systemProp entries in
  # $GRADLE_USER_HOME/gradle.properties (outside the repo).
  GUH="${GRADLE_USER_HOME:-$HOME/.gradle}"
  mkdir -p "$GUH"
  {
    echo "systemProp.https.proxyHost=$P_HOST"
    echo "systemProp.https.proxyPort=$P_PORT"
    echo "systemProp.http.proxyHost=$P_HOST"
    echo "systemProp.http.proxyPort=$P_PORT"
    if [ -n "$P_USER" ]; then
      echo "systemProp.https.proxyUser=$P_USER"
      echo "systemProp.https.proxyPassword=$P_PASS"
      echo "systemProp.http.proxyUser=$P_USER"
      echo "systemProp.http.proxyPassword=$P_PASS"
    fi
  } > "$GUH/gradle.properties"
  chmod 600 "$GUH/gradle.properties"
fi

if [ -n "${OSA_MAVEN_PROXY:-}" ] && [ -z "${OSA_MAVEN_LOCAL:-}" ]; then
  # Sandbox mode: Java egress blocked, Gradle uses the local Maven proxy.
  if ! curl -s -o /dev/null --max-time 2 "$OSA_MAVEN_PROXY/"; then
    python3 scripts/maven-proxy.py 18080 > /tmp/osa-maven-proxy.log 2>&1 &
    sleep 1
  fi
  GRADLE_ARGS+=(-I "$PWD/scripts/maven-local.init.gradle")
fi

GRADLE_BIN="${GRADLE_BIN:-./gradlew}"
if [ -n "${OSA_MAVEN_LOCAL:-}" ]; then
  # Sandbox mode: Java egress blocked; pre-fetch deps into a local
  # file Maven repo with curl, Gradle builds offline against it.
  export OSA_MAVEN_PROXY="file://$OSA_MAVEN_LOCAL"
  GRADLE_ARGS+=(-I "$PWD/scripts/maven-local.init.gradle" --offline)
  (cd android && python3 ../scripts/fetch-maven-deps.py -- "$GRADLE_BIN" "${GRADLE_ARGS[@]}")
else
  (cd android && "$GRADLE_BIN" "${GRADLE_ARGS[@]}")
fi

APK=android/app/build/outputs/apk/debug/app-debug.apk
ls -lh "$APK"
sha256sum "$APK"
