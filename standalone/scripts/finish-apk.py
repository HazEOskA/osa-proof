#!/usr/bin/env python3
"""Finish the debug APK without Gradle's worker daemon.

Sandbox fallback: Sentinel corrupts Java loopback TCP, so Gradle's
compile worker daemon never connects. Gradle still does resource
processing/manifest merging/R.jar; this script does the rest with
javac + d8 + zipalign + apksigner from the Android SDK:
  compile Capacitor+app Java, dex runtime deps, package the linked
  resources .ap_ with dex+assets, align and debug-sign.

Prereq: a Gradle assembleDebug run that reached processDebugResources
(produces linked-resources .ap_ and R.jar), deps in OSA_MAVEN_LOCAL.
In a normal environment plain `./gradlew assembleDebug` is enough.
"""
import os
import re
import shutil
import subprocess
import sys
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ANDROID_HOME = Path(os.environ["ANDROID_HOME"])
JAVA_HOME = Path(os.environ["JAVA_HOME"])
MAVEN_LOCAL = Path(os.environ.get("OSA_MAVEN_LOCAL", Path.home() / "workspace/tools/maven-local"))
BUILD_TOOLS = sorted((ANDROID_HOME / "build-tools").iterdir())[-1]
ANDROID_JAR = sorted((ANDROID_HOME / "platforms").glob("android-*/android.jar"))[-1]
WORK = ROOT / "android/app/build/manual-apk"
OUT_APK = ROOT / "android/app/build/outputs/apk/debug/app-debug.apk"

RUNTIME_GROUPS = ("androidx.", "org.jetbrains.kotlin", "org.jetbrains", "com.google.guava", "org.apache.cordova")
EXCLUDE_ARTIFACTS = {
    "kotlin-stdlib-jdk7", "kotlin-stdlib-jdk8", "kotlin-stdlib-common",
    "kotlin-gradle-plugin", "guava", "trove4j", "kotlin-reflect",
    "databinding-common", "databinding-compiler-common",
}


def run(cmd, **kw):
    print("+", " ".join(str(c) for c in cmd[:6]), "...", flush=True)
    env = dict(os.environ)
    env["PATH"] = str(JAVA_HOME / "bin") + os.pathsep + env.get("PATH", "")
    subprocess.run([str(c) for c in cmd], check=True, env=env, **kw)


def version_key(v: str):
    return tuple(int(x) if x.isdigit() else x for x in re.split(r"[.-]", v))


def runtime_jars() -> list[Path]:
    """Highest version per group:artifact from the local Maven repo,
    AARs unpacked to classes.jar (+ jni libs collected separately)."""
    best: dict[tuple[str, str], tuple[tuple, Path]] = {}
    for path in MAVEN_LOCAL.rglob("*"):
        if path.suffix not in (".jar", ".aar"):
            continue
        rel = path.relative_to(MAVEN_LOCAL)
        parts = rel.parts
        if len(parts) < 4:
            continue
        artifact, version = parts[-3], parts[-2]
        group = ".".join(parts[:-3])
        if not group.startswith(RUNTIME_GROUPS):
            continue
        if artifact in EXCLUDE_ARTIFACTS:
            continue
        # NB: "-sources."/"-javadoc.", not bare "sources" — the latter
        # also matches appcompat-resources and silently drops its
        # classes (TintContextWrapper etc.) from the dex, crashing
        # AppCompatActivity/BridgeActivity on launch.
        if "-sources." in path.name or "-javadoc." in path.name:
            continue
        # listenablefuture 9999.0-empty-to-avoid-conflict-with-guava is
        # an empty jar; picking it as "highest version" drops the
        # ListenableFuture interface from the dex.
        if version.startswith("9999.0-empty"):
            continue
        key = (group, artifact)
        vk = version_key(version)
        if key not in best or vk > best[key][0]:
            best[key] = (vk, path)
    jars: list[Path] = []
    extract_dir = WORK / "aar"
    for (group, artifact), (_vk, path) in sorted(best.items()):
        if path.suffix == ".jar":
            jars.append(path)
        else:
            dest = extract_dir / f"{group}-{artifact}"
            dest.mkdir(parents=True, exist_ok=True)
            with zipfile.ZipFile(path) as zf:
                for name in zf.namelist():
                    if name == "classes.jar" or name.startswith("libs/") and name.endswith(".jar"):
                        target = dest / Path(name).name
                        target.write_bytes(zf.read(name))
                        jars.append(target)
                    elif name.startswith("jni/") and name.endswith(".so"):
                        target = WORK / "lib" / name[4:]
                        target.parent.mkdir(parents=True, exist_ok=True)
                        target.write_bytes(zf.read(name))
    return jars


