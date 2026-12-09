package ru.barashka.mobile;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "AndroidMediaSession")
public class AndroidMediaSessionPlugin extends Plugin {
    private BroadcastReceiver commandReceiver;

    @Override
    public void load() {
        commandReceiver = new BroadcastReceiver() {
            @Override
            public void onReceive(Context context, Intent intent) {
                if (!PlaybackService.ACTION_MEDIA_COMMAND.equals(intent.getAction())) return;
                JSObject data = new JSObject();
                data.put("action", intent.getStringExtra(PlaybackService.EXTRA_COMMAND));
                if (intent.hasExtra("position")) data.put("position", intent.getLongExtra("position", 0) / 1000.0);
                notifyListeners("mediaAction", data);
            }
        };

        IntentFilter filter = new IntentFilter(PlaybackService.ACTION_MEDIA_COMMAND);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            getContext().registerReceiver(commandReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
        } else {
            getContext().registerReceiver(commandReceiver, filter);
        }
    }

    @PluginMethod
    public void setMetadata(PluginCall call) {
        Intent intent = new Intent(getContext(), PlaybackService.class)
                .setAction(PlaybackService.ACTION_UPDATE_METADATA)
                .putExtra("title", call.getString("title", ""))
                .putExtra("artist", call.getString("artist", ""))
                .putExtra("album", call.getString("album", ""))
                .putExtra("artwork", call.getString("artwork", ""))
                .putExtra("duration", Math.max(0, Math.round(call.getDouble("duration", 0.0) * 1000)));
        startService(intent);
        call.resolve();
    }

    @PluginMethod
    public void setPlaybackState(PluginCall call) {
        boolean playing = call.getBoolean("playing", false);
        Intent intent = new Intent(getContext(), PlaybackService.class)
                .setAction(PlaybackService.ACTION_UPDATE_STATE)
                .putExtra("playing", playing)
                .putExtra("position", Math.max(0, Math.round(call.getDouble("position", 0.0) * 1000)))
                .putExtra("duration", Math.max(0, Math.round(call.getDouble("duration", 0.0) * 1000)));
        if (playing && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            ContextCompat.startForegroundService(getContext(), intent);
        } else {
            startService(intent);
        }
        call.resolve();
    }

    @PluginMethod
    public void stopSession(PluginCall call) {
        Intent intent = new Intent(getContext(), PlaybackService.class).setAction(PlaybackService.ACTION_STOP);
        startService(intent);
        call.resolve();
    }

    private void startService(Intent intent) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                && PlaybackService.ACTION_UPDATE_STATE.equals(intent.getAction())
                && intent.getBooleanExtra("playing", false)) {
            ContextCompat.startForegroundService(getContext(), intent);
        } else {
            getContext().startService(intent);
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (commandReceiver != null) {
            try { getContext().unregisterReceiver(commandReceiver); }
            catch (IllegalArgumentException ignored) { }
            commandReceiver = null;
        }
    }
}
