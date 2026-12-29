using System;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

[assembly: AssemblyTitle("紫垣商驿 CAM Studio")]
[assembly: AssemblyDescription("三轴数控加工编程与仿真 · 紫垣商驿")]
[assembly: AssemblyCompany("紫垣商驿")]
[assembly: AssemblyProduct("CAM Studio")]
[assembly: AssemblyCopyright("Copyright © 紫垣商驿 2026")]
[assembly: AssemblyTrademark("紫垣商驿")]
[assembly: AssemblyVersion("1.0.0.0")]
[assembly: AssemblyFileVersion("1.0.0.0")]

public static class AppEnv
{
    public static string BaseDir;
    public static string BinDir { get { return Path.Combine(BaseDir, "bin"); } }
    public static string WwwDir { get { return Path.Combine(BaseDir, "www"); } }
}

/// <summary>宿主服务：文件选择 / 保存（WebView2 里没有原生文件对话框）</summary>
[ComVisible(true)]
[ClassInterface(ClassInterfaceType.AutoDual)]
public class AppService
{
    /// <summary>返回 OK|扩展名|文件名|base64 / CANCEL / ERR|消息</summary>
    public string PickModelFile()
    {
        using (OpenFileDialog d = new OpenFileDialog())
        {
            d.Title = "载入零件";
            d.Filter = "CAD 模型 (*.step;*.stp;*.igs;*.iges)|*.step;*.stp;*.igs;*.iges|零件数据 (*.json)|*.json|所有文件 (*.*)|*.*";
            if (d.ShowDialog() != DialogResult.OK) return "CANCEL";
            FileInfo fi = new FileInfo(d.FileName);
            if (fi.Length > 120L * 1024 * 1024) return "ERR|文件过大（>120MB）";
            string ext = fi.Extension.TrimStart('.').ToLowerInvariant();
            byte[] bytes = File.ReadAllBytes(d.FileName);
            return "OK|" + ext + "|" + fi.Name + "|" + Convert.ToBase64String(bytes);
        }
    }

    public string SaveText(string defaultName, string content)
    {
        using (SaveFileDialog d = new SaveFileDialog())
        {
            d.Title = "导出";
            d.FileName = defaultName;
            d.Filter = "NC 程序 (*.nc)|*.nc|文本文件 (*.txt)|*.txt|所有文件 (*.*)|*.*";
            if (d.ShowDialog() != DialogResult.OK) return "CANCEL";
            try
            {
                File.WriteAllText(d.FileName, content, new UTF8Encoding(false));
                return "OK|" + d.FileName;
            }
            catch (Exception ex) { return "ERR|" + ex.Message; }
        }
    }
}

public class MainForm : Form
{
    private WebView2 web;

    public MainForm()
    {
        Text = "CAM Studio";
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        StartPosition = FormStartPosition.CenterScreen;
        BackColor = Color.FromArgb(18, 22, 28);
        Rectangle wa = SystemInformation.WorkingArea;
        int cw = Math.Min(1480, wa.Width - 24);
        int ch = Math.Min(930, wa.Height - 56);
        ClientSize = new Size(Math.Max(1024, cw), Math.Max(680, ch));
        web = new WebView2();
        web.Dock = DockStyle.Fill;
        Controls.Add(web);
        Shown += OnShown;
    }

