package com.coxerhub.shop;

import android.app.*;
import android.app.job.*;
import android.content.*;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

public final class Checks extends JobService {
    private static final int ID=102;
    static boolean schedule(Context ctx,boolean enabled) {
        JobScheduler jobs=ctx.getSystemService(JobScheduler.class);
        if(!enabled){jobs.cancel(ID);return true;}
        if(jobs.getPendingJob(ID)!=null)return true;
        JobInfo task=new JobInfo.Builder(ID,new ComponentName(ctx,Checks.class))
            .setPeriodic(15*60*1000L).setPersisted(true).build();
        return jobs.schedule(task)==JobScheduler.RESULT_SUCCESS;
    }
    private volatile JobParameters current;
    @Override public boolean onStartJob(JobParameters params) {
        current=params;
        Engine.queue.execute(()->{
            boolean retry=false;
            try {
                byte[] bytes=Engine.run(this,"{\"id\":0,\"action\":\"scheduled\"}");
                JSONObject result=new JSONObject(new String(bytes,StandardCharsets.UTF_8));
                if(!result.getBoolean("ok"))throw new IllegalStateException();
                if(!result.getBoolean("enabled"))schedule(this,false);
                if(current==params && result.optBoolean("notify")){
                    boolean en=result.optString("lang").equals("en");
                    NotificationManager n=getSystemService(NotificationManager.class);
                    n.createNotificationChannel(new NotificationChannel("tasks",en?"Shop checks":"Проверки магазина",NotificationManager.IMPORTANCE_DEFAULT));
                    String text=(en?"Open orders: ":"Незавершённые заказы: ")+result.getInt("waiting")+(en?" · Low stock: ":" · Мало товаров: ")+result.getInt("low");
                    PendingIntent open=PendingIntent.getActivity(this,0,new Intent(this,Panel.class).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP),PendingIntent.FLAG_IMMUTABLE|PendingIntent.FLAG_UPDATE_CURRENT);
                    if(n.areNotificationsEnabled())n.notify(ID,new Notification.Builder(this,"tasks").setContentTitle("COXERHUB").setContentText(text).setSmallIcon(android.R.drawable.ic_dialog_info).setContentIntent(open).setAutoCancel(true).build());
                }
            }catch(Exception|LinkageError failure){retry=true;}
            if(current==params)jobFinished(params,retry);
        });
        return true;
    }
    @Override public boolean onStopJob(JobParameters params){current=null;return true;}
}
