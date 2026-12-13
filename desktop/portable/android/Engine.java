package com.coxerhub.shop;

import android.content.Context;
import android.os.Build;
import java.nio.charset.StandardCharsets;
import java.io.*;
import java.util.concurrent.*;
import java.util.zip.*;

final class Engine {
    static final ExecutorService queue = Executors.newSingleThreadExecutor();
    private static boolean ready;
    private static native boolean boot(String home, String scripts, String folder);
    private static native byte[] call(byte[] job);

    static byte[] run(Context app, String job) throws Exception {
        if (!ready) {
            System.loadLibrary("cxh");
            String abi = Build.SUPPORTED_64_BIT_ABIS[0];
            File home = new File(app.getDir("engine",0), "v10200-" + app.getPackageManager().getPackageInfo(app.getPackageName(),0).lastUpdateTime);
            File marker = new File(home,"ready");
            if (!marker.exists()){
                if(!home.isDirectory() && !home.mkdirs()) throw new IOException();
                try(ZipInputStream zip = new ZipInputStream(new BufferedInputStream(app.getAssets().open(abi+".zip")))){
                    byte[] buf = new byte[32768];
                    for(ZipEntry e; (e=zip.getNextEntry())!=null;){
                        if(e.isDirectory())continue;
                        File target=new File(home,e.getName());
                        if(!target.getCanonicalPath().startsWith(home.getCanonicalPath()+File.separator))throw new IOException();
                        File parent=target.getParentFile();
                        if(!parent.isDirectory() && !parent.mkdirs())throw new IOException();
                        if(target.exists()&&!target.delete())throw new IOException();
                        try(FileOutputStream dst=new FileOutputStream(target)){
                            if(!target.setReadOnly())throw new IOException();
                            for(int n;(n=zip.read(buf))!=-1;)dst.write(buf,0,n);
                        }
                    }
                }
                if (!marker.createNewFile())throw new IOException();
            }
            if (!boot(home.getAbsolutePath(),new File(home,"app").getAbsolutePath(),app.getFilesDir().getAbsolutePath())) throw new IOException();
            ready=true;
        }
        byte[] response = call(job.getBytes(StandardCharsets.UTF_8));
        if(response==null)throw new IOException();
        return response;
    }
}