    private async void OnShown(object sender, EventArgs e)
    {
        try
        {
            CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(
                null, Path.Combine(AppEnv.BaseDir, "webview"));
            await web.EnsureCoreWebView2Async(env);
            CoreWebView2Settings st = web.CoreWebView2.Settings;
            st.AreDevToolsEnabled = false;
            st.AreBrowserAcceleratorKeysEnabled = false;   // F1/F5/Ctrl+P 交回页面
            st.IsStatusBarEnabled = false;
            st.AreDefaultScriptDialogsEnabled = true;
            web.CoreWebView2.AddHostObjectToScript("app", new AppService());
            web.CoreWebView2.SetVirtualHostNameToFolderMapping(
                "app.local", AppEnv.WwwDir, CoreWebView2HostResourceAccessKind.Allow);
            web.CoreWebView2.Navigate("https://app.local/index.html");
        }
        catch (Exception ex)
        {
            MessageBox.Show("启动失败：\r\n" + ex.GetType().FullName + "\r\nHRESULT: 0x" +
                ex.HResult.ToString("X8") + "\r\n" + ex.Message +
                "\r\n\r\n若提示缺少 WebView2 运行时，请安装：\r\nhttps://go.microsoft.com/fwlink/p/?LinkId=2124703",
                "CAM Studio", MessageBoxButtons.OK, MessageBoxIcon.Error);
            Close();
        }
    }
}

public static class Program
{
    [DllImport("kernel32", SetLastError = true, CharSet = CharSet.Unicode)]
    private static extern bool SetDllDirectory(string lpPathName);

    private static string Res(string name)
    {
        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(name))
        {
            if (s == null) return "";
            using (StreamReader r = new StreamReader(s, Encoding.UTF8))
                return r.ReadToEnd();
        }
    }

    private static void Dump(string resName, string dst)
    {
        if (File.Exists(dst)) return;
        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream(resName))
        {
            if (s == null) return;
            using (FileStream f = File.Create(dst)) s.CopyTo(f);
        }
    }

    private static void EnsureWww()
    {
        string stamp = Res("stamp.txt").Trim();
        string stampFile = Path.Combine(AppEnv.BaseDir, "stamp.txt");
        string index = Path.Combine(AppEnv.WwwDir, "index.html");
        bool ok = File.Exists(stampFile) && File.ReadAllText(stampFile).Trim() == stamp && File.Exists(index);
        if (ok) return;
        if (Directory.Exists(AppEnv.WwwDir))
        {
            try { Directory.Delete(AppEnv.WwwDir, true); } catch { }
        }
        Directory.CreateDirectory(AppEnv.WwwDir);
        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("www.zip"))
        using (ZipArchive z = new ZipArchive(s, ZipArchiveMode.Read))
        {
            foreach (ZipArchiveEntry en in z.Entries)
            {
                string t = Path.Combine(AppEnv.WwwDir, en.FullName.Replace('/', Path.DirectorySeparatorChar));
                if (en.Name.Length == 0) { Directory.CreateDirectory(t); continue; }
                Directory.CreateDirectory(Path.GetDirectoryName(t));
                en.ExtractToFile(t, true);
            }
        }
        File.WriteAllText(stampFile, stamp);
    }

    [STAThread]
    private static void Main()
    {
        AppEnv.BaseDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CAMStudio");
        Directory.CreateDirectory(AppEnv.BaseDir);
        Directory.CreateDirectory(AppEnv.BinDir);

        Dump("Microsoft.Web.WebView2.Core.dll", Path.Combine(AppEnv.BinDir, "Microsoft.Web.WebView2.Core.dll"));
        Dump("Microsoft.Web.WebView2.WinForms.dll", Path.Combine(AppEnv.BinDir, "Microsoft.Web.WebView2.WinForms.dll"));
        Dump("WebView2Loader.dll", Path.Combine(AppEnv.BinDir, "WebView2Loader.dll"));
        SetDllDirectory(AppEnv.BinDir);

        AppDomain.CurrentDomain.AssemblyResolve += delegate(object s, ResolveEventArgs e)
        {
            string n = new AssemblyName(e.Name).Name;
            if (n.StartsWith("Microsoft.Web.WebView2"))
            {
                string p = Path.Combine(AppEnv.BinDir, n + ".dll");
                if (File.Exists(p)) return Assembly.LoadFrom(p);
            }
            return null;
        };

        try { EnsureWww(); }
        catch (Exception ex)
        {
            MessageBox.Show("解压界面资源失败：" + ex.Message, "CAM Studio");
            return;
        }

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new MainForm());
    }
}
