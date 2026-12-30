package cn.touful.jiansheng;

import org.junit.Test;
import static org.junit.Assert.*;

public class TrainingStorageGuardTest {
    @Test public void failedCommitNeverMakesRecoveryTrustDirtyMemory() {
        TrainingStorageGuard guard = new TrainingStorageGuard();
        String[] memory = { "old" }, disk = { "old" };
        try { guard.write(() -> { memory[0] = "pending"; return false; }); fail(); }
        catch (IllegalStateException expected) { }
        try { guard.read(() -> memory[0], () -> false); fail(); }
        catch (IllegalStateException expected) { }
        assertEquals("old", disk[0]);
        assertEquals("pending", guard.read(() -> memory[0], () -> { disk[0] = memory[0]; return true; }));
        assertEquals("pending", disk[0]);
    }
    @Test public void exceptionAlsoRequiresRecommitAndNormalReadDoesNotWrite() {
        TrainingStorageGuard guard = new TrainingStorageGuard();
        assertEquals("old", guard.read(() -> "old", () -> { fail(); return false; }));
        try { guard.write(() -> { throw new IllegalStateException("disk"); }); fail(); }
        catch (IllegalStateException expected) { }
        int[] writes = { 0 };
        assertEquals("pending", guard.read(() -> "pending", () -> { writes[0]++; return true; }));
        guard.read(() -> "pending", () -> { fail(); return false; });
        assertEquals(1, writes[0]);
    }
}
