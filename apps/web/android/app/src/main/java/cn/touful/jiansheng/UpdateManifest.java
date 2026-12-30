package cn.touful.jiansheng;

import java.io.IOException;
import java.util.Map;
import java.util.regex.Pattern;

/** 独立于 Android 桥的字段约束和 JSON 词法校验。 */
final class UpdateManifest {
    static final int MANIFEST_LIMIT = 16 * 1024;
    static final long APK_LIMIT = 50L * 1024 * 1024;
    private static final Pattern INTEGER_LITERAL = Pattern.compile("[1-9][0-9]*");
    private static final Pattern FILE_NAME = Pattern.compile("jiansheng-[A-Za-z0-9.-]+\\.apk");
    // 严格 SemVer；当前已安装的旧版 versionName 不参与语义版本比较。
    private static final Pattern SEMVER = Pattern.compile(
        "(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)\\.(0|[1-9][0-9]*)" +
        "(?:-(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*)" +
        "(?:\\.(?:0|[1-9][0-9]*|[0-9]*[A-Za-z-][0-9A-Za-z-]*))*)?" +
        "(?:\\+[0-9A-Za-z-]+(?:\\.[0-9A-Za-z-]+)*)?"
    );

    final String versionName;
    final int versionCode;
    final String fileName;
    final String sha256;
    final long size;
    final String notes;

    // Android JsonReader 的 strict 模式仍允许某些非法转义/控制字符/分号/BOM。
    // 先做有界、非递归的词法检查；结构、字段、类型仍由 JsonReader 校验。
    static void validateJsonLexemes(String source) throws IOException {
        require(source.length() <= MANIFEST_LIMIT, "更新清单超过 16KB 限制");
        boolean quoted = false;
        for (int i = 0; i < source.length(); i++) {
            char c = source.charAt(i);
            if (!quoted) {
                if (c == '"') quoted = true;
                else require("{}[],:0123456789.-+eEtruefalsn \t\r\n".indexOf(c) >= 0,
                    "更新清单包含非法 JSON 字符");
            } else if (c == '"') {
                quoted = false;
            } else {
                require(c >= 0x20, "更新清单字符串含未转义控制字符");
                if (c == '\\') {
                    require(++i < source.length(), "更新清单字符串转义不完整");
                    char escape = source.charAt(i);
                    if (escape == 'u') {
                        require(i + 4 < source.length(), "更新清单 Unicode 转义不完整");
                        for (int j = 0; j < 4; j++) {
                            char hex = source.charAt(++i);
                            require((hex >= '0' && hex <= '9') || (hex >= 'a' && hex <= 'f')
                                || (hex >= 'A' && hex <= 'F'), "更新清单 Unicode 转义不合法");
                        }
                    } else {
                        require("\"\\/bfnrt".indexOf(escape) >= 0, "更新清单字符串转义不合法");
                    }
                }
            }
        }
        require(!quoted, "更新清单字符串未闭合");
    }

    UpdateManifest(Map<String, String> json) throws IOException {
        require(json.size() == 6 && json.get("versionName") != null && json.get("fileName") != null
            && json.get("notes") != null && json.get("sha256") != null, "更新清单缺少必要字段");
        versionName = json.get("versionName");
        require(SEMVER.matcher(versionName).matches(), "更新清单 versionName 必须是有效 SemVer（如 1.4.0）");
        versionCode = (int) positiveInteger(json, "versionCode", Integer.MAX_VALUE);
        fileName = json.get("fileName");
        require(FILE_NAME.matcher(fileName).matches(), "更新清单安装包文件名不合法");
        sha256 = json.get("sha256");
        require(sha256.matches("[A-Fa-f0-9]{64}"), "更新清单 SHA-256 不合法");
        size = positiveInteger(json, "size", APK_LIMIT);
        notes = json.get("notes");
        require(notes.length() <= 2000, "更新说明超过 2000 字符限制");
    }

    private static long positiveInteger(Map<String, String> json, String key, long maximum) throws IOException {
        try {
            String literal = json.get(key);
            require(literal != null && INTEGER_LITERAL.matcher(literal).matches(), "更新清单字段 " + key + " 必须是正整数字面量，不允许小数或指数");
            long number = Long.parseLong(literal);
            require(number > 0 && number <= maximum, "更新清单字段 " + key + " 超出允许范围");
            return number;
        } catch (NumberFormatException e) {
            throw new IOException("更新清单字段 " + key + " 超出允许范围", e);
        }
    }

    static void require(boolean condition, String message) throws IOException {
        if (!condition) throw new IOException(message);
    }
}
