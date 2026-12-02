package de.gymstar.hallenwecker;

// Höchstens eine Erinnerung pro Ort und Art (Ankunft/Abfahrt) in 30 Minuten, sonst nervt GPS-Zittern am Rand
public final class Throttle {
    public static final long PAUSE_MS = 30 * 60_000L;

    private Throttle() {}

    public static boolean shouldNotify(Long last, long now) {
        return last == null || now - last >= PAUSE_MS;
    }

    // Einstempeln nur morgens (5:00 bis 8:59), Feierabend nur 14:00 bis 21:59: tagsüber fährt man eingestempelt zur Baustelle
    public static boolean inWindow(String kind, int minuteOfDay) {
        if ("arrive".equals(kind)) return minuteOfDay >= 5 * 60 && minuteOfDay < 9 * 60;
        return minuteOfDay >= 14 * 60 && minuteOfDay < 22 * 60;
    }

    static int minuteNow() {
        java.util.Calendar c = java.util.Calendar.getInstance();
        return c.get(java.util.Calendar.HOUR_OF_DAY) * 60 + c.get(java.util.Calendar.MINUTE);
    }
}
