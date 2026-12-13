from pathlib import Path
import os,subprocess,tempfile,zipfile
root=Path.cwd()
sdk=root/'build/portable-sdk'
jdk=sdk/'jdk-21.0.2'
py=sdk/'winpython'
clang=root/'build/native/llvm-mingw-20261202-ucrt-x86_64/bin/clang++.exe'
src=root/'desktop/portable'
apk=root/'build/clients/COXERHUB-1.2.0-android-preview.apk'
qa=Path(tempfile.mkdtemp(dir=root/'build',prefix='jni-host-'))
os.chdir(qa)
os.environ['PATH']=str(py)+os.pathsep+os.environ['PATH']
def run(*a):
    subprocess.run(list(map(str,a)),check=True,timeout=60)
run(clang,'-std=c++17','-D__ANDROID__','-shared','-static','-I',jdk/'include','-I',jdk/'include/win32',src/'engine.cpp',py/'python314.dll','-o','cxh.dll')
Path('Build.java').write_text('''package android.os;
public final class Build {public static final String[] SUPPORTED_64_BIT_ABIS={System.getProperty("qa.abi")};}''')
Path('Context.java').write_text('''package android.content;
import java.io.*;
public final class Context {
  public File getDir(String name,int flags){return new File("qa-"+android.os.Build.SUPPORTED_64_BIT_ABIS[0],name);}
  public Context getPackageManager(){return this;}
  public String getPackageName(){return "com.coxerhub.shop";}
  public Context getPackageInfo(String name,int flags){return this;}
  public final long lastUpdateTime=0;
  public Context getAssets(){return this;}
  public InputStream open(String path)throws IOException{return new FileInputStream(path);}
  public File getFilesDir(){File dir=getDir("data",0); dir.mkdirs();return dir;}
}''')
Path('DeviceTest.java').write_text(r'''package com.coxerhub.shop;
import java.nio.charset.StandardCharsets;
import android.content.Context;
public final class DeviceTest{
 static Context ctx=new Context();
 static void call(String job,String expected)throws Exception {
   byte[] response=Engine.queue.submit(()->Engine.run(ctx,job)).get();
   String data=new String(response,StandardCharsets.UTF_8);
   if(!data.contains(expected))throw new AssertionError(data);
 }
 public static void main(String[] args)throws Exception{
  try {
   if(args[0].equals("first")){
    call("{\"id\":1,\"action\":\"read\"}","\"version\": \"3.14");
    call("{\"id\":2,\"action\":\"stock\",\"data\":{\"revision\":0,\"name\":\"Демо 🚀\",\"text\":\"test\",\"edit\":false}}","Демо 🚀.txt");
    call("{\"id\":3,\"action\":\"background\",\"data\":{\"revision\":1,\"enabled\":true}}","\"background\": true");
   }else{
    call("{\"id\":4,\"action\":\"scheduled\"}","\"notify\": true");
    call("{\"id\":5,\"action\":\"scheduled\"}","\"notify\": false");
    call("{\"id\":6,\"action\":\"background\",\"data\":{\"revision\":2,\"enabled\":false}}","\"background\": false");
    call("{\"id\":7,\"action\":\"scheduled\"}","\"enabled\":false");
   }
   System.out.println("Java Engine + JNI + CPython OK "+args[0]+" "+System.getProperty("qa.abi"));
  }finally{Engine.queue.shutdown();}
 }
}''',encoding='utf8')
run(jdk/'bin/javac.exe','-encoding','UTF-8','-d','.',src/'android/Engine.java','DeviceTest.java','Build.java','Context.java')
with zipfile.ZipFile(apk) as z:
    for arch in ['arm64-v8a','x86_64']:
        Path(arch+'.zip').write_bytes(z.read('assets/'+arch+'.zip'))
        for test in ('first','restart'):
            run(jdk/'bin/java.exe','-Djava.library.path=.','-Dqa.abi='+arch,'-cp','.','com.coxerhub.shop.DeviceTest',test)
