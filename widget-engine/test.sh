#!/usr/bin/env bash
# Compiles the engine core and runs its tests with the Kotlin compiler and JUnit that ship inside Gradle.
# Needs: a Gradle 8.x distribution (GRADLE_LIB), and sqlite-jdbc (SQLITE_JDBC), used by the tests alone.
# With OSA_LIVE=1 also runs LiveTest against real local runtimes: see README.md.
set -euo pipefail
cd "$(dirname "$0")"
L="${GRADLE_LIB:-/opt/gradle/lib}"; S="${SQLITE_JDBC:?path to sqlite-jdbc.jar}"; O=build; rm -rf $O; mkdir -p $O/main $O/test
one() { ls "$L"/$1 | head -1; }
KC="$(one 'kotlin-compiler-embeddable-*.jar'):$(one 'kotlin-stdlib-2*.jar'):$(one 'kotlin-script-runtime-*.jar'):$(one 'kotlin-reflect-*.jar'):$(one 'kotlin-daemon-embeddable-*.jar'):$(one 'trove4j-*.jar'):$(one 'annotations-*.jar'):$(one 'kotlinx-coroutines-core-jvm-*.jar')"
LIB="$(one 'kotlin-stdlib-2*.jar'):$(one 'kotlinx-serialization-json-jvm-*.jar'):$(one 'kotlinx-serialization-core-jvm-*.jar')"
T="$LIB:$(one 'junit-4*.jar'):$(one 'hamcrest-core-*.jar'):$(one 'slf4j-api-*.jar'):$S"
kc() { java -cp "$KC" org.jetbrains.kotlin.cli.jvm.K2JVMCompiler -no-stdlib -no-reflect -jvm-target 17 "$@"; }
kc -Werror -cp "$LIB" -d $O/main core/src/main/kotlin
kc -Xfriend-paths="$O/main" -cp "$O/main:$T" -d $O/test core/src/test/kotlin
C="dev.osatechgpt.widgets.EngineTest"; [ "${OSA_LIVE:-0}" = 1 ] && C="$C dev.osatechgpt.widgets.LiveTest"
java -cp "$O/main:$O/test:core/src/test/resources:$T" org.junit.runner.JUnitCore $C
