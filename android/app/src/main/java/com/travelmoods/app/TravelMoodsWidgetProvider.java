package com.travelmoods.app;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.widget.RemoteViews;

public class TravelMoodsWidgetProvider extends AppWidgetProvider {

    public static final String ACTION_PLAY_PAUSE = "com.travelmoods.app.WIDGET_PLAY_PAUSE";
    public static final String ACTION_NEXT = "com.travelmoods.app.WIDGET_NEXT";
    private static final String PREFS_NAME = "travel_moods_widget_state";
    private static final String KEY_TITLE = "title";
    private static final String KEY_ARTIST = "artist";
    private static final String KEY_PLAYING = "isPlaying";

    public static void updateWidgets(Context context, String title, String artist, boolean isPlaying) {
        if (context == null) return;
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
                .putString(KEY_TITLE, title != null && !title.isEmpty() ? title : "Travel Moods")
                .putString(KEY_ARTIST, artist != null && !artist.isEmpty() ? artist : "Tap to listen")
                .putBoolean(KEY_PLAYING, isPlaying)
                .apply();

        AppWidgetManager mgr = AppWidgetManager.getInstance(context);
        if (mgr == null) return;
        ComponentName provider = new ComponentName(context, TravelMoodsWidgetProvider.class);
        int[] ids = mgr.getAppWidgetIds(provider);
        if (ids != null && ids.length > 0) {
            renderAll(context, mgr, ids);
        }
    }

    @Override
    public void onUpdate(Context context, AppWidgetManager appWidgetManager, int[] appWidgetIds) {
        renderAll(context, appWidgetManager, appWidgetIds);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        if (intent == null || context == null) return;
        String action = intent.getAction();
        if (ACTION_PLAY_PAUSE.equals(action) || ACTION_NEXT.equals(action)) {
            boolean handled = NativeQueueService.handleWidgetAction(action);
            if (!handled) {
                Intent open = new Intent(context, MainActivity.class);
                open.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                context.startActivity(open);
            }
        }
    }

    private static void renderAll(Context context, AppWidgetManager appWidgetManager, int[] widgetIds) {
        SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String title = prefs.getString(KEY_TITLE, "Travel Moods");
        String artist = prefs.getString(KEY_ARTIST, "Tap to listen");
        boolean isPlaying = prefs.getBoolean(KEY_PLAYING, false);

        for (int widgetId : widgetIds) {
            RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.widget_player);
            views.setTextViewText(R.id.widget_title, title);
            views.setTextViewText(R.id.widget_artist, artist);
            views.setImageViewResource(
                    R.id.widget_play_pause,
                    isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play
            );

            Intent openApp = new Intent(context, MainActivity.class);
            openApp.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            PendingIntent openPi = PendingIntent.getActivity(
                    context,
                    0,
                    openApp,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            views.setOnClickPendingIntent(R.id.widget_root, openPi);

            Intent playPauseIntent = new Intent(context, TravelMoodsWidgetProvider.class);
            playPauseIntent.setAction(ACTION_PLAY_PAUSE);
            PendingIntent playPausePi = PendingIntent.getBroadcast(
                    context,
                    1,
                    playPauseIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            views.setOnClickPendingIntent(R.id.widget_play_pause, playPausePi);

            Intent nextIntent = new Intent(context, TravelMoodsWidgetProvider.class);
            nextIntent.setAction(ACTION_NEXT);
            PendingIntent nextPi = PendingIntent.getBroadcast(
                    context,
                    2,
                    nextIntent,
                    PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            views.setOnClickPendingIntent(R.id.widget_next, nextPi);

            appWidgetManager.updateAppWidget(widgetId, views);
        }
    }
}
