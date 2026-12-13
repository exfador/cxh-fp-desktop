#include <cassert>
#include <cstdio>
#include <string>
extern "C" int cxh_boot(const char*,const char*,const char*);
extern "C" int cxh_call(const char*,intptr_t,void*,void(*)(void*,const char*,intptr_t));
int main(int argc,char** argv){
 assert(argc==4);
 if(!cxh_boot(argv[1],argv[2],argv[3]))return 4;
 for(const auto& item:{"read","check","scheduled"}){
   std::string job=R"({"id":33,"action":")"+std::string(item)+"\"}",reply;
   if(!cxh_call(job.c_str(),job.size(),&reply,[](void* p,const char* s,intptr_t n){static_cast<std::string*>(p)->assign(s,n);}))return 5;
   if(reply.find("\"ok\": true")==std::string::npos && reply.find("\"ok\":true")==std::string::npos)return 6;
   printf("Embedded Python %s OK\n",item);
 }
}
