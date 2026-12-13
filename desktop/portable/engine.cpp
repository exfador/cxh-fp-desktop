#if defined(__ANDROID__)
#include <jni.h>
#endif
using Size=__INTPTR_TYPE__;
extern "C" {
struct Object;
struct Init;
Init* PyInitConfig_Create();
int PyInitConfig_SetStr(Init*, const char*, const char*);
int PyInitConfig_SetInt(Init*, const char*, long long);
int Py_InitializeFromInitConfig(Init*);
void PyInitConfig_Free(Init*);
void* PyEval_SaveThread();
int PyGILState_Ensure();
void PyGILState_Release(int);
Object* PyImport_ImportModule(const char*);
Object* PyObject_GetAttrString(Object*,const char*);
Object* PyObject_CallFunctionObjArgs(Object*,...);
Object* PyBytes_FromStringAndSize(const char*,Size);
Object* PyBytes_FromString(const char*);
int PyBytes_AsStringAndSize(Object*,char**,Size*);
Object* PyUnicode_DecodeFSDefault(const char*);
int PyList_Insert(Object*, Size, Object*);
Object* PySys_GetObject(const char*);
void Py_DecRef(Object*);
void PyErr_Clear();
}
namespace {
Object *dispatch=nullptr,*storage=nullptr;
bool attempted=false;
}
extern "C" int cxh_boot(const char* home,const char* scripts,const char* folder) {
 if(attempted) return dispatch && storage;
 attempted=true;
 auto config=PyInitConfig_Create();
 if(!config) return 0;
 bool ok=(!home || !*home || PyInitConfig_SetStr(config,"home",home)==0)
    && PyInitConfig_SetInt(config,"write_bytecode",0)==0
    && PyInitConfig_SetInt(config,"site_import",0)==0
    && PyInitConfig_SetInt(config,"install_signal_handlers",0)==0
    && Py_InitializeFromInitConfig(config)==0;
 PyInitConfig_Free(config);
 if(!ok) return 0;
 auto path=PyUnicode_DecodeFSDefault(scripts);
 if(path && PyList_Insert(PySys_GetObject("path"),0,path)==0){
   auto core=PyImport_ImportModule("device");
   if(core){
     dispatch=PyObject_GetAttrString(core,"dispatch");
     Py_DecRef(core);
     storage=PyBytes_FromString(folder);
   }
 }
 if(path)Py_DecRef(path);
 PyErr_Clear();
 PyEval_SaveThread();
 return dispatch && storage;
}
using Receiver=void(*)(void*,const char*,Size);
extern "C" int cxh_call(const char* json,Size n,void* context,Receiver reply){
 if(!dispatch || !storage || n<=0 || n>2097152)return 0;
 auto gil=PyGILState_Ensure();
 auto body=PyBytes_FromStringAndSize(json,n);
 Object* response=body?PyObject_CallFunctionObjArgs(dispatch,body,storage,static_cast<Object*>(nullptr)):nullptr;
 char* bytes=nullptr;Size len=0;
 bool ok=response && PyBytes_AsStringAndSize(response,&bytes,&len)==0 && len>0 && len<16777216;
 if(ok)reply(context,bytes,len);
 if(response)Py_DecRef(response);
 if(body)Py_DecRef(body);
 PyErr_Clear();
 PyGILState_Release(gil);
 return ok;
}
#if defined(__ANDROID__)
extern "C" JNIEXPORT jboolean JNICALL Java_com_coxerhub_shop_Engine_boot(JNIEnv *env,jclass,jstring home,jstring scripts,jstring folder) {
 auto h=env->GetStringUTFChars(home,nullptr);
 auto s=env->GetStringUTFChars(scripts,nullptr);
 auto f=env->GetStringUTFChars(folder,nullptr);
 int ok=h&&s&&f&&cxh_boot(h,s,f);
 if(f)env->ReleaseStringUTFChars(folder,f);
 if(s)env->ReleaseStringUTFChars(scripts,s);
 if(h)env->ReleaseStringUTFChars(home,h);
 return ok;
}
extern "C" JNIEXPORT jbyteArray JNICALL Java_com_coxerhub_shop_Engine_call(JNIEnv* env,jclass,jbyteArray body){
 struct Context{JNIEnv* env;jbyteArray result;};
 Context ctx{env,nullptr};
 auto payload=env->GetByteArrayElements(body,nullptr);
 if(!payload)return nullptr;
 cxh_call(reinterpret_cast<char*>(payload),env->GetArrayLength(body),&ctx,[](void* arg,const char* data,Size len){
   auto p=static_cast<Context*>(arg);
   p->result=p->env->NewByteArray(len);
   if(p->result)p->env->SetByteArrayRegion(p->result,0,len,reinterpret_cast<const jbyte*>(data));
 });
 env->ReleaseByteArrayElements(body,payload,JNI_ABORT);
 return ctx.result;
}
#endif
