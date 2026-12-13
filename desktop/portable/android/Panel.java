package com.coxerhub.shop;

import android.app.Activity;
import android.content.Context;
import android.content.pm.PackageManager;
import android.os.*;
import android.util.Base64;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

public final class Panel extends Activity {
    private WebView web;
    private void error() {
        if(isDestroyed())return;
        TextView message=new TextView(this);
        message.setPadding(44,100,44,44);
        message.setText("COXERHUB\n\nНе удалось загрузить локальное ядро. Проверьте свободное место и версию Android System WebView.\n\nCould not start the local runtime. Check free space and Android System WebView.");
        setContentView(message);
    }
    private final class Bridge {
        @JavascriptInterface public void postMessage(String raw) {
            if(raw==null||raw.length()>2097152)return;
            Context context=getApplicationContext();
            Engine.queue.execute(()->{
                try{
                    JSONObject job=new JSONObject(raw);
                    byte[] data=Engine.run(context,raw);
                    JSONObject response=new JSONObject(new String(data,StandardCharsets.UTF_8));
                    if(response.optBoolean("ok") && response.has("view")){
                        boolean enabled=response.getJSONObject("view").optBoolean("background");
                        if(!Checks.schedule(context,enabled))runOnUiThread(()->Toast.makeText(Panel.this,"Фоновые проверки недоступны / Background jobs unavailable",Toast.LENGTH_LONG).show());
                        if(enabled && "background".equals(job.optString("action")) && Build.VERSION.SDK_INT>=33 && checkSelfPermission("android.permission.POST_NOTIFICATIONS")!=PackageManager.PERMISSION_GRANTED)
                            runOnUiThread(()->requestPermissions(new String[]{"android.permission.POST_NOTIFICATIONS"},71));
                    }
                    String encoded=Base64.encodeToString(data,Base64.NO_WRAP);
                    runOnUiThread(()->{if(web!=null)web.evaluateJavascript("window.cxhReceive('"+encoded+"')",null);});
                }catch(Exception|LinkageError failure){runOnUiThread(Panel.this::error);}
            });
        }
    }
    @Override public void onCreate(Bundle state){
        super.onCreate(state);
        web=new WebView(this);
        web.setBackgroundColor(0xff0e1117);
        WebSettings settings=web.getSettings();
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptEnabled(true);
        settings.setBlockNetworkLoads(true);
        web.setWebViewClient(new WebViewClient(){
            @Override public boolean shouldOverrideUrlLoading(WebView w,WebResourceRequest r){return true;}
        });
        web.addJavascriptInterface(new Bridge(),"CxhNative");
        FrameLayout root=new FrameLayout(this);
        root.addView(web);
        if(Build.VERSION.SDK_INT>=30){
            getWindow().setDecorFitsSystemWindows(false);
            root.setOnApplyWindowInsetsListener((v,insets)->{
                android.graphics.Insets i=insets.getInsets(WindowInsets.Type.systemBars()|WindowInsets.Type.displayCutout()|WindowInsets.Type.ime());
                v.setPadding(i.left,i.top,i.right,i.bottom);
                return WindowInsets.CONSUMED;
            });
        }
        setContentView(root);
        if(Build.VERSION.SDK_INT>=33)installBackGesture();
        try(InputStream s=getAssets().open("index.html"); ByteArrayOutputStream bytes=new ByteArrayOutputStream()){
            byte[] buf=new byte[32768];
            for(int n;(n=s.read(buf))!=-1;)bytes.write(buf,0,n);
            web.loadDataWithBaseURL("https://appassets.androidplatform.net/",bytes.toString("UTF-8"),"text/html","UTF-8",null);
        } catch(Exception failure){error();}
    }
    @android.annotation.TargetApi(33)
    private void installBackGesture(){
        getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
            android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT,this::back);
    }
    @Override public void onBackPressed(){back();}
    private void back(){
        if(web==null){finish();return;}
        web.evaluateJavascript("window.cxhBack && cxhBack()",result->{if(!"true".equals(result))moveTaskToBack(true);});
    }
    @Override public void onDestroy(){
        if(web!=null){
            web.removeJavascriptInterface("CxhNative");
            if(web.getParent() instanceof ViewGroup)((ViewGroup)web.getParent()).removeView(web);
            web.destroy();
            web=null;
        }
        super.onDestroy();
    }
}
