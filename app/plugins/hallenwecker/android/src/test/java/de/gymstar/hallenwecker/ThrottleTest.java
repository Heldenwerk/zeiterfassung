package de.gymstar.hallenwecker;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

// Höchstens eine Erinnerung pro Ort und Art in 30 Minuten
public class ThrottleTest {
    private final long t = 1_764_000_000_000L;

    @Test public void ersteErinnerungKommt() { assertTrue(Throttle.shouldNotify(null, t)); }
    @Test public void nach29MinutenNicht() { assertFalse(Throttle.shouldNotify(t, t + 29 * 60_000L)); }
    @Test public void nach30MinutenWieder() { assertTrue(Throttle.shouldNotify(t, t + 30 * 60_000L)); }

    // Einstempeln nur 5:00 bis 8:59, Feierabend nur 14:00 bis 21:59 (Minuten seit Mitternacht)
    private static int m(int h, int min) { return h * 60 + min; }
    @Test public void ankunftMorgens() {
        assertFalse(Throttle.inWindow("arrive", m(4, 59)));
        assertTrue(Throttle.inWindow("arrive", m(5, 0)));
        assertTrue(Throttle.inWindow("arrive", m(8, 59)));
        assertFalse(Throttle.inWindow("arrive", m(9, 0)));
        assertFalse(Throttle.inWindow("arrive", m(15, 0)));
    }
    @Test public void abfahrtNachmittags() {
        assertFalse(Throttle.inWindow("leave", m(13, 59)));
        assertTrue(Throttle.inWindow("leave", m(14, 0)));
        assertTrue(Throttle.inWindow("leave", m(21, 59)));
        assertFalse(Throttle.inWindow("leave", m(22, 0)));
        assertFalse(Throttle.inWindow("leave", m(7, 0)));
    }
}
