# ことば · 日语学习（Android）

离线日语入门应用：五十音（平/片假名、浊音、拗音）、212 个常用单词、37 个实用句子、10 条基础语法，
带间隔复习闪卡、单词/假名/听力测验、错题本和学习统计。界面为中文，数据只保存在本机，无需联网。
朗读使用手机系统的 TTS（需要系统装有日语语音数据，应用内会提示安装）。

## 生成 APK（三选一）

**A. Android Studio（最省事）**
1. 用 Android Studio 打开本文件夹（`kotoba`），等待 Gradle 同步完成。
2. 菜单 `Build → Build Bundle(s) / APK(s) → Build APK(s)`。
3. 生成的文件在 `app/build/outputs/apk/debug/app-debug.apk`，传到手机安装即可。

**B. 命令行**（需要 JDK 17、Android SDK、Gradle 8.9 或更高）
```
gradle assembleDebug
```
输出同上：`app/build/outputs/apk/debug/app-debug.apk`

**C. GitHub Actions（电脑上什么都不用装）**
1. 把本文件夹上传为一个 GitHub 仓库。
2. 打开仓库的 Actions 页面，运行 “Build APK”（推送到 main 也会自动运行）。
3. 运行完成后，在该次运行的 Artifacts 里下载 `kotoba-apk`。

安装时手机会提示“允许安装未知来源应用”，允许即可。这是 debug 签名的 APK，适合自用；上架应用商店需要另行配置正式签名。

## 项目结构
- `app/src/main/assets/www/` — 应用本体（HTML/CSS/JS），可以直接用浏览器打开 `index.html` 调试
  - `data.js` 假名、单词、句子、语法数据（想加词，在 `_W` 数组里按格式追加即可）
  - `app.js` 界面与学习逻辑（间隔复习、测验、统计）
- `app/src/main/java/.../MainActivity.java` — WebView 外壳 + 系统朗读接口 + 返回键处理
- `.github/workflows/build-apk.yml` — 云端打包

## 浏览器版
`www/` 文件夹放到任意静态网站托管上，手机浏览器打开后选择“添加到主屏幕”，也可以当应用使用（含离线缓存）。
