from pathlib import Path
import hashlib
import os
import subprocess
import sys
import tempfile
import zipfile

src = Path(__file__).resolve().parent
root = src.parents[2]
os.chdir(root)
sdk = Path(os.environ.get("CXH_SDK", "build/portable-sdk")).resolve()
tools = sdk / "android-16"
jdk = sdk / "jdk-21.0.2"
llvm = Path(os.environ.get("CXH_LLVM", "build/native/llvm-mingw-20261202-ucrt-x86_64/bin")).resolve()
jar = sdk / "android-36/android.jar"
dest = root / "build/clients"
dest.mkdir(parents=True, exist_ok=True)
stage = Path(tempfile.mkdtemp(dir=dest, prefix="apk-"))
out = dest / "COXERHUB-1.2.0-android-preview.apk"
assets = stage / "assets"
assets.mkdir()


def run(*args):
    subprocess.run([str(x) for x in args], check=True)


run("node", src.parent / "bundle.cjs", stage / "web")
for name in ("index.html", "Rune-LICENSE.txt"):
    (assets / name).write_bytes((stage / "web" / name).read_bytes())
res = stage / "res/drawable-nodpi"
res.mkdir(parents=True)
(res / "brand.png").write_bytes((src.parents[1] / "ui/coxerhub.png").read_bytes())
(stage / "stdio.h").write_text("", encoding="ascii")
for arch, abi, sha in (
    ("aarch64", "arm64-v8a", "7d4ee7897a964d7045a4f0938d19491583a5e747165d69ad25dfa038189e8ab4"),
    ("x86_64", "x86_64", "01b813a6500a0408a5294883dec293ccd8aff1c8a906e4701aa097176c4b0cd0"),
):
    pkg = sdk / f"python-3.14.11-{arch}-linux-android.tar.gz"
    if hashlib.sha256(pkg.read_bytes()).hexdigest() != sha:
        raise ValueError(f"Incorrect CPython archive for {arch}")
    lib = sdk / arch / "prefix/lib"
    target = stage / "lib" / abi
    target.mkdir(parents=True)
    for name in ("libpython3.14.so", "libcrypto_python.so", "libssl_python.so", "libsqlite3_python.so"):
        (target / name).write_bytes((lib / name).read_bytes())
    with zipfile.ZipFile(assets / f"{abi}.zip", "w", zipfile.ZIP_DEFLATED) as z:
        for path in sorted((lib / "python3.14").rglob("*")):
            if not path.is_file() or {"test", "tests", "__pycache__", "ensurepip", "tkinter", "idlelib", "turtledemo"}.intersection(path.parts):
                continue
            if path.suffix in (".py", ".so", ".txt", ".pem", ".dat"):
                z.write(path, "lib/" + path.relative_to(lib).as_posix())
        for name in ("device.py", "tasks.py"):
            z.write(stage / "web" / name, "app/" + name)
    run(llvm / "clang-23.exe", "--target=" + arch + "-linux-android26", "-std=c++17",
        "-nostdlib", "-ffreestanding", "-fvisibility=hidden", "-fPIC", "-fno-exceptions",
        "-fno-rtti", "-fno-stack-protector", "-O2", "-shared", "-fuse-ld=lld",
        "-Wl,-soname,libcxh.so,-z,max-page-size=16384,--no-undefined,-z,relro,-z,now",
        "-I", src, "-I", stage, "-I", jdk / "include", src.parent / "engine.cpp",
        target / "libpython3.14.so", "-o", target / "libcxh.so")
aapt = tools / "aapt2.exe"
run(aapt, "compile", "--dir", stage / "res", "-o", stage / "res.zip")
base = stage / "base.apk"
run(aapt, "link", "-o", base, "--manifest", src / "AndroidManifest.xml", "-I", jar,
    "--min-sdk-version", "26", "--target-sdk-version", "36", "-A", assets, stage / "res.zip")
classes = stage / "classes"
classes.mkdir()
run(jdk / "bin/javac.exe", "-encoding", "UTF-8", "-source", "8", "-target", "8",
    "-bootclasspath", jar, "-classpath", tools / "core-lambda-stubs.jar", "-d", classes, *src.glob("*.java"))
java = jdk / "bin/java.exe"
run(java, "-cp", tools / "lib/d8.jar", "com.android.tools.r8.D8", "--release", "--lib", jar,
    "--min-api", "26", "--output", stage, *classes.rglob("*.class"))
with zipfile.ZipFile(base, "a", zipfile.ZIP_DEFLATED) as z:
    z.write(stage / "classes.dex", "classes.dex")
    for lib in sorted((stage / "lib").rglob("*.so")):
        z.write(lib, lib.relative_to(stage).as_posix())
aligned = stage / "aligned.apk"
run(tools / "zipalign.exe", "-P", "16", "4", base, aligned)
key = sdk / "local-preview.p12"
if not key.exists():
    run(jdk / "bin/keytool.exe", "-genkeypair", "-alias", "androiddebugkey", "-keystore", key,
        "-storepass", "android", "-keypass", "android", "-keyalg", "RSA", "-keysize", "3072",
        "-validity", "3650", "-dname", "CN=Android Debug,O=Local Preview,C=US")
signer = tools / "lib/apksigner.jar"
run(java, "-jar", signer, "sign", "--ks", key, "--ks-pass", "pass:android", "--out", out, aligned)
run(java, "-jar", signer, "verify", "--verbose", out)
run(tools / "zipalign.exe", "-c", "-P", "16", "4", out)
print(out, out.stat().st_size)
