#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")/../../.."
source_dir="$PWD/desktop/portable"
dest="$PWD/build/clients/apple"
mkdir -p "$dest"
node "$source_dir/bundle.cjs" "$dest/app"
cp "$source_dir"/apple/{Bridge.h,Coxerhub.swift,project.yml} "$source_dir/engine.cpp" "$dest/"
cd "$dest"
case "$1" in
  mac)
    test -f /Library/Frameworks/Python.framework/Versions/3.14/Python
    lipo -verify_arch arm64 x86_64 /Library/Frameworks/Python.framework/Versions/3.14/Python
    sed -i '' '/^  ShopPhone:$/,/^  ShopMac:$/ { /^  ShopMac:$/!d; }' project.yml
    xcodegen generate
    xcodebuild -project COXERHUB.xcodeproj -scheme ShopMac -configuration Release -destination "generic/platform=macOS" -derivedDataPath ./derived CODE_SIGN_IDENTITY=- build
    lipo -verify_arch arm64 x86_64 derived/Build/Products/Release/COXERHUB.app/Contents/MacOS/COXERHUB
    ditto -c -k --keepParent derived/Build/Products/Release/COXERHUB.app ../COXERHUB-1.2.0-mac-universal.zip
    ;;
  sim|ipa)
    test -d "$PYTHON_XCFRAMEWORK"
    if [ ! -e Python.xcframework ]; then ln -s "$PYTHON_XCFRAMEWORK" Python.xcframework; fi
    test -f Python.xcframework/build/utils.sh
    xcodegen generate
    if [ "$1" = sim ]; then
      xcodebuild -project COXERHUB.xcodeproj -scheme ShopPhone -configuration Debug -destination 'generic/platform=iOS Simulator' -derivedDataPath ./derived CODE_SIGNING_ALLOWED=NO build
    else
      test -f "$EXPORT_OPTIONS_PLIST"
      xcodebuild -project COXERHUB.xcodeproj -scheme ShopPhone -configuration Release -destination 'generic/platform=iOS' -archivePath "$dest/phone.xcarchive" "DEVELOPMENT_TEAM=$APPLE_TEAM_ID" archive
      xcodebuild -exportArchive -archivePath "$dest/phone.xcarchive" -exportPath "$dest/ipa" -exportOptionsPlist "$EXPORT_OPTIONS_PLIST"
    fi
    ;;
  *) echo "Use mac, sim or ipa" >&2; exit 2 ;;
esac
