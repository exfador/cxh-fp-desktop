#!/bin/sh
set -eu
cd "$(dirname "$0")/../../.."
dir=build/clients/linux
mkdir -p "$dir"
node desktop/portable/bundle.cjs "$dir/app"
cp desktop/ui/coxerhub.png "$dir/app/brand.png"
pkg-config --atleast-version=2.40 webkit2gtk-4.1
c++ -O2 -std=c++17 desktop/portable/engine.cpp desktop/portable/linux/main.cpp -o "$dir/coxerhub" $(pkg-config --cflags --libs webkit2gtk-4.1 gtk+-3.0) $(python3.14-config --embed --ldflags)
tar -C build/clients -czf "build/clients/COXERHUB-1.2.0-linux-$(uname -m).tar.gz" linux
