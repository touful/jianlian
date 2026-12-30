package cn.touful.jiansheng;

/** 无平台依赖的计时规则。调用者在 RestAlarm 类锁内读取、判断并提交。 */
final class RestAlarmPolicy {
    private RestAlarmPolicy() {}
    private static final long DAY_MS = 86400000L;
    private static final int TOKEN_LIMIT = 100;

    static boolean canAdopt(long previousOwner, String saved, String legacy) {
        return previousOwner == 0 && !legacy.isEmpty() && legacy.length() <= TOKEN_LIMIT
            && (saved == null || saved.equals(legacy));
    }

    static void validate(long owner, String token, boolean paused, long deadline, long remaining, long now) {
        if (owner <= 0 || token.length() > TOKEN_LIMIT || deadline < 0 || deadline > now + DAY_MS
            || remaining < 0 || remaining > DAY_MS || (token.isEmpty() && (deadline != 0 || paused))
            || (paused && deadline != 0)) throw new IllegalArgumentException("无效的休息提醒状态");
    }

    static boolean accepts(boolean test, boolean owned, boolean cancel, boolean clearOwner, long expected, long revision) {
        if (test) return owned || !cancel;
        return owned && ((cancel && clearOwner) || expected == revision);
    }

    enum Recovery { ARM, DELIVER, EXPIRE }
    static Recovery recover(long deadline, long now, boolean coldStart) {
        if (deadline > now) return Recovery.ARM;
        return coldStart ? Recovery.EXPIRE : Recovery.DELIVER;
    }
}