def main() -> int:
    ap_ = ROOT / "android/app/build/intermediates/linked_resources_binary_format/debug/processDebugResources/linked-resources-binary-format-debug.ap_"
    r_jar = ROOT / "android/app/build/intermediates/compile_and_runtime_not_namespaced_r_class_jar/debug/processDebugResources/R.jar"
    for required in (ap_, r_jar):
        if not required.exists():
            print(f"Missing {required}; run Gradle assembleDebug first (resources stage).")
            return 1
    if WORK.exists():
        shutil.rmtree(WORK)
    (WORK / "classes").mkdir(parents=True)

    jars = runtime_jars()
    print(f"runtime jars: {len(jars)}")
    classpath = ":".join(str(p) for p in [ANDROID_JAR, r_jar, *jars])

    sources = sorted(
        list((ROOT / "node_modules/@capacitor/android/capacitor/src/main/java").rglob("*.java"))
        # Pluginy Capacitor z node_modules (np. @capacitor/app: deep link
        # osaproof://pair z kodu QR) — bez nich APK pada przy starcie.
        + list((ROOT / "node_modules/@capacitor/app/android/src/main/java").rglob("*.java"))
        + list((ROOT / "node_modules/@capacitor/preferences/android/src/main/java").rglob("*.java"))
        + list((ROOT / "android/app/src/main/java").rglob("*.java"))
    )
    print(f"java sources: {len(sources)}")
    run([
        JAVA_HOME / "bin/javac", "-encoding", "UTF-8",
        "-source", "17", "-target", "17",
        "-cp", classpath, "-d", WORK / "classes", *sources,
    ])

    dex_dir = WORK / "dex"
    dex_dir.mkdir()
    class_files = list((WORK / "classes").rglob("*.class"))
    run([
        BUILD_TOOLS / "d8", "--lib", ANDROID_JAR, "--min-api", "23",
        "--output", dex_dir, *class_files, r_jar, *jars,
    ])

    unsigned = WORK / "unsigned.apk"
    shutil.copy(ap_, unsigned)
    assets_dir = ROOT / "android/app/src/main/assets"
    # v48 FIX (anchor nativePromise): Gradle merges library assets
    # into the APK, this manual packager did not. Without
    # assets/native-bridge.js (from @capacitor/android) the bridge
    # never defines Capacitor.nativePromise/toNative, so EVERY
    # plugin call died with "o.nativePromise is not a function":
    # CapacitorHttp (Solana anchor/wallet), Preferences, App,
    # widget plugin. Package library assets exactly like Gradle.
    library_assets = [
        ROOT / "node_modules/@capacitor/android/capacitor/src/main/assets",
        ROOT / "node_modules/@capacitor/app/android/src/main/assets",
        ROOT / "node_modules/@capacitor/preferences/android/src/main/assets",
    ]
    bridge_js = library_assets[0] / "native-bridge.js"
    if not bridge_js.exists():
        print(f"Missing {bridge_js}; bridge would be dead in APK. Aborting.")
        return 1
    with zipfile.ZipFile(unsigned, "a", zipfile.ZIP_DEFLATED) as apk:
        for dex in sorted(dex_dir.glob("*.dex")):
            apk.write(dex, dex.name)
        for asset in sorted(assets_dir.rglob("*")):
            if asset.is_file():
                apk.write(asset, "assets/" + str(asset.relative_to(assets_dir)))
        for lib_assets in library_assets:
            if not lib_assets.exists():
                continue
            for asset in sorted(lib_assets.rglob("*")):
                if asset.is_file():
                    apk.write(asset, "assets/" + str(asset.relative_to(lib_assets)))
        # Fail-closed: an APK without the bridge is a broken APK.
        if "assets/native-bridge.js" not in apk.namelist():
            print("assets/native-bridge.js missing in APK. Aborting.")
            return 1
        lib_dir = WORK / "lib"
        if lib_dir.exists():
            for so in sorted(lib_dir.rglob("*.so")):
                apk.write(so, "lib/" + str(so.relative_to(lib_dir)))
        # META-INF/services from runtime jars (androidx startup etc.)
        seen = set()
        for jar in jars:
            with zipfile.ZipFile(jar) as zf:
                for name in zf.namelist():
                    if name.startswith("META-INF/services/") and name not in seen:
                        seen.add(name)
                        apk.writestr(name, zf.read(name))

    aligned = WORK / "aligned.apk"
    run([BUILD_TOOLS / "zipalign", "-f", "-p", "4", unsigned, aligned])

    keystore = Path.home() / ".android/debug.keystore"
    if not keystore.exists():
        keystore.parent.mkdir(parents=True, exist_ok=True)
        run([
            JAVA_HOME / "bin/keytool", "-genkeypair", "-v",
            "-keystore", keystore, "-storepass", "android", "-keypass", "android",
            "-alias", "androiddebugkey", "-keyalg", "RSA", "-keysize", "2048",
            "-validity", "10000", "-dname", "CN=Android Debug,O=Android,C=US",
        ])
    OUT_APK.parent.mkdir(parents=True, exist_ok=True)
    run([
        BUILD_TOOLS / "apksigner", "sign", "--ks", keystore,
        "--ks-pass", "pass:android", "--key-pass", "pass:android",
        "--out", OUT_APK, aligned,
    ])
    run([BUILD_TOOLS / "apksigner", "verify", "--verbose", OUT_APK])
    print(f"APK: {OUT_APK} ({OUT_APK.stat().st_size} bytes)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
