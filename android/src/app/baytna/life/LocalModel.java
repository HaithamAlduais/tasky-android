package app.baytna.life;

import android.content.Context;
import android.net.ConnectivityManager;
import android.os.PowerManager;

import com.google.ai.edge.litertlm.Backend;
import com.google.ai.edge.litertlm.Content;
import com.google.ai.edge.litertlm.Contents;
import com.google.ai.edge.litertlm.Conversation;
import com.google.ai.edge.litertlm.ConversationConfig;
import com.google.ai.edge.litertlm.Engine;
import com.google.ai.edge.litertlm.EngineConfig;
import com.google.ai.edge.litertlm.Message;
import com.google.ai.edge.litertlm.OpenApiTool;
import com.google.ai.edge.litertlm.SamplerConfig;
import com.google.ai.edge.litertlm.ToolCall;
import com.google.ai.edge.litertlm.ToolKt;
import com.google.ai.edge.litertlm.ToolProvider;
import com.google.gson.Gson;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Tasky's built-in model on the phone: Gemma 4 E4B run by LiteRT-LM.
 * The model file (3.66 GB) is downloaded once, on the owner's press, and checked against its SHA-256.
 * Requests come from the web app as OpenAI-style {messages, tools}; the reply is {content, toolCalls}.
 * Tools are never run here: the web app runs them (with its approval rules) and sends the results back.
 * One process-wide instance, so a download or a loaded model outlives the activity.
 */
final class LocalModel {
    interface Events { void dispatch(String name, JSONObject detail); }

    static final String FILE = "gemma-4-E4B-it.litertlm";
    static final String URL_ADDRESS = "https://huggingface.co/litert-community/gemma-4-E4B-it-litert-lm/resolve/main/" + FILE;
    static final long SIZE = 3659530240L;
    static final String SHA256 = "0b2a8980ce155fd97673d8e820b4d29d9c7d99b8fa6806f425d969b145bd52e0";

    private static LocalModel instance;
    static synchronized LocalModel get(Context context) {
        if (instance == null) instance = new LocalModel(context.getApplicationContext());
        return instance;
    }

    private final Context context;
    private final ExecutorService downloads = Executors.newSingleThreadExecutor();
    private final ExecutorService inference = Executors.newSingleThreadExecutor();
    private final Gson gson = new Gson();
    private volatile Events events;
    private volatile String state;      // missing | downloading | checking | ready | error
    private volatile String problem = "";
    private volatile long received;
    private volatile boolean cancelDownload;

    private Engine engine;
    private String backendName = "";
    private Conversation conversation;
    private String conversationKey = "";
    private List<String> consumed = Collections.emptyList();
    private volatile Conversation running;

    private LocalModel(Context context) {
        this.context = context;
        state = model().isFile() ? "ready" : "missing";
        received = part().isFile() ? part().length() : 0;
    }

    void attach(Events events) { this.events = events; }
    void detach(Events events) { if (this.events == events) this.events = null; }

    private File folder() { File dir = new File(context.getFilesDir(), "models"); dir.mkdirs(); return dir; }
    private File model() { return new File(folder(), FILE); }
    private File part() { return new File(folder(), FILE + ".part"); }

    synchronized String status() {
        JSONObject json = new JSONObject();
        try {
            json.put("state", state).put("received", received).put("total", SIZE).put("problem", problem)
                .put("backend", backendName).put("loaded", engine != null)
                .put("freeBytes", folder().getUsableSpace()).put("metered", metered());
        } catch (JSONException ignored) { }
        return json.toString();
    }

    private boolean metered() {
        ConnectivityManager network = (ConnectivityManager) context.getSystemService(Context.CONNECTIVITY_SERVICE);
        return network != null && network.isActiveNetworkMetered();
    }

    private void emit(String name, JSONObject detail) {
        Events target = events;
        if (target != null) target.dispatch(name, detail);
    }

    private void emitStatus() {
        try { emit("tasky-model-status", new JSONObject(status())); } catch (JSONException ignored) { }
    }

    /** Starts (or resumes) the one-time download. allowMetered: the owner agreed to use mobile data. */
    synchronized boolean download(boolean allowMetered) {
        if (state.equals("downloading") || state.equals("checking") || state.equals("ready")) return false;
        if (!allowMetered && metered()) { problem = "metered"; emitStatus(); return false; }
        long need = SIZE - (part().isFile() ? part().length() : 0) + 64L * 1024 * 1024;
        if (folder().getUsableSpace() < need) { state = "error"; problem = "space"; emitStatus(); return false; }
        state = "downloading";
        problem = "";
        cancelDownload = false;
        downloads.execute(this::fetch);
        emitStatus();
        return true;
    }

    void cancelDownload() { cancelDownload = true; }

    synchronized boolean delete() {
        if (state.equals("downloading") || state.equals("checking")) return false;
        closeEngine();
        boolean gone = (!model().exists() || model().delete()) && (!part().exists() || part().delete());
        received = 0;
        state = "missing";
        problem = "";
        emitStatus();
        return gone;
    }

