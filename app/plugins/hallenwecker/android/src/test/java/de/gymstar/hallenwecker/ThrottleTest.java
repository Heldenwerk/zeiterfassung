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
}
