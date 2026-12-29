using System;
using System.IO;
using System.Security.Cryptography;
using System.Text;

/// 授权逻辑自测 + 造一个"已过期"授权文件用于验收锁定界面。
/// 编到一个独立目录里跑，不碰正式数据。
public static class TestEntry
{
    public static void Main(string[] args)
    {
        if (args.Length >= 3 && args[0] == "seed")
        {
            string dir = args[1];
            int days = int.Parse(args[2]);
            Directory.CreateDirectory(dir);
            long first = DateTime.UtcNow.AddDays(-days).Ticks;
            string raw = "v1;" + first + ";0;0;";
            byte[] d = ProtectedData.Protect(Encoding.UTF8.GetBytes(raw), null, DataProtectionScope.CurrentUser);
            File.WriteAllText(Path.Combine(dir, "license.dat"), Convert.ToBase64String(d));
            Console.WriteLine("seeded " + Path.Combine(dir, "license.dat") + " days=" + days);
            return;
        }

        AppEnv.BaseDir = Path.Combine(
            Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "CAMStudioTest");
        Directory.CreateDirectory(AppEnv.BaseDir);
        LicenseService s = new LicenseService();
        Console.WriteLine("STATE1 : " + s.GetState());
        string code = s.SignPayment();
        Console.WriteLine("CODE   : " + code);
        Console.WriteLine("WRONG  : " + s.Activate("AAAA-BBBB-CCCC-DDDD"));
        Console.WriteLine("GOOD   : " + s.Activate(code));
        Console.WriteLine("STATE2 : " + s.GetState());
        Console.WriteLine("REUSE  : " + s.Activate(code));
        Console.WriteLine("STATE3 : " + s.GetState());
        // 同一台机器上密码必须恒定
        LicenseService s2 = new LicenseService();
        Console.WriteLine("STABLE : " + (s2.SignPayment() == code));
    }
}
