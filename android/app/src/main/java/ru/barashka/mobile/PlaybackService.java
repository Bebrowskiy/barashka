package ru.barashka.mobile;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.os.Build;
import android.os.IBinder;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.media.app.NotificationCompat.MediaStyle;

import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class PlaybackService extends Service {
    static final String ACTION_UPDATE_METADATA = "ru.barashka.mobile.UPDATE_METADATA";
    static final String ACTION_UPDATE_STATE = "ru.barashka.mobile.UPDATE_STATE";
    static final String ACTION_STOP = "ru.barashka.mobile.STOP_SESSION";
    static final String ACTION_MEDIA_COMMAND = "ru.barashka.mobile.MEDIA_COMMAND";
    static final String EXTRA_COMMAND = "command";

    private static final String CHANNEL_ID = "barashka_playback";
    private static final int NOTIFICATION_ID = 4102;
    private static final ExecutorService ARTWORK_EXECUTOR = Executors.newSingleThreadExecutor();

    private MediaSessionCompat mediaSession;
    private NotificationManager notificationManager;
    private String title = "Barashka";
    private String artist = "";
    private String album = "";
    private Bitmap artwork;
    private long positionMs = 0;
    private long durationMs = 0;
    private boolean playing = false;
    private int artworkRequest = 0;

    @Override
    public void onCreate() {
        super.onCreate();
        notificationManager = getSystemService(NotificationManager.class);
        createNotificationChannel();

        Intent openApp = new Intent(this, MainActivity.class);
        openApp.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent activityPendingIntent = PendingIntent.getActivity(
                this, 0, openApp, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        mediaSession = new MediaSessionCompat(this, "BarashkaPlayback");
        mediaSession.setSessionActivity(activityPendingIntent);
        mediaSession.setFlags(MediaSessionCompat.FLAG_HANDLES_MEDIA_BUTTONS
                | MediaSessionCompat.FLAG_HANDLES_TRANSPORT_CONTROLS);
        mediaSession.setCallback(new MediaSessionCompat.Callback() {
            @Override public void onPlay() { dispatchCommand("play"); }
            @Override public void onPause() { dispatchCommand("pause"); }
            @Override public void onSkipToNext() { dispatchCommand("next"); }
            @Override public void onSkipToPrevious() { dispatchCommand("previous"); }
            @Override public void onSeekTo(long pos) {
                positionMs = Math.max(0, Math.min(pos, durationMs > 0 ? durationMs : pos));
                updatePlaybackState();
                dispatchCommand("seek", positionMs);
            }
        });
        mediaSession.setActive(true);
        updateMetadata();
        updatePlaybackState();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null) return START_NOT_STICKY;

        String action = intent.getAction();
        if (ACTION_UPDATE_METADATA.equals(action)) {
            title = intent.getStringExtra("title");
            artist = intent.getStringExtra("artist");
            album = intent.getStringExtra("album");
            durationMs = Math.max(0, intent.getLongExtra("duration", 0));
            String artworkSource = intent.getStringExtra("artwork");
            artwork = null;
            updateMetadata();
            updateNotification();
            loadArtwork(artworkSource, ++artworkRequest);
        } else if (ACTION_UPDATE_STATE.equals(action)) {
            boolean playbackChanged = playing != intent.getBooleanExtra("playing", false);
            playing = intent.getBooleanExtra("playing", false);
            positionMs = Math.max(0, intent.getLongExtra("position", 0));
            durationMs = Math.max(0, intent.getLongExtra("duration", durationMs));
            updateMetadata();
            updatePlaybackState();
            if (playbackChanged) updateNotification();
        } else if (ACTION_STOP.equals(action)) {
            stopSession();
        } else if (action != null && action.startsWith("ru.barashka.mobile.COMMAND_")) {
            String command = action.substring("ru.barashka.mobile.COMMAND_".length()).toLowerCase();
            dispatchCommand(command);
        }
        return START_NOT_STICKY;
    }

    private void loadArtwork(String source, int requestId) {
        if (source == null || source.isEmpty() || source.startsWith("blob:")) {
            updateNotification();
            return;
        }
        ARTWORK_EXECUTOR.execute(() -> {
            Bitmap bitmap = null;
            try {
                if (source.startsWith("data:image/")) {
                    int comma = source.indexOf(',');
                    if (comma >= 0) {
                        byte[] bytes = android.util.Base64.decode(source.substring(comma + 1), android.util.Base64.DEFAULT);
                        bitmap = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                    }
                } else if (source.startsWith("https://") || source.startsWith("http://")) {
                    HttpURLConnection connection = (HttpURLConnection) new URL(source).openConnection();
                    connection.setConnectTimeout(5000);
                    connection.setReadTimeout(7000);
                    connection.setInstanceFollowRedirects(true);
                    connection.connect();
                    try (InputStream input = connection.getInputStream()) {
                        bitmap = BitmapFactory.decodeStream(input);
                    } finally {
                        connection.disconnect();
                    }
                }
            } catch (Exception ignored) {
                // Artwork is optional; keep playback available if its image can't be loaded.
            }

            final Bitmap loaded = bitmap;
            new android.os.Handler(getMainLooper()).post(() -> {
                if (requestId != artworkRequest || mediaSession == null) return;
                artwork = loaded;
                updateMetadata();
                updateNotification();
            });
        });
    }

    private void updateMetadata() {
        if (mediaSession == null) return;
        MediaMetadataCompat.Builder builder = new MediaMetadataCompat.Builder()
                .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title == null ? "" : title)
                .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, artist == null ? "" : artist)
                .putString(MediaMetadataCompat.METADATA_KEY_ALBUM, album == null ? "" : album)
                .putLong(MediaMetadataCompat.METADATA_KEY_DURATION, durationMs);
        if (artwork != null) {
            builder.putBitmap(MediaMetadataCompat.METADATA_KEY_ALBUM_ART, artwork)
                    .putBitmap(MediaMetadataCompat.METADATA_KEY_ART, artwork);
        }
        mediaSession.setMetadata(builder.build());
    }

    private void updatePlaybackState() {
        if (mediaSession == null) return;
        long actions = PlaybackStateCompat.ACTION_PLAY | PlaybackStateCompat.ACTION_PAUSE
                | PlaybackStateCompat.ACTION_PLAY_PAUSE | PlaybackStateCompat.ACTION_SKIP_TO_NEXT
                | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS | PlaybackStateCompat.ACTION_SEEK_TO;
        PlaybackStateCompat state = new PlaybackStateCompat.Builder()
                .setActions(actions)
                .setState(playing ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED,
                        positionMs, playing ? 1f : 0f)
                .build();
        mediaSession.setPlaybackState(state);
    }

    private void updateNotification() {
        if (mediaSession == null || notificationManager == null) return;
        Notification notification = buildNotification();
        if (playing) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, android.content.pm.ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } else {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) stopForeground(STOP_FOREGROUND_DETACH);
            notificationManager.notify(NOTIFICATION_ID, notification);
        }
    }

    private Notification buildNotification() {
        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_music)
                .setContentTitle(title == null || title.isEmpty() ? "Barashka" : title)
                .setContentText(artist == null ? "" : artist)
                .setSubText(album)
                .setLargeIcon(artwork)
                .setContentIntent(mediaSession.getController().getSessionActivity())
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setOnlyAlertOnce(true)
                .setOngoing(playing)
                .addAction(action(android.R.drawable.ic_media_previous, "Previous", "PREVIOUS"))
                .addAction(action(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play,
                        playing ? "Pause" : "Play", playing ? "PAUSE" : "PLAY"))
                .addAction(action(android.R.drawable.ic_media_next, "Next", "NEXT"))
                .setStyle(new MediaStyle()
                        .setMediaSession(mediaSession.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2));
        return builder.build();
    }

    private NotificationCompat.Action action(int icon, String label, String command) {
        Intent intent = new Intent(this, PlaybackService.class)
                .setAction("ru.barashka.mobile.COMMAND_" + command);
        PendingIntent pendingIntent = PendingIntent.getService(this, command.hashCode(), intent,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        return new NotificationCompat.Action(icon, label, pendingIntent);
    }

    private void dispatchCommand(String command) { dispatchCommand(command, null); }

    private void dispatchCommand(String command, Long position) {
        if ("play".equals(command)) {
            playing = true;
            updatePlaybackState();
            updateNotification();
        } else if ("pause".equals(command)) {
            playing = false;
            updatePlaybackState();
            updateNotification();
        }
        Intent event = new Intent(ACTION_MEDIA_COMMAND).setPackage(getPackageName());
        event.putExtra(EXTRA_COMMAND, command);
        if (position != null) event.putExtra("position", position);
        sendBroadcast(event);
    }

    private void stopSession() {
        playing = false;
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) stopForeground(STOP_FOREGROUND_REMOVE);
        else stopForeground(true);
        if (notificationManager != null) notificationManager.cancel(NOTIFICATION_ID);
        stopSelf();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Music playback",
                    NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Playback controls for Barashka");
            notificationManager.createNotificationChannel(channel);
        }
    }

    @Nullable @Override public IBinder onBind(Intent intent) { return null; }

    @Override
    public void onDestroy() {
        if (mediaSession != null) {
            mediaSession.setActive(false);
            mediaSession.release();
            mediaSession = null;
        }
        super.onDestroy();
    }
}
