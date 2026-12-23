package app.baytna.life;

import java.net.URI;
import java.util.Locale;

/** The one network origin the WebView may reach: the Tasky sync service paired over the user's tailnet. */
final class SyncOrigin {
    private SyncOrigin() {}

    /** Returns the canonical origin ("https://host" or "https://host:port") of a tailnet HTTPS URL, or null. */
    static String normalize(String text) {
        if (text == null) return null;
        try {
            URI uri = new URI(text.trim());
            String path = uri.getRawPath();
            if (uri.getRawUserInfo() != null || uri.getRawQuery() != null || uri.getRawFragment() != null
                    || (path != null && !path.isEmpty() && !path.equals("/"))) return null;
            return origin(uri.getScheme(), uri.getHost(), uri.getPort(), null);
        } catch (Exception invalid) {
            return null;
        }
    }

    static String origin(String scheme, String host, int port, String userInfo) {
        if (!"https".equalsIgnoreCase(scheme) || host == null || userInfo != null || port < -1 || port > 65535) return null;
        String name = host.toLowerCase(Locale.ROOT);
        if (!name.endsWith(".ts.net") || name.length() <= ".ts.net".length() || !name.matches("[a-z0-9.-]+")
                || name.startsWith(".") || name.contains("..")) return null;
        return "https://" + name + (port == -1 || port == 443 ? "" : ":" + port);
    }

    /** True only when the request goes to exactly the registered sync origin. */
    static boolean allows(String registered, String scheme, String host, int port, String userInfo) {
        if (registered == null) return false;
        String requested = origin(scheme, host, port, userInfo);
        return requested != null && requested.equals(registered);
    }
}
