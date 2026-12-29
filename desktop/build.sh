#!/bin/bash
# CAM Studio 打包：vite build → www.zip → stamp.txt → csc 单文件 exe
set -e
cd "$(dirname "$0")/.."

npm run build >/dev/null
echo "build ok"
cp -f node_modules/occt-import-js/dist/occt-import-js.wasm dist/occt/occt-import-js.wasm 2>/dev/null || (mkdir -p dist/occt && cp node_modules/occt-import-js/dist/occt-import-js.wasm dist/occt/)
ls -la dist/occt/

rm -f desktop/www.zip desktop/stamp.txt
python - <<'PY'
import zipfile, os
root, out = 'dist', 'desktop/www.zip'
with zipfile.ZipFile(out, 'w', zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for dp, _, fs in os.walk(root):
        for f in fs:
            p = os.path.join(dp, f)
            z.write(p, os.path.relpath(p, root).replace('\\', '/'))
print('zip ok', os.path.getsize(out))
PY

python -c "import hashlib;print(hashlib.sha256(open('desktop/www.zip','rb').read()).hexdigest()[:16],end='')" > desktop/stamp.txt
echo "stamp=$(cat desktop/stamp.txt)"

CSC=/c/Windows/Microsoft.NET/Framework64/v4.0.30319/csc.exe
rm -f release/CAMStudio.exe
mkdir -p release
"$CSC" /nologo /target:winexe /platform:x64 /optimize+ \
  '/win32icon:desktop\app.ico' \
  '/win32manifest:desktop\app.manifest' \
  '/out:release\CAMStudio.exe' \
  '/resource:desktop\www.zip,www.zip' \
  '/resource:desktop\stamp.txt,stamp.txt' \
  '/resource:desktop\lib\Microsoft.Web.WebView2.Core.dll,Microsoft.Web.WebView2.Core.dll' \
  '/resource:desktop\lib\Microsoft.Web.WebView2.WinForms.dll,Microsoft.Web.WebView2.WinForms.dll' \
  '/resource:desktop\lib\WebView2Loader.dll,WebView2Loader.dll' \
  /r:System.dll /r:System.Drawing.dll /r:System.Windows.Forms.dll \
  /r:System.IO.Compression.dll /r:System.IO.Compression.FileSystem.dll /r:System.Security.dll \
  '/r:desktop\lib\Microsoft.Web.WebView2.Core.dll' '/r:desktop\lib\Microsoft.Web.WebView2.WinForms.dll' \
  'desktop\Program.cs'
ls -la release/
