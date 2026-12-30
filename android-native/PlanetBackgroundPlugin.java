package fr.neurocore.app;

import android.Manifest;
import android.content.Intent;
import android.os.Build;
import android.webkit.WebView;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(name="PlanetBackground",permissions={@Permission(alias="notifications",strings={Manifest.permission.POST_NOTIFICATIONS})})
public class PlanetBackgroundPlugin extends Plugin {
    private WebView web;
    private boolean visible=true;
    @Override public void load(){web=getBridge().getWebView();PlanetBackgroundService.attach(web);}
    @Override protected void handleOnPause(){visible=false;PlanetBackgroundService.setPaused(true);super.handleOnPause();}
    @Override protected void handleOnResume(){super.handleOnResume();visible=true;PlanetBackgroundService.setPaused(false);}
    @Override protected void handleOnDestroy(){
        getContext().stopService(new Intent(getContext(),PlanetBackgroundService.class));
        PlanetBackgroundService.detach(web);super.handleOnDestroy();
    }
    @PluginMethod public void start(PluginCall call){
        if(!visible){call.reject("Ouvrez NeuroCore avant d’activer la veille.");return;}
        if(Build.VERSION.SDK_INT>=33&&getPermissionState("notifications")!=PermissionState.GRANTED){
            requestPermissionForAlias("notifications",call,"notificationReady");return;
        }
        startNow(call);
    }
    @PermissionCallback private void notificationReady(PluginCall call){
        if(getPermissionState("notifications")!=PermissionState.GRANTED){call.reject("Autorisez les notifications pour contrôler le service.");return;}
        startNow(call);
    }
    private void startNow(PluginCall call){
        if(!visible){call.reject("Réouvrez NeuroCore pour activer le service.");return;}
        try{
            PlanetBackgroundService.requested=true;
            ContextCompat.startForegroundService(getContext(),new Intent(getContext(),PlanetBackgroundService.class));
            JSObject r=new JSObject();r.put("ok",true);call.resolve(r);
        }catch(RuntimeException e){PlanetBackgroundService.requested=false;call.reject("Démarrage du service refusé par Android.",e);}
    }
    @PluginMethod public void stop(PluginCall call){
        getContext().stopService(new Intent(getContext(),PlanetBackgroundService.class));
        PlanetBackgroundService.requested=false;
        JSObject r=new JSObject();r.put("ok",true);call.resolve(r);
    }
    @PluginMethod public void status(PluginCall call){
        JSObject r=new JSObject();r.put("running",PlanetBackgroundService.running);r.put("requested",PlanetBackgroundService.requested);call.resolve(r);
    }
}
