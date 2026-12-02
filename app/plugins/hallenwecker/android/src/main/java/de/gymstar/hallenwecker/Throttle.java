package de.gymstar.hallenwecker;

// Höchstens eine Erinnerung pro Ort und Art (Ankunft/Abfahrt) in 30 Minuten, sonst nervt GPS-Zittern am Rand
public final class Throttle {
    public static final long PAUSE_MS = 30 * 60_000L;

    private Throttle() {}

    public static boolean shouldNotify(Long last, long now) {
        return last == null || now - last >= PAUSE_MS;
    }
}
