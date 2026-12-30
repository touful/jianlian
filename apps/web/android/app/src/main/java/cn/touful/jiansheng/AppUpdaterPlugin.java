package cn.touful.jiansheng;

import android.content.ClipData;
import android.content.Intent;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.provider.Settings;
import android.util.JsonReader;
import android.util.JsonToken;

import androidx.core.content.FileProvider;
import androidx.lifecycle.Lifecycle;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.StringReader;
import java.net.URL;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.CodeSigner;
import java.util.Arrays;
import java.util.Collections;
import java.util.Enumeration;
import java.util.HashMap;
import java.util.Map;
import java.util.Locale;
import java.util.jar.JarEntry;
import java.util.jar.JarFile;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicBoolean;

import javax.net.ssl.HttpsURLConnection;

import static cn.touful.jiansheng.UpdateManifest.MANIFEST_LIMIT;
import static cn.touful.jiansheng.UpdateManifest.APK_LIMIT;
import static cn.touful.jiansheng.UpdateManifest.require;
import static cn.touful.jiansheng.ApkArchive.ENTRY_LIMIT;
import static cn.touful.jiansheng.ApkArchive.EXPANDED_LIMIT;

@CapacitorPlugin(name = "AppUpdater")
public class AppUpdaterPlugin extends Plugin {
    private String downloads() throws IOException {
        String origin = getConfig().getString("updateOrigin", "");
        require(!origin.isEmpty() && origin.equals(getConfig().getString("apiOrigin")), "此构建未启用应用更新");
        URL api = new URL(origin);
        require("https".equals(api.getProtocol()) && !api.getHost().isEmpty() && api.getUserInfo() == null
            && api.getFile().isEmpty() && api.getRef() == null, "更新服务地址无效");
        return origin + "/downloads/";
    }
    private static final long DOWNLOAD_TIMEOUT = 3 * 60 * 1000L;
    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    // 跨插件实例共享；Activity 重建不能让新实例清理旧任务仍在使用的临时包。
    private static final AtomicBoolean busy = new AtomicBoolean(false);
    private final AtomicBoolean destroyed = new AtomicBoolean(false);
    private final Set<PluginCall> pending = Collections.newSetFromMap(new ConcurrentHashMap<PluginCall, Boolean>());
    private volatile HttpsURLConnection activeConnection;

    @PluginMethod
    public void getInfo(PluginCall call) {
        try {
            PackageInfo info = currentPackage(0);
            call.resolve(new JSObject().put("versionName", info.versionName).put("versionCode", versionCode(info)));
        } catch (Exception e) {
            call.reject("无法读取当前应用版本", e);
        }
    }

    @PluginMethod
    public void check(PluginCall call) {
        // 两个耗时 API 在入队前共享同一把锁，不能用单线程 executor 代替背压。
        if (!busy.compareAndSet(false, true)) {
            call.reject("正在检查或准备更新，请稍后重试");
            return;
        }
        submit(call, false, () -> {
            UpdateManifest release = fetchRelease();
            PackageInfo current = currentPackage(0);
            resolve(call, new JSObject()
                .put("available", release.versionCode > versionCode(current))
                .put("currentVersion", current.versionName)
                .put("currentCode", versionCode(current))
                .put("release", toJson(release)));
        });
    }

