package com.getcapacitor.myapp;

import static org.junit.Assert.*;

import android.content.Context;
import android.content.Intent;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.junit.Test;
import org.junit.runner.RunWith;

/** 只读安装包冒烟：正式、自托管和独立测试包均应包含可启动入口及真实 Web 资源。 */
@RunWith(AndroidJUnit4.class)
public class ExampleInstrumentedTest {
    @Test
    public void installedAppContainsLaunchableWebBundle() throws Exception {
        Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        String packageName = context.getPackageName();
        assertTrue("必须为本项目正式、自托管或独立测试包",
            packageName.equals("cn.touful.jiansheng") || packageName.equals("cn.touful.jiansheng.selfhosted")
                || packageName.equals("cn.touful.jiansheng.securitytest"));
        Intent launch = context.getPackageManager().getLaunchIntentForPackage(packageName);
        assertNotNull("已安装包必须可启动", launch);
        assertNotNull(launch.getComponent());
        assertEquals("cn.touful.jiansheng.MainActivity", launch.getComponent().getClassName());
        String html;
        try (InputStream input = context.getAssets().open("public/index.html")) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] buffer = new byte[4096];
            int count;
            while ((count = input.read(buffer)) != -1) bytes.write(buffer, 0, count);
            html = new String(bytes.toByteArray(), StandardCharsets.UTF_8);
        }
        Matcher bundle = Pattern.compile("src=[\"'](?:/|\\./)?(assets/index-[A-Za-z0-9_-]+\\.js)[\"']").matcher(html);
        assertTrue("入口必须引用打包主 bundle", bundle.find());
        try (InputStream input = context.getAssets().open("public/" + bundle.group(1))) {
            assertTrue("引用的 bundle 不得为空", input.read() != -1);
        }
    }
}
