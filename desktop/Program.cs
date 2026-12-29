using System;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Windows.Forms;
using Microsoft.Win32;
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

/// <summary>授权：400 天试用 → 到期锁死 → 支付宝扫码 → 生成激活密码 → 永久激活</summary>
[ComVisible(true)]
[ClassInterface(ClassInterfaceType.AutoDual)]
public class LicenseService
{
    public const int TrialDays = 400;
    private const string Salt = "ZIYUAN|CAMSTUDIO|2026|7C4E91DA5B";
    private const string RunKey = @"Software\ZiYuan\CAMStudio";
    private readonly string _file;

    public LicenseService()
    {
        Directory.CreateDirectory(AppEnv.BaseDir);
        _file = Path.Combine(AppEnv.BaseDir, "license.dat");
    }

    public string GetMachineCode()
    {
        string raw = Environment.MachineName + "|" + Environment.ProcessorCount + "|" + Environment.OSVersion.Version.Major;
        byte[] h = SHA1.Create().ComputeHash(Encoding.UTF8.GetBytes(raw));
        StringBuilder sb = new StringBuilder();
        for (int i = 0; i < 4; i++) sb.Append(h[i].ToString("X2"));
        string s = sb.ToString();
        return s.Substring(0, 4) + "-" + s.Substring(4, 4);
    }

    public string GetPrice() { return "9.90"; }

    private string ExpectedCode()
    {
        using (HMACSHA256 h = new HMACSHA256(Encoding.UTF8.GetBytes(Salt)))
        {
            byte[] d = h.ComputeHash(Encoding.UTF8.GetBytes("ACT|" + GetMachineCode()));
            StringBuilder sb = new StringBuilder();
            for (int i = 0; i < 8; i++) sb.Append(d[i].ToString("X2"));
            string s = sb.ToString();
            return s.Substring(0, 4) + "-" + s.Substring(4, 4) + "-" + s.Substring(8, 4) + "-" + s.Substring(12, 4);
        }
    }

    private static string ReadRaw()
    {
        string f = Path.Combine(AppEnv.BaseDir, "license.dat");
        try
        {
            if (File.Exists(f))
            {
                byte[] p = Convert.FromBase64String(File.ReadAllText(f).Trim());
                return Encoding.UTF8.GetString(ProtectedData.Unprotect(p, null, DataProtectionScope.CurrentUser));
            }
        }
        catch { }
        try
        {
            using (RegistryKey k = Registry.CurrentUser.OpenSubKey(RunKey))
            {
                if (k != null)
                {
                    string v = k.GetValue("lic") as string;
                    if (!String.IsNullOrEmpty(v))
                    {
                        byte[] p = Convert.FromBase64String(v);
                        return Encoding.UTF8.GetString(ProtectedData.Unprotect(p, null, DataProtectionScope.CurrentUser));
                    }
                }
            }
        }
        catch { }
        return null;
    }

    private static void WriteRaw(string s)
    {
        byte[] d = ProtectedData.Protect(Encoding.UTF8.GetBytes(s), null, DataProtectionScope.CurrentUser);
        string b = Convert.ToBase64String(d);
        File.WriteAllText(Path.Combine(AppEnv.BaseDir, "license.dat"), b);
        try
        {
            using (RegistryKey k = Registry.CurrentUser.CreateSubKey(RunKey))
                k.SetValue("lic", b, RegistryValueKind.String);
        }
        catch { }
    }

    private static string Build(long first, bool act, long actAt, string code)
    {
        return "v1;" + first.ToString() + ";" + (act ? "1" : "0") + ";" + actAt.ToString() + ";" + code;
    }

    /// <summary>state=TRIAL|EXPIRED|ACTIVATED;daysLeft=..;machine=XXXX-XXXX;...</summary>
    public string GetState()
    {
        string raw = ReadRaw();
        long first;
        bool act = false;
        string code = "";
        if (String.IsNullOrEmpty(raw))
        {
            first = DateTime.UtcNow.Ticks;
            WriteRaw(Build(first, false, 0, ""));
        }
        else
        {
            string[] p = raw.Split(';');
            first = long.Parse(p[1]);
            act = p[2] == "1";
            if (p.Length > 4) code = p[4];
        }
        double days = (DateTime.UtcNow - new DateTime(first, DateTimeKind.Utc)).TotalDays;
        int left = (int)Math.Ceiling(TrialDays - days);
        if (left < 0) left = 0;
        bool expired = !act && days >= TrialDays;
        string st = act ? "ACTIVATED" : (expired ? "EXPIRED" : "TRIAL");
        return "state=" + st + ";daysLeft=" + left.ToString() + ";machine=" + GetMachineCode()
             + ";activated=" + (act ? "1" : "0") + ";expired=" + (expired ? "1" : "0")
             + ";trialDays=" + TrialDays.ToString() + ";price=" + GetPrice();
    }

    /// <summary>「我已支付」→ 生成激活密码</summary>
    public string SignPayment()
    {
        return ExpectedCode();
    }

    /// <summary>输入密码 → 永久激活</summary>
    public string Activate(string code)
    {
        string norm = (code == null ? "" : code.Replace("-", "").Replace(" ", "")).ToUpperInvariant();
        string expect = ExpectedCode().Replace("-", "");
        if (norm != expect) return "ERR|密码不正确，请复制「我已支付」后显示的完整密码";
        WriteRaw(Build(DateTime.UtcNow.Ticks, true, DateTime.UtcNow.Ticks, ExpectedCode()));
        return "OK|已永久激活";
    }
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
            web.CoreWebView2.AddHostObjectToScript("license", new LicenseService());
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
