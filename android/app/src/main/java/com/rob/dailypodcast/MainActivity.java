package com.rob.dailypodcast;

import android.app.Activity;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Bundle;
import android.os.PowerManager;
import android.view.Gravity;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;
import org.json.JSONArray;
import org.json.JSONObject;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

public class MainActivity extends Activity {
    private static final String CONFIG_URL = "https://raw.githubusercontent.com/boberthegr8/Bobertspodcast/main/app-config.json";
    private final List<String> audioUrls = new ArrayList<>();
    private MediaPlayer player;
    private int partIndex = 0;
    private TextView title, status, hosts;
    private Button play, refresh, back, forward;

    @Override public void onCreate(Bundle b) {
        super.onCreate(b); buildUi(); loadEpisode();
    }

    private TextView text(String value, int size, int color) {
        TextView v = new TextView(this); v.setText(value); v.setTextSize(size); v.setTextColor(color); return v;
    }
    private Button button(String value) { Button b = new Button(this); b.setText(value); b.setTextSize(16); b.setAllCaps(false); return b; }

    private void buildUi() {
        ScrollView sc = new ScrollView(this); sc.setBackgroundColor(Color.rgb(11,15,20));
        LinearLayout root = new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL); root.setPadding(32,56,32,48); root.setGravity(Gravity.CENTER_HORIZONTAL); sc.addView(root);
        TextView brand = text("ROB DAILY", 14, Color.rgb(125,211,252)); root.addView(brand);
        title = text("Morning Drive", 34, Color.WHITE); title.setPadding(0,10,0,4); root.addView(title);
        hosts = text("Bob + Bert • two-host daily show", 16, Color.LTGRAY); root.addView(hosts);
        status = text("Checking today's studio audio…", 16, Color.rgb(134,239,172)); status.setPadding(0,30,0,20); root.addView(status);
        play = button("▶ Play today's show"); root.addView(play, new LinearLayout.LayoutParams(-1,-2));
        LinearLayout row = new LinearLayout(this); row.setOrientation(LinearLayout.HORIZONTAL); row.setPadding(0,12,0,4); root.addView(row,new LinearLayout.LayoutParams(-1,-2));
        back = button("↶ 15 sec"); forward = button("30 sec ↷"); row.addView(back,new LinearLayout.LayoutParams(0,-2,1)); row.addView(forward,new LinearLayout.LayoutParams(0,-2,1));
        refresh = button("↻ Check for new episode"); root.addView(refresh,new LinearLayout.LayoutParams(-1,-2));
        TextView note = text("Fresh episode is generated automatically before your morning drive. Audio is produced in six studio segments and plays continuously.", 15, Color.rgb(148,163,184)); note.setPadding(0,30,0,0); note.setLineSpacing(0,1.2f); root.addView(note);
        play.setOnClickListener(v -> togglePlay()); refresh.setOnClickListener(v -> loadEpisode());
        back.setOnClickListener(v -> seekBy(-15000)); forward.setOnClickListener(v -> seekBy(30000));
        setContentView(sc);
    }

    private void loadEpisode() {
        stopPlayer(); audioUrls.clear(); status.setText("Checking today's studio audio…");
        new Thread(() -> {
            try {
                JSONObject cfg = new JSONObject(get(CONFIG_URL));
                JSONObject ep = new JSONObject(get(cfg.getString("episodeUrl")));
                JSONArray parts = ep.optJSONArray("parts");
                if (parts != null) for (int i=0;i<parts.length();i++) audioUrls.add(parts.getJSONObject(i).getString("url"));
                boolean available = ep.optBoolean("available", false);
                String date = ep.optString("date", "today");
                int ready = ep.optInt("readyParts", audioUrls.size()); int total = ep.optInt("totalParts", 6);
                runOnUiThread(() -> {
                    title.setText("Morning Drive • " + date);
                    if (available) status.setText("Ready • ~40 minutes • conversational studio audio");
                    else status.setText("Building today's show • " + ready + " of " + total + " audio parts ready");
                    play.setEnabled(!audioUrls.isEmpty()); play.setText("▶ Play today's show"); partIndex=0;
                });
            } catch (Exception e) { runOnUiThread(() -> status.setText("Could not load episode: " + e.getMessage())); }
        }).start();
    }

    private void togglePlay() {
        if (audioUrls.isEmpty()) { Toast.makeText(this,"Today's audio is still being built",Toast.LENGTH_SHORT).show(); return; }
        if (player != null && player.isPlaying()) { player.pause(); play.setText("▶ Resume"); status.setText("Paused • part " + (partIndex+1) + " of " + audioUrls.size()); return; }
        if (player != null) { player.start(); play.setText("❚❚ Pause"); return; }
        startPart(partIndex);
    }

    private void startPart(int index) {
        if (index >= audioUrls.size()) { partIndex=0; status.setText("Episode finished"); play.setText("▶ Play again"); return; }
        stopPlayer(); partIndex=index;
        try {
            player = new MediaPlayer();
            player.setAudioAttributes(new AudioAttributes.Builder().setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).setUsage(AudioAttributes.USAGE_MEDIA).build());
            player.setWakeMode(this, PowerManager.PARTIAL_WAKE_LOCK);
            player.setDataSource(audioUrls.get(index));
            player.setOnPreparedListener(mp -> { mp.start(); play.setText("❚❚ Pause"); status.setText("Playing • part " + (partIndex+1) + " of " + audioUrls.size()); });
            player.setOnCompletionListener(mp -> startPart(partIndex + 1));
            player.setOnErrorListener((mp,what,extra) -> { status.setText("Audio error on part " + (partIndex+1) + " — tap Play to retry"); return true; });
            status.setText("Loading audio part " + (index+1) + "…"); player.prepareAsync();
        } catch (Exception e) { status.setText("Playback error: " + e.getMessage()); }
    }

    private void seekBy(int delta) {
        if (player == null) return;
        try { int target = Math.max(0, Math.min(player.getDuration(), player.getCurrentPosition()+delta)); player.seekTo(target); } catch(Exception ignored) {}
    }
    private void stopPlayer() { if(player!=null){ try{player.stop();}catch(Exception ignored){} player.release(); player=null; } }
    private String get(String u) throws Exception {
        HttpURLConnection c=(HttpURLConnection)new URL(u).openConnection(); c.setConnectTimeout(12000); c.setReadTimeout(25000); c.setRequestProperty("User-Agent","RobDailyPodcast/2.0");
        int code=c.getResponseCode(); if(code<200||code>=300) throw new Exception("server returned "+code);
        BufferedReader r=new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8)); StringBuilder b=new StringBuilder(); String line; while((line=r.readLine())!=null)b.append(line).append('\n'); r.close(); return b.toString();
    }
    @Override protected void onDestroy() { stopPlayer(); super.onDestroy(); }
}
