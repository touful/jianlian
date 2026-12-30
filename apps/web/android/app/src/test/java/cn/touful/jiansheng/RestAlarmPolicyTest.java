package cn.touful.jiansheng;

import org.junit.Test;
import static org.junit.Assert.*;

public class RestAlarmPolicyTest {
    @Test public void adoptOnlyOnFirstAttachWithMatchingOrAbsentToken() {
        assertTrue(RestAlarmPolicy.canAdopt(0, null, "legacy"));
        assertTrue(RestAlarmPolicy.canAdopt(0, "legacy", "legacy"));
        assertFalse(RestAlarmPolicy.canAdopt(0, "", "legacy"));
        assertFalse(RestAlarmPolicy.canAdopt(0, "other", "legacy"));
        assertFalse(RestAlarmPolicy.canAdopt(1, null, "legacy"));
        assertFalse(RestAlarmPolicy.canAdopt(0, null, ""));
    }

    @Test public void staleRevisionOnlyAllowedForOwnerLogoutOrTest() {
        assertTrue(RestAlarmPolicy.accepts(false, true, false, false, 7, 7));
        assertFalse(RestAlarmPolicy.accepts(false, false, false, false, 7, 7));
        assertFalse(RestAlarmPolicy.accepts(false, true, false, true, 6, 7));
        assertFalse(RestAlarmPolicy.accepts(false, true, true, false, 6, 7));
        assertTrue(RestAlarmPolicy.accepts(false, true, true, true, 6, 7));
        assertFalse(RestAlarmPolicy.accepts(false, false, true, true, 6, 7));
        assertTrue(RestAlarmPolicy.accepts(true, false, false, false, 6, 7));
        assertFalse(RestAlarmPolicy.accepts(true, false, true, true, 6, 7));
    }

    @Test public void activeProcessDeliversButColdStartExpiresSilently() {
        assertEquals(RestAlarmPolicy.Recovery.DELIVER, RestAlarmPolicy.recover(20, 20, false));
        assertEquals(RestAlarmPolicy.Recovery.EXPIRE, RestAlarmPolicy.recover(20, 21, true));
        assertEquals(RestAlarmPolicy.Recovery.ARM, RestAlarmPolicy.recover(20, 19, true));
        assertEquals(RestAlarmPolicy.Recovery.ARM, RestAlarmPolicy.recover(20, 19, false));
    }

    @Test public void invalidStateCannotReachStorage() {
        RestAlarmPolicy.validate(1, "", false, 0, 0, 10);
        RestAlarmPolicy.validate(1, "timer", true, 0, 86400000, 10);
        assertThrows(IllegalArgumentException.class, () -> RestAlarmPolicy.validate(1, "", false, 10, 0, 5));
        assertThrows(IllegalArgumentException.class, () -> RestAlarmPolicy.validate(1, "t", true, 1, 0, 10));
        assertThrows(IllegalArgumentException.class, () -> RestAlarmPolicy.validate(1, "t", false, 86400011, 0, 10));
    }
}