    private void fetch() {
        PowerManager power = (PowerManager) context.getSystemService(Context.POWER_SERVICE);
        PowerManager.WakeLock lock = power.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "tasky:model-download");
        lock.acquire(3L * 60 * 60 * 1000);
        HttpURLConnection connection = null;
        try {
            File part = part();
            long start = part.isFile() ? part.length() : 0;
            if (start < SIZE) {
                connection = (HttpURLConnection) new URL(URL_ADDRESS).openConnection();
                connection.setConnectTimeout(20000);
                connection.setReadTimeout(60000);
                connection.setInstanceFollowRedirects(true);
                if (start > 0) connection.setRequestProperty("Range", "bytes=" + start + "-");
                int code = connection.getResponseCode();
                if (code == 200) start = 0;
                else if (code != 206) throw new IOException("http " + code);
                received = start;
                long lastEvent = 0;
                try (InputStream in = connection.getInputStream(); OutputStream out = new FileOutputStream(part, start > 0)) {
                    byte[] buffer = new byte[1 << 16];
                    int read;
                    while ((read = in.read(buffer)) != -1) {
                        if (cancelDownload) throw new InterruptedException();
                        out.write(buffer, 0, read);
                        received += read;
                        long now = System.currentTimeMillis();
                        if (now - lastEvent > 700) { lastEvent = now; emitStatus(); }
                    }
                }
            }
            if (part.length() != SIZE) throw new IOException("size " + part.length());
            state = "checking";
            emitStatus();
            if (!SHA256.equals(sha256(part))) {
                part.delete();
                received = 0;
                throw new IOException("checksum");
            }
            if (!part.renameTo(model())) throw new IOException("rename");
            synchronized (this) { state = "ready"; problem = ""; }
        } catch (InterruptedException cancelled) {
            synchronized (this) { state = "missing"; problem = "cancelled"; }
        } catch (Exception error) {
            synchronized (this) { state = "error"; problem = error.getMessage() == null ? "network" : error.getMessage(); }
        } finally {
            if (connection != null) connection.disconnect();
            if (lock.isHeld()) lock.release();
            emitStatus();
        }
    }

    private static String sha256(File file) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = new FileInputStream(file)) {
            byte[] buffer = new byte[1 << 20];
            int read;
            while ((read = in.read(buffer)) != -1) digest.update(buffer, 0, read);
        }
        StringBuilder hex = new StringBuilder();
        for (byte value : digest.digest()) hex.append(String.format("%02x", value));
        return hex.toString();
    }

    /** Answers one request on the inference thread; the reply arrives as a «tasky-agent-reply» event with the same id. */
    void request(String id, String payload) {
        inference.execute(() -> {
            JSONObject reply = new JSONObject();
            try {
                reply.put("id", id);
                reply.put("ok", true).put("result", complete(new JSONObject(payload)));
            } catch (Throwable error) {
                try { reply.put("ok", false).put("message", String.valueOf(error.getMessage())); } catch (JSONException ignored) { }
                synchronized (this) { closeConversation(); }
            }
            emit("tasky-agent-reply", reply);
        });
    }

    void cancel() {
        Conversation current = running;
        if (current != null) try { current.cancelProcess(); } catch (Throwable ignored) { }
    }

    private synchronized void ensureEngine() {
        if (engine != null) return;
        if (!state.equals("ready")) throw new IllegalStateException("النموذج غير منزّل بعد.");
        String path = model().getAbsolutePath();
        String cache = context.getCacheDir().getAbsolutePath();
        try {
            Engine gpu = new Engine(new EngineConfig(path, new Backend.GPU(), null, null, 12288, null, cache));
            gpu.initialize();
            engine = gpu;
            backendName = "gpu";
        } catch (Throwable gpuProblem) {
            Engine cpu = new Engine(new EngineConfig(path, new Backend.CPU(), null, null, 12288, null, cache));
            cpu.initialize();
            engine = cpu;
            backendName = "cpu";
        }
    }

    private void closeConversation() {
        if (conversation != null) try { conversation.close(); } catch (Throwable ignored) { }
        conversation = null;
        conversationKey = "";
        consumed = Collections.emptyList();
    }

    private synchronized void closeEngine() {
        closeConversation();
        if (engine != null) try { engine.close(); } catch (Throwable ignored) { }
        engine = null;
        backendName = "";
    }

    /**
     * The web app sends the whole conversation every time. The engine keeps its own state (and cache), so when the new
     * request only adds to what it already holds, only the added messages are sent; anything else starts it afresh.
     */
    private JSONObject complete(JSONObject request) throws Exception {
        ensureEngine();
        JSONArray messages = request.getJSONArray("messages");
        JSONArray tools = request.optJSONArray("tools");
        String system = "";
        List<JSONObject> rest = new ArrayList<>();
        for (int i = 0; i < messages.length(); i++) {
            JSONObject message = messages.getJSONObject(i);
            if (message.optString("role").equals("system")) system = message.optString("content");
            else rest.add(message);
        }
        if (rest.isEmpty()) throw new IllegalArgumentException("no messages");
        String key = system + "\u0000" + (tools == null ? "" : tools.toString());
        List<String> seen = new ArrayList<>();
        for (JSONObject message : rest) seen.add(signature(message));

        int known = 0;
        synchronized (this) {
            boolean extends_ = conversation != null && key.equals(conversationKey) && consumed.size() < seen.size()
                && seen.subList(0, consumed.size()).equals(consumed);
            if (extends_) known = consumed.size();
            else {
                closeConversation();
                // Everything up to the newest user or tool messages becomes the conversation's history.
                int first = rest.size();
                while (first > 0 && !rest.get(first - 1).optString("role").equals("assistant")) first--;
                if (first == 0) first = rest.size() - 1;
                List<Message> history = new ArrayList<>();
                for (Message message : toMessages(rest.subList(0, first))) history.add(message);
                conversation = engine.createConversation(new ConversationConfig(
                    system.isEmpty() ? null : Contents.Companion.of(system), history, providers(tools),
                    new SamplerConfig(40, 0.95, request.optDouble("temperature", 0.2), 0), false, null,
                    Collections.<String, Object>emptyMap(), null, false, 2048, null, false, null, null, null));
                conversationKey = key;
                known = first;
            }
        }

        List<Message> fresh = toMessages(rest.subList(known, rest.size()));
        Message answer = null;
        running = conversation;
        try {
            for (Message message : fresh) answer = conversation.sendMessage(message, Collections.<String, Object>emptyMap(),
                null, null, null, null, null, null, null);
        } finally {
            running = null;
        }

        JSONObject result = new JSONObject();
        StringBuilder text = new StringBuilder();
        for (Content part : answer.getContents().getContents()) if (part instanceof Content.Text) text.append(((Content.Text) part).getText());
        result.put("content", text.toString());
        JSONArray calls = new JSONArray();
        JSONArray assistantCalls = new JSONArray();
        int index = 0;
        for (ToolCall call : answer.getToolCalls()) {
            String arguments = gson.toJson(call.getArguments());
            String callId = "call-" + System.nanoTime() + "-" + index++;
            calls.put(new JSONObject().put("id", callId).put("name", call.getName()).put("arguments", arguments));
            assistantCalls.put(new JSONObject().put("id", callId).put("type", "function")
                .put("function", new JSONObject().put("name", call.getName()).put("arguments", arguments)));
        }
        result.put("toolCalls", calls);
        // What the conversation now holds, as the web app will send it back next time.
        JSONObject assistant = new JSONObject().put("role", "assistant").put("content", text.toString());
        if (assistantCalls.length() > 0) assistant.put("tool_calls", assistantCalls);
        result.put("assistant", assistant);
        synchronized (this) {
            List<String> now = new ArrayList<>(seen);
            now.add(signature(assistant));
            consumed = now;
        }
        return result;
    }

    /** What identifies a message for «is this the same conversation, continued?»: the model's own turns count as equal. */
    private static String signature(JSONObject message) {
        String role = message.optString("role");
        return role.equals("assistant") ? "assistant" : role + "\u0000" + message.optString("content");
    }

    /** OpenAI-style messages → LiteRT-LM messages; consecutive tool results become one tool message. */
    private List<Message> toMessages(List<JSONObject> source) throws JSONException {
        List<Message> out = new ArrayList<>();
        List<Content> toolResults = new ArrayList<>();
        for (JSONObject message : source) {
            String role = message.optString("role");
            if (!role.equals("tool") && !toolResults.isEmpty()) {
                out.add(Message.Companion.tool(Contents.Companion.of(new ArrayList<>(toolResults))));
                toolResults.clear();
            }
            String content = message.isNull("content") ? "" : message.optString("content");
            if (role.equals("tool")) {
                toolResults.add(new Content.ToolResponse(message.optString("name", "tool"), content));
            } else if (role.equals("assistant")) {
                List<ToolCall> calls = new ArrayList<>();
                JSONArray raw = message.optJSONArray("tool_calls");
                if (raw != null) for (int i = 0; i < raw.length(); i++) {
                    JSONObject function = raw.getJSONObject(i).getJSONObject("function");
                    @SuppressWarnings("unchecked")
                    Map<String, Object> arguments = gson.fromJson(function.optString("arguments", "{}"), Map.class);
                    calls.add(new ToolCall(function.getString("name"), arguments));
                }
                out.add(Message.Companion.model(Contents.Companion.of(content), calls, Collections.<String, String>emptyMap()));
            } else {
                out.add(Message.Companion.user(content));
            }
        }
        if (!toolResults.isEmpty()) out.add(Message.Companion.tool(Contents.Companion.of(toolResults)));
        return out;
    }

    private static List<ToolProvider> providers(JSONArray tools) throws JSONException {
        List<ToolProvider> out = new ArrayList<>();
        if (tools == null) return out;
        for (int i = 0; i < tools.length(); i++) {
            final String description = tools.getJSONObject(i).getJSONObject("function").toString();
            out.add(ToolKt.tool(new OpenApiTool() {
                @Override public String getToolDescriptionJsonString() { return description; }
                @Override public String execute(String parameters) { return "{\"error\":\"run by the app\"}"; }
            }));
        }
        return out;
    }
}
