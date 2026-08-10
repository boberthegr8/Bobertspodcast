package com.rob.dailypodcast;

import android.app.Activity;
import android.graphics.Color;
import android.os.Bundle;
import android.speech.tts.TextToSpeech;
import android.speech.tts.UtteranceProgressListener;
import android.view.Gravity;
import android.view.View;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Date;
import java.util.List;
import java.util.Locale;

public class MainActivity extends Activity implements TextToSpeech.OnInitListener {
    private static final String CONFIG_URL = "https://raw.githubusercontent.com/boberthegr8/Bobertspodcast/main/app-config.json";
    private TextToSpeech tts;
    private TextView title, status, transcript;
    private Button play, refresh, back, forward;
    private String script = "";
    private final List<String> chunks = new ArrayList<>();
    private int chunkIndex = 0;
    private boolean speaking = false;
    private String scriptUrl = "";

    @Override public void onCreate(Bundle b) {
        super.onCreate(b);
        buildUi();
        tts = new TextToSpeech(this, this);
        loadConfigAndEpisode();
    }

    private TextView text(String value, int size, int color) {
        TextView v = new TextView(this); v.setText(value); v.setTextSize(size); v.setTextColor(color); return v;
    }
    private Button button(String value) {
        Button b = new Button(this); b.setText(value); b.setTextSize(16); b.setAllCaps(false); return b;
    }
    private void buildUi() {
        ScrollView sc = new ScrollView(this); sc.setBackgroundColor(Color.rgb(11,15,20));
        LinearLayout root = new LinearLayout(this); root.setOrientation(LinearLayout.VERTICAL); root.setPadding(32,48,32,48); root.setGravity(Gravity.CENTER_HORIZONTAL); sc.addView(root);
        TextView brand = text("ROB DAILY", 14, Color.rgb(125,211,252)); root.addView(brand);
        title = text("Morning Drive", 34, Color.WHITE); title.setPadding(0,10,0,4); root.addView(title);
        TextView sub = text("Your personal 40-minute morning podcast", 16, Color.LTGRAY); root.addView(sub);
        status = text("Loading today's episode…", 16, Color.rgb(134,239,172)); status.setPadding(0,28,0,20); root.addView(status);
        play = button("▶ Play today's show"); root.addView(play, new LinearLayout.LayoutParams(-1,-2));
        LinearLayout row = new LinearLayout(this); row.setOrientation(LinearLayout.HORIZONTAL); row.setPadding(0,12,0,4); root.addView(row, new LinearLayout.LayoutParams(-1,-2));
        back = button("↶ Back"); forward = button("Skip ↷");
        row.addView(back, new LinearLayout.LayoutParams(0,-2,1)); row.addView(forward, new LinearLayout.LayoutParams(0,-2,1));
        refresh = button("↻ Refresh today's episode"); root.addView(refresh, new LinearLayout.LayoutParams(-1,-2));
        TextView h = text("Today's transcript", 20, Color.WHITE); h.setPadding(0,28,0,10); root.addView(h);
        transcript = text("", 15, Color.rgb(203,213,225)); transcript.setLineSpacing(0,1.15f); root.addView(transcript);
        play.setOnClickListener(v -> togglePlay()); refresh.setOnClickListener(v -> loadConfigAndEpisode());
        back.setOnClickListener(v -> { if (!chunks.isEmpty()) { tts.stop(); chunkIndex=Math.max(0,chunkIndex-2); speakNext(); } });
        forward.setOnClickListener(v -> { if (!chunks.isEmpty()) { tts.stop(); chunkIndex=Math.min(chunks.size()-1,chunkIndex+2); speakNext(); } });
    }

    @Override public void onInit(int result) {
        if (result == TextToSpeech.SUCCESS) {
            tts.setLanguage(Locale.CANADA); tts.setSpeechRate(1.02f); tts.setPitch(0.98f);
            tts.setOnUtteranceProgressListener(new UtteranceProgressListener() {
                public void onStart(String id) { runOnUiThread(() -> { speaking=true; play.setText("❚❚ Pause"); status.setText("Playing • part " + (chunkIndex+1) + " of " + chunks.size()); }); }
                public void onDone(String id) { runOnUiThread(() -> { chunkIndex++; if (chunkIndex < chunks.size()) speakNext(); else { speaking=false; chunkIndex=0; play.setText("▶ Play again"); status.setText("Episode finished"); } }); }
                public void onError(String id) { runOnUiThread(() -> status.setText("Audio engine error — tap Play to retry")); }
            });
        }
    }

    private void togglePlay() {
        if (script.isEmpty()) { Toast.makeText(this,"Today's show is still loading",Toast.LENGTH_SHORT).show(); return; }
        if (speaking) { tts.stop(); speaking=false; play.setText("▶ Resume"); status.setText("Paused"); }
        else speakNext();
    }
    private void speakNext() {
        if (chunkIndex >= chunks.size()) chunkIndex=0;
        if (tts != null && !chunks.isEmpty()) tts.speak(chunks.get(chunkIndex), TextToSpeech.QUEUE_FLUSH, null, "chunk-"+chunkIndex);
    }

    private void loadConfigAndEpisode() {
        status.setText("Checking for today's episode…");
        new Thread(() -> {
            try {
                JSONObject cfg = new JSONObject(get(CONFIG_URL));
                scriptUrl = cfg.getString("scriptUrl");
                JSONObject ep = new JSONObject(get(scriptUrl));
                if (!ep.optBoolean("available", false)) throw new Exception("Today's script has not been generated yet");
                script = ep.getString("script");
                makeChunks(script);
                String date = ep.optString("date", new SimpleDateFormat("yyyy-MM-dd",Locale.CANADA).format(new Date()));
                runOnUiThread(() -> {
                    title.setText("Morning Drive • " + date);
                    status.setText("Ready • about 40 minutes • " + chunks.size() + " audio parts");
                    transcript.setText(script);
                    play.setText("▶ Play today's show");
                    chunkIndex=0;
                });
            } catch (Exception e) {
                runOnUiThread(() -> status.setText("Not ready yet: " + e.getMessage() + " — tap Refresh"));
            }
        }).start();
    }
    private void makeChunks(String s) {
        chunks.clear(); int max=2800; int pos=0;
        while(pos<s.length()) {
            int end=Math.min(pos+max,s.length());
            if(end<s.length()) { int p=s.lastIndexOf('.',end); if(p>pos+1200) end=p+1; }
            String c=s.substring(pos,end).trim(); if(!c.isEmpty()) chunks.add(c); pos=end;
        }
    }
    private String get(String u) throws Exception {
        HttpURLConnection c=(HttpURLConnection)new URL(u).openConnection(); c.setConnectTimeout(12000); c.setReadTimeout(20000); c.setRequestProperty("User-Agent","RobDailyPodcast/1.0");
        int code=c.getResponseCode(); if(code<200||code>=300) throw new Exception("server returned " + code);
        BufferedReader r=new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8)); StringBuilder b=new StringBuilder(); String line; while((line=r.readLine())!=null)b.append(line).append('\n'); r.close(); return b.toString();
    }
    @Override protected void onDestroy() { if(tts!=null){tts.stop();tts.shutdown();} super.onDestroy(); }
}
