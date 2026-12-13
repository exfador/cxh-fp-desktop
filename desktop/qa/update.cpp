#define WIN32_LEAN_AND_MEAN
#define NOMINMAX
#define _WIN32_WINNT 0x0A00
#define CXH_VERSION "0.9.9"
#include <windows.h>
#include "../update.hpp"
#include <cassert>
#include <iostream>

template<class F> void rejected(F fn){
    bool failed=false;
    try{fn();}catch(...){failed=true;}
    assert(failed);
}

int main(int argc,char** argv){
    using namespace desktopRelease;
    assert(argc==2);
    auto dir=fs::path(argv[1]);
    auto text=readFile(dir/"desktop-update.json",4096);
    auto binary=readFile(dir/"CXH-FP-Desktop-x64.update",limit);
    Release release(text);
    release.verify(binary);
    assert(release.newer());
    assert(parts("1.11.0")>parts("1.9.99"));
    assert(parts("1.1.1")>parts("1.1.0"));
    assert(!(parts("1.0.0")>parts("1.0.0")));
    assert(!(parts("0.9.8")>parts(version)));
    for(string s:{"1.0","1.2.3-beta","1.1.01","..","../../x","-1.0.1","1.0.1\n","v1.0.1","99999999.0.0"})
        rejected([&]{parts(s);});
    for(string field:{"version","sha256","signature","size"}){
        auto bad=J::parse(text);
        if(field=="size")bad[field]=release.size-1;
        else if(field=="version")bad[field]="999.0.1";
        else {
            auto v=bad[field].get<string>();
            v[0]=v[0]=='0'?'1':'0';
            bad[field]=v;
        }
        rejected([&]{Release invalid(bad.dump());});
    }
    rejected([&]{Release invalid("{}");});
    rejected([&]{Release invalid("invalid");});
    rejected([&]{release.verify(binary.substr(0,binary.size()-1));});
    binary.at(1024)^=1;
    rejected([&]{release.verify(binary);});
    cout<<"Verified signature, version checks, invalid metadata, altered and truncated files\n";
}
