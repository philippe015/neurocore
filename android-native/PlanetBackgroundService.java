package fr.neurocore.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import android.webkit.WebView;
import java.lang.ref.WeakReference;

/** Explicit, user-started service. No screen lock, no network, no independent copy of the brain. */
public class PlanetBackgroundService extends Service {
    private static final String CHANNEL="neurocore_planet";
    private static final String STOP="fr.neurocore.app.STOP_PLANET";
    private static final long LIMIT=8L*60*60*1000;
    static volatile boolean running=false;
    static volatile boolean requested=false;
    private static WeakReference<WebView> view=new WeakReference<>(null);
    private static boolean paused=false;
    private static PlanetBackgroundService instance;
    private final Handler handler=new Handler(Looper.getMainLooper());
    private PowerManager.WakeLock lock;
    private long began;
    private boolean pending=false;
    private long pendingAt=0;
    static void attach(WebView web){view=new WeakReference<>(web);}
    static void detach(WebView web){if(view.get()==web)view.clear();}
    static void setPaused(boolean value){
        paused=value;
        WebView w=view.get();
        if(w!=null)try{w.evaluateJavascript(value?"window.__ncBackgroundPause?.()":"window.__ncBackgroundResume?.()",null);}catch(RuntimeException ignored){}
        if(instance!=null){instance.handler.removeCallbacks(instance.tick);instance.handler.post(instance.tick);}
    }
    private Notification notification(){
        if(Build.VERSION.SDK_INT>=26){
            NotificationManager nm=getSystemService(NotificationManager.class);
            NotificationChannel nc=new NotificationChannel(CHANNEL,"Planète en veille", NotificationManager.IMPORTANCE_LOW);
            nc.setDescription("Simulation NeuroCore en arrière-plan, activée manuellement");
            nm.createNotificationChannel(nc);
        }
        Intent launch=new Intent(this,MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP|Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent open=PendingIntent.getActivity(this,0,launch,PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        PendingIntent stop=PendingIntent.getService(this,1,new Intent(this,PlanetBackgroundService.class).setAction(STOP),PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_IMMUTABLE);
        Notification.Builder b=Build.VERSION.SDK_INT>=26?new Notification.Builder(this,CHANNEL):new Notification.Builder(this);
        return b.setSmallIcon(android.R.drawable.ic_media_play).setContentTitle("NeuroCore · Planète active")
            .setContentText("Progression en veille · toucher pour ouvrir").setContentIntent(open)
            .setOngoing(true).setOnlyAlertOnce(true).addAction(android.R.drawable.ic_media_pause,"Arrêter",stop).build();
    }
    @Override public void onCreate(){
        super.onCreate();instance=this;
        PowerManager pm=(PowerManager)getSystemService(POWER_SERVICE);
        lock=pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK,"NeuroCore:Planet");
        lock.setReferenceCounted(false);
    }
    @Override public int onStartCommand(Intent intent,int flags,int id){
        if(intent==null||STOP.equals(intent.getAction())){stopSelf();return START_NOT_STICKY;}
        if(!running){
            try {
                if(Build.VERSION.SDK_INT>=34)startForeground(1712,notification(),ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
                else startForeground(1712,notification());
                running=true;requested=true;began=SystemClock.elapsedRealtime();
                handler.post(tick);
            } catch(RuntimeException err){requested=false;running=false;stopSelf();}
        }
        return START_NOT_STICKY;
    }
    private void releaseLock(){if(lock!=null&&lock.isHeld())lock.release();}
    private final Runnable tick=new Runnable(){
        @Override public void run(){
            if(!running)return;
            long now=SystemClock.elapsedRealtime();
            WebView w=view.get();
            if(now-began>=LIMIT||w==null){stopSelf();return;}
            if(paused){
                if(lock!=null&&!lock.isHeld())lock.acquire(Math.max(1000,LIMIT-(now-began)));
                if(!pending||now-pendingAt>30000){
                    pending=true;pendingAt=now;
                    try{
                        w.evaluateJavascript("typeof window.__ncBackgroundTick==='function'?window.__ncBackgroundTick():false",value->{
                            pending=false;
                            if("false".equals(value))stopSelf();
                        });
                    }catch(RuntimeException ex){pending=false;stopSelf();return;}
                }
            }else releaseLock();
            handler.postDelayed(this,5000);
        }
    };
    @Override public void onTaskRemoved(Intent root){stopSelf();super.onTaskRemoved(root);}
    @Override public void onDestroy(){
        running=false;requested=false;instance=null;handler.removeCallbacksAndMessages(null);releaseLock();
        WebView w=view.get();
        if(w!=null)try{w.evaluateJavascript("window.__ncBackgroundStopped?.()",null);}catch(RuntimeException ignored){}
        stopForeground(true);super.onDestroy();
    }
    @Override public IBinder onBind(Intent i){return null;}
}
