package com.getcapacitor.myapp;

import static org.junit.Assert.*;

import java.nio.file.Files;
import java.nio.file.Path;
import javax.xml.parsers.DocumentBuilderFactory;
import org.junit.Test;
import org.w3c.dom.Element;
import org.w3c.dom.NodeList;

/** JVM 侧检查真实 Manifest 的数据保护约束，替代脚手架算术测试。 */
public class ExampleUnitTest {
    private static final String ANDROID = "http://schemas.android.com/apk/res/android";

    @Test
    public void manifestDisablesBackupAndProtectsFileProvider() throws Exception {
        Path manifest = Path.of("src/main/AndroidManifest.xml");
        assertTrue("应从 app 模块运行，且 Manifest 必须存在", Files.isRegularFile(manifest));
        DocumentBuilderFactory factory = DocumentBuilderFactory.newInstance();
        factory.setNamespaceAware(true);
        factory.setFeature("http://apache.org/xml/features/disallow-doctype-decl", true);
        Element root = factory.newDocumentBuilder().parse(manifest.toFile()).getDocumentElement();
        Element app = (Element) root.getElementsByTagName("application").item(0);
        assertEquals("false", app.getAttributeNS(ANDROID, "allowBackup"));
        assertEquals("false", app.getAttributeNS(ANDROID, "fullBackupContent"));
        NodeList providers = app.getElementsByTagName("provider");
        boolean found = false;
        for (int i = 0; i < providers.getLength(); i++) {
            Element provider = (Element) providers.item(i);
            if (!"androidx.core.content.FileProvider".equals(provider.getAttributeNS(ANDROID, "name"))) continue;
            found = true;
            assertEquals("${applicationId}.fileprovider", provider.getAttributeNS(ANDROID, "authorities"));
            assertEquals("false", provider.getAttributeNS(ANDROID, "exported"));
            assertEquals("true", provider.getAttributeNS(ANDROID, "grantUriPermissions"));
        }
        assertTrue("更新 APK 需要受保护的 FileProvider", found);
    }
}