    @PluginMethod
    public void install(PluginCall call) {
        if (!busy.compareAndSet(false, true)) {
            call.reject("正在准备更新，请勿重复点击");
            return;
        }
        submit(call, true, () -> {
            if (!canInstall()) {
                resolve(call, new JSObject().put("status", "permission-required"));
                busy.set(false);
                return;
            }
            // 不依赖 JS 参数或上次检查结果；每次安装重新读取固定地址。
            UpdateManifest release = fetchRelease();
            require(release.versionCode > versionCode(currentPackage(0)), "当前已是此版本或更高版本，无需安装");
            File apk = downloadAndVerify(release);
            require(main.post(() -> {
                try {
                    require(!destroyed.get(), "更新任务已取消");
                    if (!canInstall()) {
                        resolve(call, new JSObject().put("status", "permission-required"));
                        return;
                    }
                    require(getActivity() != null && !getActivity().isFinishing()
                        && getActivity().getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.RESUMED),
                        "请回到应用前台后重新点击安装");
                    Uri uri = FileProvider.getUriForFile(getContext(), getContext().getPackageName() + ".fileprovider", apk);
                    Intent intent = new Intent(Intent.ACTION_VIEW)
                        .setDataAndType(uri, "application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    intent.setClipData(ClipData.newRawUri("应用更新", uri));
                    getActivity().startActivity(intent);
                    resolve(call, new JSObject().put("status", "installer-opened"));
                } catch (Exception e) {
                    reject(call, "无法打开系统安装器：" + message(e), e);
                } finally {
                    busy.set(false);
                }
            }), "无法调度系统安装器，请重新打开页面后重试");
        });
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        main.post(() -> {
            try {
                require(!destroyed.get() && getActivity() != null && !getActivity().isFinishing(), "当前页面已关闭");
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    getActivity().startActivity(new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                        Uri.parse("package:" + getContext().getPackageName())));
                }
                call.resolve();
            } catch (Exception e) {
                call.reject("无法打开安装权限设置：" + message(e), e);
            }
        });
    }

    private boolean canInstall() {
        return Build.VERSION.SDK_INT < Build.VERSION_CODES.O || getContext().getPackageManager().canRequestPackageInstalls();
    }

    private void submit(PluginCall call, boolean installation, Task task) {
        pending.add(call);
        try {
            if (destroyed.get()) throw new RejectedExecutionException();
            executor.execute(() -> {
                boolean completed = false;
                try {
                    require(!destroyed.get(), "更新任务已取消");
                    task.run();
                    completed = true;
                } catch (Exception e) {
                    reject(call, (installation ? "安装更新失败：" : "检查更新失败：") + message(e), e);
                } finally {
                    // 安装成功提交到主线程后，由安装器回调释放；其他路径恰好释放一次。
                    if (!installation || !completed) busy.set(false);
                }
            });
        } catch (RejectedExecutionException e) {
            try {
                reject(call, "更新服务已关闭，请重新打开页面后重试", e);
            } finally {
                busy.set(false);
            }
        }
    }

    private void resolve(PluginCall call, JSObject result) {
        if (pending.remove(call)) {
            if (destroyed.get()) call.reject("更新任务已取消");
            else call.resolve(result);
        }
    }

    private void reject(PluginCall call, String message, Exception e) {
        if (pending.remove(call)) call.reject(message, e);
    }

    private UpdateManifest fetchRelease() throws Exception {
        long deadline = SystemClock.elapsedRealtime() + 40_000L;
        HttpsURLConnection connection = open(downloads() + "android-latest.json", deadline);
        try {
            require(contentLength(connection) <= MANIFEST_LIMIT, "更新清单超过 16KB 限制");
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            try (InputStream input = connection.getInputStream()) {
                byte[] buffer = new byte[4096];
                int count;
                while ((count = read(input, buffer, connection, deadline)) != -1) {
                    require(bytes.size() + count <= MANIFEST_LIMIT, "更新清单超过 16KB 限制");
                    bytes.write(buffer, 0, count);
                }
            }
            String source = StandardCharsets.UTF_8.newDecoder()
                .onMalformedInput(CodingErrorAction.REPORT)
                .onUnmappableCharacter(CodingErrorAction.REPORT)
                .decode(ByteBuffer.wrap(bytes.toByteArray())).toString();
            return parseManifest(source);
        } finally {
            close(connection);
        }
    }

    private File downloadAndVerify(UpdateManifest release) throws Exception {
        // 先规范化系统提供的根目录，兼容 /data/data 等合法的祖先目录别名。
        File directory = new File(getContext().getCacheDir(), "apk-updates").getCanonicalFile();
        require(directory.isDirectory() || directory.mkdirs(), "无法创建更新缓存目录");
        UpdateCache.prepare(directory, release.size, destroyed);
        File temporary = File.createTempFile("download-", ".apk", directory);
        try {
            long deadline = SystemClock.elapsedRealtime() + DOWNLOAD_TIMEOUT;
            HttpsURLConnection connection = open(downloads() + release.fileName, deadline);
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            long total = 0;
            try {
                long declared = contentLength(connection);
                require(declared == -1 || declared == release.size, "下载响应长度与更新清单不一致");
                try (InputStream input = connection.getInputStream(); FileOutputStream output = new FileOutputStream(temporary)) {
                    byte[] buffer = new byte[32 * 1024];
                    int count;
                    while ((count = read(input, buffer, connection, deadline)) != -1) {
                        total += count;
                        require(total <= release.size && total <= APK_LIMIT, "安装包超出允许大小");
                        digest.update(buffer, 0, count);
                        output.write(buffer, 0, count);
                    }
                    output.getFD().sync();
                }
                remaining(deadline);
                require(total == release.size, "安装包下载不完整，长度与更新清单不一致");
                require(hex(digest.digest()).equalsIgnoreCase(release.sha256), "安装包 SHA-256 校验失败");
            } finally {
                close(connection);
            }
            verifyPackage(temporary, release);
            require(!destroyed.get(), "更新任务已取消");
            // 唯一命名且不替换旧文件：即使同一版本再次下载，也不触碰安装器正在读取的包。
            // 重置保留期起点；近期已校验包只允许系统回收，不由本插件主动删除。
            require(temporary.setLastModified(System.currentTimeMillis()), "无法设置更新缓存保留时间");
            File verified = new File(directory, "verified-" + release.sha256.toLowerCase(Locale.ROOT)
                + "-" + temporary.getName());
            require(!verified.exists(), "更新缓存文件名冲突，请重试");
            require(temporary.renameTo(verified), "无法保存已校验安装包");
            return verified;
        } finally {
            if (temporary.exists() && !temporary.delete()) {
                android.util.Log.w("AppUpdater", "无法清理未完成下载的临时缓存");
            }
        }
    }

    @SuppressWarnings("deprecation")
    private void verifyPackage(File apk, UpdateManifest release) throws Exception {
        long deadline = SystemClock.elapsedRealtime() + DOWNLOAD_TIMEOUT;
        // 必须先限制展开成本，再让平台解析器或 Jar 验签器读取不可信元数据。
        ApkArchive.preflight(apk, () -> remaining(deadline));
        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            ? PackageManager.GET_SIGNING_CERTIFICATES : PackageManager.GET_SIGNATURES;
        PackageInfo candidate = getContext().getPackageManager().getPackageArchiveInfo(apk.getAbsolutePath(), flags);
        remaining(deadline);
        require(candidate != null, "无法解析安装包或安装包签名无效");
        PackageInfo current = currentPackage(flags);
        require(getContext().getPackageName().equals(candidate.packageName), "安装包包名不匹配");
        require(versionCode(candidate) == release.versionCode && versionCode(candidate) > versionCode(current),
            "安装包版本号不匹配或不是更高版本");
        require(release.versionName.equals(candidate.versionName), "安装包版本名称与更新清单不一致");
        Set<Signature> installedSigners = signers(current);
        Set<Signature> candidateSigners = signers(candidate);
        // 对比实际当前签名集合，不接受仅匹配历史证书的轮换，也不信任清单提供的 hash 作为签名。
        require(!installedSigners.isEmpty() && installedSigners.equals(candidateSigners), "安装包签名与当前应用不一致，已阻止安装");
        verifyV1Contents(apk, installedSigners, deadline);
    }

    // 兼容 API 23 的发布包必须包含 v1 签名。部分 Android 版本的包信息解析
    // 仅收集证书，因此额外完整验证每个载荷条目，不把证书提取当作内容验签。
    // 纯 v2/v3 包保守拒绝；最终安装仍由系统执行完整平台验证。
    private void verifyV1Contents(File apk, Set<Signature> expected, long deadline) throws Exception {
        remaining(deadline);
        long expanded = 0;
        boolean manifestFound = false;
        Set<String> names = new HashSet<>();
        try (JarFile jar = new JarFile(apk, true)) {
            Enumeration<JarEntry> entries = jar.entries();
            byte[] buffer = new byte[32 * 1024];
            while (entries.hasMoreElements()) {
                remaining(deadline);
                JarEntry entry = entries.nextElement();
                require(names.add(entry.getName()), "安装包包含重复文件条目");
                require(names.size() <= ENTRY_LIMIT, "安装包文件条目过多");
                if (entry.isDirectory() || entry.getName().startsWith("META-INF/")) continue;
                if ("AndroidManifest.xml".equals(entry.getName())) manifestFound = true;
                try (InputStream input = jar.getInputStream(entry)) {
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        remaining(deadline);
                        expanded += count;
                        require(expanded <= EXPANDED_LIMIT, "安装包解压内容超过安全限制");
                    }
                }
                CodeSigner[] signers = entry.getCodeSigners();
                require(signers != null && signers.length > 0, "安装包缺少可验证的 v1 内容签名");
                Set<Signature> actual = new HashSet<>();
                for (CodeSigner signer : signers) {
                    actual.add(new Signature(signer.getSignerCertPath().getCertificates().get(0).getEncoded()));
                }
                require(expected.equals(actual), "安装包内容签名校验失败");
            }
        } catch (SecurityException e) {
            throw new IOException("安装包内容已被篡改或签名无效", e);
        }
        require(manifestFound, "安装包缺少 AndroidManifest.xml");
    }

    @SuppressWarnings("deprecation")
    private static Set<Signature> signers(PackageInfo info) {
        Signature[] signatures = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
            ? (info.signingInfo == null ? null : info.signingInfo.getApkContentsSigners()) : info.signatures;
        return signatures == null ? new HashSet<>() : new HashSet<>(Arrays.asList(signatures));
    }

    @SuppressWarnings("deprecation")
    private PackageInfo currentPackage(int flags) throws PackageManager.NameNotFoundException {
        return getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), flags);
    }

    @SuppressWarnings("deprecation")
    private static long versionCode(PackageInfo info) {
        return Build.VERSION.SDK_INT >= Build.VERSION_CODES.P ? info.getLongVersionCode() : info.versionCode;
    }

    private HttpsURLConnection open(String url, long deadline) throws Exception {
        remaining(deadline);
        HttpsURLConnection connection = (HttpsURLConnection) new URL(url).openConnection();
        activeConnection = connection;
        try {
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setRequestProperty("Accept-Encoding", "identity");
            connection.setConnectTimeout(Math.min(15_000, remaining(deadline)));
            connection.setReadTimeout(Math.min(20_000, remaining(deadline)));
            int status = connection.getResponseCode();
            remaining(deadline);
            require(status == 200, "更新服务器返回 HTTP " + status + "，请稍后重试");
            String encoding = connection.getContentEncoding();
            require(encoding == null || "identity".equalsIgnoreCase(encoding), "更新服务器返回不支持的压缩格式");
            return connection;
        } catch (Exception e) {
            close(connection);
            throw e;
        }
    }

    private static long contentLength(HttpsURLConnection connection) throws IOException {
        String value = connection.getHeaderField("Content-Length");
        if (value == null) return -1;
        try {
            long length = Long.parseLong(value);
            require(length >= 0, "下载响应长度不合法");
            return length;
        } catch (NumberFormatException e) {
            throw new IOException("下载响应长度不合法", e);
        }
    }

    private int read(InputStream input, byte[] buffer, HttpsURLConnection connection, long deadline) throws IOException {
        connection.setReadTimeout(Math.min(20_000, remaining(deadline)));
        int count = input.read(buffer);
        remaining(deadline);
        return count;
    }

    private int remaining(long deadline) throws IOException {
        require(!destroyed.get() && !Thread.currentThread().isInterrupted(), "更新任务已取消");
        long remaining = deadline - SystemClock.elapsedRealtime();
        require(remaining > 0, "更新下载超时，请检查网络后重试");
        return (int) Math.min(Integer.MAX_VALUE, remaining);
    }

    private void close(HttpsURLConnection connection) {
        connection.disconnect();
        if (activeConnection == connection) activeConnection = null;
    }

    @Override
    protected void handleOnDestroy() {
        destroyed.set(true);
        // 不移除已经接受的任务：它必须运行取消检查和 finally，释放进程级 busy。
        // 立即断开网络；本地校验循环也会检查 destroyed，主线程回调同样负责释放。
        executor.shutdown();
        HttpsURLConnection connection = activeConnection;
        if (connection != null) connection.disconnect();
        for (PluginCall call : pending) reject(call, "页面已关闭，更新任务已取消", null);
        super.handleOnDestroy();
    }

    private static String message(Exception e) {
        if (e instanceof java.net.SocketTimeoutException) return "网络连接或读取超时，请稍后重试";
        if (e instanceof android.util.MalformedJsonException) return "更新清单格式错误";
        return e.getMessage() == null ? "网络或文件操作失败，请稍后重试" : e.getMessage();
    }

    private static String hex(byte[] bytes) {
        StringBuilder result = new StringBuilder(bytes.length * 2);
        for (byte value : bytes) result.append(String.format(java.util.Locale.ROOT, "%02x", value & 0xff));
        return result.toString();
    }

    private interface Task { void run() throws Exception; }

    private static UpdateManifest parseManifest(String source) throws IOException {
        UpdateManifest.validateJsonLexemes(source);
        Map<String, String> values = new HashMap<>();
        try (JsonReader reader = new JsonReader(new StringReader(source))) {
            reader.setLenient(false);
            require(reader.peek() == JsonToken.BEGIN_OBJECT, "更新清单必须是 JSON 对象");
            reader.beginObject();
            while (reader.hasNext()) {
                String key = reader.nextName();
                boolean integer = "versionCode".equals(key) || "size".equals(key);
                require(integer || "versionName".equals(key) || "fileName".equals(key)
                    || "sha256".equals(key) || "notes".equals(key), "更新清单含未知字段：" + key);
                require(!values.containsKey(key), "更新清单含重复字段：" + key);
                // 不调用 skipValue/递归解析；未知字段及对象、数组、null、布尔值直接拒绝。
                require(reader.peek() == (integer ? JsonToken.NUMBER : JsonToken.STRING),
                    "更新清单字段 " + key + " 类型错误");
                values.put(key, reader.nextString());
            }
            reader.endObject();
            require(reader.peek() == JsonToken.END_DOCUMENT, "更新清单含多余内容");
        }
        return new UpdateManifest(values);
    }

    private static JSObject toJson(UpdateManifest release) {
        return new JSObject().put("versionName", release.versionName).put("versionCode", release.versionCode)
            .put("fileName", release.fileName).put("sha256", release.sha256).put("size", release.size).put("notes", release.notes);
    }
}
