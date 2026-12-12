// Offline, per-user installer. Compile with Uninstall.cs and select SetupProgram as /main.
// C# 5 / .NET Framework 4.8. No download, elevated write or user-data migration.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Win32;

namespace OfficeWorkspace
{
    internal static class PackageCommon
    {
        internal const string AppId = "MohsenKarami.OfficeWorkspace";
        internal const string ProductName = "Architect’s To-Do List";
        internal const string RegistryPath = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\MohsenKarami.OfficeWorkspace";
        internal const string StateFormat = "office-workspace-windows-install";
        internal static readonly JavaScriptSerializer Json = new JavaScriptSerializer { MaxJsonLength = 2 * 1024 * 1024, RecursionLimit = 32 };
        internal static readonly Encoding Utf8 = new UTF8Encoding(false, true);
        internal static string DefaultRoot { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "Programs", "MohsenKarami", "OfficeWorkspace"); } }
        internal static string DefaultData { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MohsenKarami", "OfficeWorkspace", "Data"); } }
        internal static void Require(bool condition, string message) { if (!condition) throw new InvalidOperationException(message); }
        internal static string Full(string path)
        {
            Require(!String.IsNullOrWhiteSpace(path) && Path.IsPathRooted(path), "An absolute local path is required.");
            string full = Path.GetFullPath(path).TrimEnd(Path.DirectorySeparatorChar, Path.AltDirectorySeparatorChar);
            Require(full.Length > 3 && !full.StartsWith(@"\\", StringComparison.Ordinal), "A local folder below a drive root is required.");
            return full;
        }
        internal static bool EqualPath(string left, string right) { return String.Equals(Full(left), Full(right), StringComparison.OrdinalIgnoreCase); }
        internal static bool Under(string path, string root) { return Full(path).StartsWith(Full(root) + Path.DirectorySeparatorChar, StringComparison.OrdinalIgnoreCase); }
        internal static void NoReparse(string target)
        {
            string current = Path.GetFullPath(target);
            while (!String.IsNullOrEmpty(current))
            {
                if (File.Exists(current) || Directory.Exists(current)) Require((File.GetAttributes(current) & FileAttributes.ReparsePoint) == 0, "Links and redirected installation paths are not supported.");
                current = Path.GetDirectoryName(current);
            }
        }
        internal static string FilePath(string root, string relative)
        {
            Require(ValidRelative(relative), "The package contains an unsafe path.");
            string target = Full(Path.Combine(root, relative.Replace('/', Path.DirectorySeparatorChar)));
            Require(Under(target, root), "The package path escapes its installation folder.");
            NoReparse(target); return target;
        }
        internal static bool ValidRelative(string value)
        {
            if (String.IsNullOrEmpty(value) || value.Length > 200 || !Regex.IsMatch(value, @"^[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*$")) return false;
            foreach (string part in value.Split('/'))
                if (part == "." || part == ".." || part.EndsWith(".", StringComparison.Ordinal) || Regex.IsMatch(part.Split('.')[0], @"^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$", RegexOptions.IgnoreCase)) return false;
            return value == "OfficeWorkspace.exe" || value == "Uninstall.exe" || value.StartsWith("app/", StringComparison.Ordinal) || value.StartsWith("runtime/", StringComparison.Ordinal) || value.StartsWith("licenses/", StringComparison.Ordinal);
        }
        internal static string Sha(byte[] bytes) { using (SHA256 sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(bytes)).Replace("-", "").ToLowerInvariant(); }
        internal static string ShaFile(string path) { using (FileStream file = File.OpenRead(path)) using (SHA256 sha = SHA256.Create()) return BitConverter.ToString(sha.ComputeHash(file)).Replace("-", "").ToLowerInvariant(); }
        internal static string MutexName(string dataDir) { return @"Local\MohsenKarami.OfficeWorkspace." + Sha(Utf8.GetBytes(Full(dataDir).ToUpperInvariant())); }
        internal static Mutex Acquire(string dataDir)
        {
            Mutex mutex = new Mutex(false, MutexName(dataDir)); bool held = false;
            try { try { held = mutex.WaitOne(0); } catch (AbandonedMutexException) { held = true; } Require(held, "ابتدا از آیکون کنار ساعت برنامه خارج شوید. / Quit the running application from its tray icon first."); return mutex; }
            catch { mutex.Dispose(); throw; }
        }
        internal static void Release(Mutex mutex) { if (mutex != null) { try { mutex.ReleaseMutex(); } catch (ApplicationException) { } mutex.Dispose(); } }
        internal static Dictionary<string, object> Object(object value) { Dictionary<string, object> result = value as Dictionary<string, object>; Require(result != null, "The installation metadata is invalid."); return result; }
        internal static string Text(Dictionary<string, object> value, string key) { object result; Require(value.TryGetValue(key, out result) && result is string, "Missing installation metadata: " + key); return (string)result; }
        internal static object[] ArrayValue(Dictionary<string, object> value, string key)
        {
            object result; Require(value.TryGetValue(key, out result), "Missing installation metadata: " + key);
            object[] array = result as object[]; if (array != null) return array;
            ArrayList list = result as ArrayList; Require(list != null, "Invalid installation list: " + key); return list.ToArray();
        }
        internal static Dictionary<string, object> ReadObject(string file)
        {
            NoReparse(file); Require(new FileInfo(file).Length <= 2 * 1024 * 1024, "Installation metadata is too large."); return Object(Json.DeserializeObject(File.ReadAllText(file, Utf8)));
        }
        internal static SetupTokenState ReadSetupTokenState(string dataDir)
        {
            SetupTokenState result = new SetupTokenState();
            string statusFile = Path.Combine(Full(dataDir), "setup-status.json");
            if (File.Exists(statusFile))
            {
                NoReparse(statusFile); FileInfo statusInfo = new FileInfo(statusFile); Require(statusInfo.Length <= 16 * 1024, "The setup status metadata is too large.");
                Dictionary<string, object> status = Object(Json.DeserializeObject(File.ReadAllText(statusFile, Utf8)));
                object ownerExists; if (status.TryGetValue("ownerExists", out ownerExists) && ownerExists is bool && (bool)ownerExists) result.OwnerExists = true;
                object completedStatus; if (status.TryGetValue("setupCompletedAt", out completedStatus) && completedStatus is string && !String.IsNullOrWhiteSpace((string)completedStatus)) result.OwnerExists = true;
                object statusTokenValue; Dictionary<string, object> statusToken = status.TryGetValue("setupToken", out statusTokenValue) ? statusTokenValue as Dictionary<string, object> : null;
                if (statusToken != null)
                {
                    object hash, expires; DateTime expiry;
                    if (statusToken.TryGetValue("hash", out hash) && hash is string && Regex.IsMatch((string)hash, "^[a-f0-9]{64}$") && statusToken.TryGetValue("expiresAt", out expires) && expires is string && DateTime.TryParse((string)expires, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal | System.Globalization.DateTimeStyles.AdjustToUniversal, out expiry) && expiry > DateTime.UtcNow)
                    { result.HasActiveToken = true; result.ExpiresAt = expiry; }
                }
                return result;
            }
            string file = Path.Combine(Full(dataDir), "state.json");
            if (!File.Exists(file)) return result;
            NoReparse(file); FileInfo info = new FileInfo(file); Require(info.Length <= 128L * 1024 * 1024, "The office data file is too large to safely inspect for setup status; installation was not changed.");
            JavaScriptSerializer serializer = new JavaScriptSerializer { MaxJsonLength = 128 * 1024 * 1024, RecursionLimit = 64 };
            Dictionary<string, object> state = Object(serializer.DeserializeObject(File.ReadAllText(file, Utf8)));
            object employeesValue; Require(state.TryGetValue("employees", out employeesValue), "The office data file does not contain an employee list; installation was not changed.");
            object[] employees = employeesValue as object[]; ArrayList employeeList = employeesValue as ArrayList; if (employees == null && employeeList != null) employees = employeeList.ToArray();
            Require(employees != null, "The office employee list is invalid; installation was not changed.");
            foreach (object item in employees)
            {
                Dictionary<string, object> employee = item as Dictionary<string, object>; if (employee == null) continue;
                object role, password; if (employee.TryGetValue("role", out role) && role is string && (string)role == "OWNER" && employee.TryGetValue("passwordHash", out password) && password is string && !String.IsNullOrEmpty((string)password)) { result.OwnerExists = true; break; }
            }
            object securityValue; Dictionary<string, object> security = state.TryGetValue("security", out securityValue) ? securityValue as Dictionary<string, object> : null;
            if (security != null)
            {
                object completed; if (security.TryGetValue("setupCompletedAt", out completed) && completed is string && !String.IsNullOrWhiteSpace((string)completed)) result.OwnerExists = true;
                object tokenValue; Dictionary<string, object> token = security.TryGetValue("setupToken", out tokenValue) ? tokenValue as Dictionary<string, object> : null;
                if (token != null)
                {
                    object hash, expires; DateTime expiry;
                    if (token.TryGetValue("hash", out hash) && hash is string && Regex.IsMatch((string)hash, "^[a-f0-9]{64}$") && token.TryGetValue("expiresAt", out expires) && expires is string && DateTime.TryParse((string)expires, System.Globalization.CultureInfo.InvariantCulture, System.Globalization.DateTimeStyles.AssumeUniversal | System.Globalization.DateTimeStyles.AdjustToUniversal, out expiry) && expiry > DateTime.UtcNow)
                    { result.HasActiveToken = true; result.ExpiresAt = expiry; }
                }
            }
            return result;
        }
        internal static void Atomic(string file, byte[] bytes)
        {
            NoReparse(file); string temporary = file + ".pending-" + Guid.NewGuid().ToString("N");
            try { using (FileStream stream = new FileStream(temporary, FileMode.CreateNew, FileAccess.Write, FileShare.None)) { stream.Write(bytes, 0, bytes.Length); stream.Flush(true); } if (File.Exists(file)) File.Replace(temporary, file, null); else File.Move(temporary, file); }
            finally { if (File.Exists(temporary)) File.Delete(temporary); }
        }
        internal static void AtomicJson(string file, object value) { Atomic(file, Utf8.GetBytes(Json.Serialize(value) + "\n")); }
        internal static void Restore(string file, byte[] before) { if (before != null) Atomic(file, before); else if (File.Exists(file)) { NoReparse(file); File.Delete(file); } }
        internal static bool RootFile(string relative) { return relative == "OfficeWorkspace.exe" || relative == "Uninstall.exe"; }
        internal static bool ReleaseId(string value) { return Regex.IsMatch(value ?? "", @"^[0-9]+\.[0-9]+\.[0-9]+-[a-f0-9]{12,64}$"); }
        internal static Dictionary<string, object> ReadInstall(string root)
        {
            Dictionary<string, object> state = ReadObject(Path.Combine(root, "install-state.json"));
            Require(Text(state, "format") == StateFormat && Text(state, "appId") == AppId && EqualPath(Text(state, "installDir"), root), "This folder is not a recognized Office Workspace installation.");
            foreach (object item in ArrayValue(state, "releases")) Require(item is string && ReleaseId((string)item), "An installed release identifier is invalid.");
            return state;
        }
        internal static void ValidateLayout(string root, string data)
        {
            Require(!EqualPath(root, data) && !Under(root, data) && !Under(data, root), "Application files and office data must use separate folders."); NoReparse(root); NoReparse(data);
        }
        internal static string RegisteredRoot()
        {
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(RegistryPath))
            {
                if (key == null) return null;
                string root = Full(Convert.ToString(key.GetValue("InstallLocation", null, RegistryValueOptions.DoNotExpandEnvironmentNames)));
                ReadInstall(root); return root;
            }
        }
        internal static string InstallLocation(string value, string data)
        {
            Require(!String.IsNullOrWhiteSpace(value) && Regex.IsMatch(value, @"^[A-Za-z]:[\\/]"), "مسیر کامل یک پوشه روی درایو محلی را انتخاب کنید. / Choose a full folder path on a local drive.");
            foreach (string part in value.Substring(3).Split(new char[] { '\\', '/' }, StringSplitOptions.RemoveEmptyEntries))
                Require(!part.EndsWith(".", StringComparison.Ordinal) && !part.EndsWith(" ", StringComparison.Ordinal) && part.IndexOfAny(Path.GetInvalidFileNameChars()) < 0 && !Regex.IsMatch(part.Split('.')[0], @"^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$", RegexOptions.IgnoreCase), "نام پوشه نصب معتبر نیست. / The installation folder name is invalid.");
            string root = Full(value);
            ValidateLayout(root, data); Require(!File.Exists(root), "مسیر نصب باید پوشه باشد. / The installation location must be a folder.");
            DriveInfo drive = new DriveInfo(Path.GetPathRoot(root));
            Require(drive.IsReady && (drive.DriveType == DriveType.Fixed || drive.DriveType == DriveType.Removable), "یک درایو محلی متصل و آماده انتخاب کنید؛ مسیر شبکه پشتیبانی نمی‌شود. / Choose an available local drive; network locations are not supported.");
            return root;
        }
        internal static void CheckInstallWritable(string root)
        {
            string probe = null;
            try
            {
                NoReparse(root); Directory.CreateDirectory(root); NoReparse(root);
                probe = Path.Combine(root, ".install-write-" + Guid.NewGuid().ToString("N"));
                using (FileStream stream = new FileStream(probe, FileMode.CreateNew, FileAccess.Write, FileShare.None)) { stream.WriteByte(0); }
            }
            catch (UnauthorizedAccessException) { throw new InvalidOperationException("اجازه نوشتن در پوشه انتخاب‌شده را ندارید؛ پوشه دیگری انتخاب کنید. / You do not have write access to this folder. Choose another folder."); }
            finally { if (probe != null && File.Exists(probe)) { NoReparse(probe); File.Delete(probe); } }
        }
        internal static void ValidatePointer(Dictionary<string, object> current, string root, string[] releases)
        {
            string id = Text(current, "releaseId"); Require(ReleaseId(id) && releases.Contains(id, StringComparer.Ordinal), "The active release is not recognized.");
            Require(Text(current, "relativePath") == "versions/" + id && Regex.IsMatch(Text(current, "version"), @"^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?$"), "The active release pointer is invalid.");
            NoReparse(Path.Combine(root, "versions", id));
        }
        internal static Dictionary<string, PackageFile> ManifestFiles(Dictionary<string, object> manifest)
        {
            Require(Text(manifest, "format") == "office-workspace-windows-release" && Convert.ToInt32(manifest["manifestVersion"]) == 1, "The release manifest is unsupported.");
            Require(ReleaseId(Text(manifest, "releaseId")), "The release identifier is invalid.");
            Require(Regex.IsMatch(Text(manifest, "version"), @"^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][A-Za-z0-9.-]+)?$"), "The release version is invalid.");
            Dictionary<string, object> runtime = Object(manifest["runtime"]); Require(Text(runtime, "architecture") == "x64", "This installer requires a Windows x64 runtime.");
            Dictionary<string, PackageFile> files = new Dictionary<string, PackageFile>(StringComparer.OrdinalIgnoreCase); long total = 0;
            object[] list = ArrayValue(manifest, "files"); Require(list.Length > 4 && list.Length <= 10000, "The release inventory is invalid.");
            foreach (object item in list)
            {
                Dictionary<string, object> entry = Object(item); string relative = Text(entry, "path"), sha = Text(entry, "sha256"); long size = Convert.ToInt64(entry["size"]);
                Require(ValidRelative(relative) && Regex.IsMatch(sha, "^[a-f0-9]{64}$") && size >= 0 && size <= 512L * 1024 * 1024 && !files.ContainsKey(relative), "The release inventory contains an invalid or duplicate file.");
                files.Add(relative, new PackageFile { Path = relative, Size = size, Sha256 = sha }); total += size;
            }
            Require(total < 1024L * 1024 * 1024 && files.ContainsKey("OfficeWorkspace.exe") && files.ContainsKey("Uninstall.exe") && files.ContainsKey("runtime/node.exe") && files.ContainsKey("app/server.cjs") && files.ContainsKey("app/package.json"), "The package is incomplete or too large.");
            return files;
        }
        internal static void VerifyFile(string file, PackageFile expected) { NoReparse(file); Require(File.Exists(file) && new FileInfo(file).Length == expected.Size && ShaFile(file) == expected.Sha256, "An installed file is missing or changed: " + expected.Path); }
        internal static string[] ShortcutPaths()
        {
            return new string[] { Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "Mohsen Karami", ProductName + ".lnk"), Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), ProductName + ".lnk") };
        }
        internal static void CreateShortcut(string shortcutPath, string root)
        {
            NoReparse(shortcutPath); Directory.CreateDirectory(Path.GetDirectoryName(shortcutPath)); object shell = null, shortcut = null;
            try
            {
                shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true));
                shortcut = shell.GetType().InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { shortcutPath }); Type type = shortcut.GetType();
                type.InvokeMember("TargetPath", BindingFlags.SetProperty, null, shortcut, new object[] { Path.Combine(root, "OfficeWorkspace.exe") });
                type.InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, shortcut, new object[] { root });
                type.InvokeMember("Description", BindingFlags.SetProperty, null, shortcut, new object[] { ProductName + " — local architecture office management" });
                type.InvokeMember("IconLocation", BindingFlags.SetProperty, null, shortcut, new object[] { Path.Combine(root, "OfficeWorkspace.exe") + ",0" });
                type.InvokeMember("Save", BindingFlags.InvokeMethod, null, shortcut, new object[0]);
            }
            finally { if (shortcut != null) Marshal.FinalReleaseComObject(shortcut); if (shell != null) Marshal.FinalReleaseComObject(shell); }
        }
        internal static bool ShortcutOwned(string shortcutPath, string root)
        {
            if (!File.Exists(shortcutPath)) return false; NoReparse(shortcutPath); object shell = null, shortcut = null;
            try
            {
                shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell", true)); shortcut = shell.GetType().InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { shortcutPath });
                string target = Convert.ToString(shortcut.GetType().InvokeMember("TargetPath", BindingFlags.GetProperty, null, shortcut, null)); return EqualPath(target, Path.Combine(root, "OfficeWorkspace.exe"));
            }
            finally { if (shortcut != null) Marshal.FinalReleaseComObject(shortcut); if (shell != null) Marshal.FinalReleaseComObject(shell); }
        }
        internal static void RemoveEmptyDirectories(string root)
        {
            NoReparse(root); if (!Directory.Exists(root)) return;
            foreach (string dir in Directory.GetDirectories(root)) { NoReparse(dir); RemoveEmptyDirectories(dir); }
            if (!Directory.EnumerateFileSystemEntries(root).Any()) Directory.Delete(root, false);
        }
        internal static void RemoveOwnedFiles(string root, IEnumerable<string> paths)
        {
            foreach (string path in paths.OrderByDescending(p => p.Length)) { Require(Under(path, root), "Refused cleanup outside the owned package folder."); NoReparse(path); if (File.Exists(path)) File.Delete(path); }
            RemoveEmptyDirectories(root);
        }
        internal static byte[] ReadIfExists(string file) { NoReparse(file); return File.Exists(file) ? File.ReadAllBytes(file) : null; }
        internal static bool TrySettingsPort(string root, out int port) { string ignored; return TrySettings(root, out port, out ignored); }
        internal static bool TrySettings(string root, out int port, out string bind)
        {
            port = 4174; bind = "lan"; string file = Path.Combine(root, "desktop-settings.json"); if (!File.Exists(file)) return false;
            Dictionary<string, object> settings = ReadObject(file); object rawVersion = null, rawPort = null;
            Require((settings.Count == 3 || settings.Count == 4) && Text(settings, "format") == "office-workspace-desktop-settings" && settings.TryGetValue("version", out rawVersion) && rawVersion is int && ((int)rawVersion == 1 || (int)rawVersion == 2) && settings.TryGetValue("port", out rawPort) && rawPort is int, "Desktop settings are invalid; installation was not changed.");
            port = (int)settings["port"]; Require(port >= 1024 && port <= 65535, "The saved server port is outside 1024–65535.");
            if ((int)rawVersion == 1) { bind = "loopback"; return true; }
            object rawBind; Require(settings.TryGetValue("bind", out rawBind) && rawBind is string && ((string)rawBind == "loopback" || (string)rawBind == "lan"), "The saved server binding is invalid."); bind = (string)rawBind; return true;
        }
        internal static void CheckPortAvailable(int port, string bind = "loopback")
        {
            Require(port >= 1024 && port <= 65535, "شماره پورت باید بین 1024 و 65535 باشد. / Server port must be between 1024 and 65535.");
            Require(bind == "loopback" || bind == "lan", "Server binding is invalid.");
            TcpListener listener = new TcpListener(bind == "lan" ? IPAddress.Any : IPAddress.Loopback, port);
            try { listener.Server.ExclusiveAddressUse = true; listener.Start(); }
            catch (SocketException) { throw new InvalidOperationException("پورت " + port + " در دسترس نیست؛ شماره دیگری انتخاب کنید. / Port " + port + " is unavailable. Choose another port and try again."); }
            finally { listener.Stop(); }
        }
        internal static void Emit(object value) { Console.WriteLine(Json.Serialize(value)); }
    }
    internal sealed class SetupTokenState { internal bool OwnerExists, HasActiveToken; internal DateTime ExpiresAt; }
    internal sealed class SetupTokenProvision { internal string Token; internal DateTime ExpiresAt; internal bool NeedsCopyConfirmation, ExistingActiveToken, SetupCompleted; }
    internal sealed class PackageFile { internal string Path; internal long Size; internal string Sha256; }
    internal sealed class Options
    {
        internal bool Silent, Diagnostics, NoShortcuts, NoRegistry, PortSpecified, BindSpecified, RootSpecified; internal int Port = 4174; internal string Bind = "lan"; internal string Root = PackageCommon.DefaultRoot, Data = PackageCommon.DefaultData, ExistingRoot;
        internal static Options Parse(string[] args, bool inheritPort = true)
        {
            Options options = new Options();
            for (int i = 0; i < args.Length; i++)
            {
                switch (args[i])
                {
                    case "--silent": options.Silent = true; break;
                    case "--diagnostics": options.Diagnostics = true; break;
                    case "--no-shortcuts": options.NoShortcuts = true; break;
                    case "--no-registry": options.NoRegistry = true; break;
                    case "--install-dir": PackageCommon.Require(!options.RootSpecified && i + 1 < args.Length, "Missing or duplicate installation directory."); options.Root = args[++i]; options.RootSpecified = true; break;
                    case "--data-dir": PackageCommon.Require(i + 1 < args.Length, "Missing test data directory."); options.Data = args[++i]; break;
                    case "--port": int port; PackageCommon.Require(!options.PortSpecified && i + 1 < args.Length && Int32.TryParse(args[++i], out port) && port >= 1024 && port <= 65535, "Server port must be an integer between 1024 and 65535."); options.Port = Int32.Parse(args[i]); options.PortSpecified = true; break;
                    case "--bind": PackageCommon.Require(!options.BindSpecified && i + 1 < args.Length && (args[i + 1] == "lan" || args[i + 1] == "loopback"), "Server binding must be lan or loopback."); options.Bind = args[++i]; options.BindSpecified = true; break;
                    default: throw new InvalidOperationException("Unknown installer argument: " + args[i]);
                }
            }
            options.Data = PackageCommon.Full(options.Data);
            PackageCommon.Require(options.Diagnostics || PackageCommon.EqualPath(options.Data, PackageCommon.DefaultData), "Custom office data paths require explicit diagnostics mode.");
            PackageCommon.Require(!options.Diagnostics || (options.NoShortcuts && options.NoRegistry), "Diagnostics mode requires --no-shortcuts and --no-registry.");
            if (!options.Diagnostics)
            {
                options.ExistingRoot = PackageCommon.RegisteredRoot();
                if (options.ExistingRoot == null && File.Exists(Path.Combine(PackageCommon.DefaultRoot, "install-state.json"))) { PackageCommon.ReadInstall(PackageCommon.DefaultRoot); options.ExistingRoot = PackageCommon.DefaultRoot; }
                if (options.ExistingRoot != null)
                {
                    PackageCommon.Require(!options.RootSpecified || PackageCommon.EqualPath(options.Root, options.ExistingRoot), "برای به‌روزرسانی همان محل نصب قبلی را استفاده کنید. جابه‌جایی نصب از این صفحه انجام نمی‌شود. / Updates must use the existing installation folder. Moving an installation is not supported here.");
                    options.Root = options.ExistingRoot;
                }
            }
            options.Root = PackageCommon.InstallLocation(options.Root, options.Data);
            PackageCommon.ValidateLayout(options.Root, options.Data); int savedPort; string savedBind; if (inheritPort && (!options.PortSpecified || !options.BindSpecified) && PackageCommon.TrySettings(options.Root, out savedPort, out savedBind)) { if (!options.PortSpecified) options.Port = savedPort; if (!options.BindSpecified) options.Bind = savedBind; } return options;
        }
    }
    internal sealed class RegistryValue { internal object Value; internal RegistryValueKind Kind; }
    internal sealed class RegistrySnapshot
    {
        private bool exists; private Dictionary<string, RegistryValue> entries = new Dictionary<string, RegistryValue>();
        internal static RegistrySnapshot Capture(string root)
        {
            RegistrySnapshot snapshot = new RegistrySnapshot();
            using (RegistryKey key = Registry.CurrentUser.OpenSubKey(PackageCommon.RegistryPath))
            {
                if (key == null) return snapshot; snapshot.exists = true;
                PackageCommon.Require(PackageCommon.EqualPath(Convert.ToString(key.GetValue("InstallLocation")), root), "A different installation already owns the Windows uninstall entry.");
                foreach (string name in key.GetValueNames()) snapshot.entries.Add(name, new RegistryValue { Value = key.GetValue(name, null, RegistryValueOptions.DoNotExpandEnvironmentNames), Kind = key.GetValueKind(name) });
            }
            return snapshot;
        }
        internal void Restore()
        {
            if (!exists) { Registry.CurrentUser.DeleteSubKeyTree(PackageCommon.RegistryPath, false); return; }
            using (RegistryKey key = Registry.CurrentUser.CreateSubKey(PackageCommon.RegistryPath)) { foreach (string name in key.GetValueNames()) key.DeleteValue(name); foreach (KeyValuePair<string, RegistryValue> item in entries) key.SetValue(item.Key, item.Value.Value, item.Value.Kind); }
        }
    }
    internal static class SetupProgram
    {
        internal static Dictionary<string, object> Manifest; internal static byte[] ManifestBytes;
        [STAThread]
        private static int Main(string[] args)
        {
            bool silent = args.Contains("--silent");
            try
            {
                Options options = Options.Parse(args); PackageCommon.Require(!options.Silent || !options.Diagnostics || options.PortSpecified, "Silent diagnostic installation requires an explicit --port."); PackageCommon.Require(Environment.Is64BitOperatingSystem, "Windows 64-bit is required.");
                using (Stream resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("release-manifest.json"))
                { PackageCommon.Require(resource != null && resource.Length <= 2 * 1024 * 1024, "The embedded release manifest is missing."); using (MemoryStream bytes = new MemoryStream()) { resource.CopyTo(bytes); ManifestBytes = bytes.ToArray(); } }
                Manifest = PackageCommon.Object(PackageCommon.Json.DeserializeObject(PackageCommon.Utf8.GetString(ManifestBytes))); PackageCommon.ManifestFiles(Manifest);
                if (options.Silent)
                {
                    PackageCommon.Require(options.Diagnostics || options.ExistingRoot != null, "A first installation must be completed interactively so the one-time setup code can be copied and confirmed.");
                    Install(options, null); return 0;
                }
                Application.EnableVisualStyles(); Application.SetCompatibleTextRenderingDefault(false); Application.Run(new SetupForm(options)); return 0;
            }
            catch (Exception error) { if (silent) PackageCommon.Emit(new { ok = false, error = error.Message }); else MessageBox.Show(error.Message, PackageCommon.ProductName, MessageBoxButtons.OK, MessageBoxIcon.Error); return 1; }
        }
        internal static void Install(Options options, Action<string> progress, SetupTokenProvision setupProvision = null)
        {
            Mutex mutex = null; string root = options.Root, stage = null, releaseRoot = null; bool newRelease = false, stateChanged = false, pointerChanged = false, registryTouched = false, settingsChanged = false, setupTokenChanged = false;
            Dictionary<string, byte[]> rootBefore = new Dictionary<string, byte[]>(StringComparer.OrdinalIgnoreCase), shortcutBefore = new Dictionary<string, byte[]>(); RegistrySnapshot registry = null;
            byte[] beforeCurrent = null, beforeState = null, beforeSettings = null, beforeSetupToken = null; List<string> stageFiles = new List<string>();
            try
            {
                mutex = PackageCommon.Acquire(options.Data);
                PackageCommon.Require(PackageCommon.EqualPath(root, PackageCommon.InstallLocation(root, options.Data)), "The installation folder changed.");
                if (setupProvision != null)
                {
                    SetupTokenState setup = PackageCommon.ReadSetupTokenState(options.Data);
                    if (setup.OwnerExists) setupProvision.SetupCompleted = true;
                    else if (setup.HasActiveToken) { setupProvision.ExistingActiveToken = true; setupProvision.ExpiresAt = setup.ExpiresAt; }
                    else { setupProvision.Token = NewSetupToken(); setupProvision.ExpiresAt = DateTime.UtcNow.AddMinutes(30); setupProvision.NeedsCopyConfirmation = true; }
                }
                if (!options.NoRegistry) registry = RegistrySnapshot.Capture(root);
                // Check under the same writer mutex, before creating/changing installation files.
                int savedPort = 4174; string savedBind = options.Bind; if ((!options.PortSpecified || !options.BindSpecified) && PackageCommon.TrySettings(root, out savedPort, out savedBind)) { if (!options.PortSpecified) options.Port = savedPort; if (!options.BindSpecified) options.Bind = savedBind; } PackageCommon.CheckPortAvailable(options.Port, options.Bind);
                Dictionary<string, PackageFile> files = PackageCommon.ManifestFiles(Manifest); string id = PackageCommon.Text(Manifest, "releaseId"), version = PackageCommon.Text(Manifest, "version");
                int longestFile = files.Keys.Max(path => path.Length);
                PackageCommon.Require(root.Length + 1 + Math.Max(42, ("versions/" + id + "/").Length) + longestFile < 248, "مسیر نصب بیش از حد طولانی است؛ پوشه‌ای کوتاه‌تر انتخاب کنید. / The installation path is too long. Choose a shorter folder path.");
                Dictionary<string, object> previous = null; string[] releases = new string[0];
                if (Directory.Exists(root) && Directory.EnumerateFileSystemEntries(root).Any())
                {
                    previous = PackageCommon.ReadInstall(root); PackageCommon.Require(PackageCommon.EqualPath(PackageCommon.Text(previous, "dataDir"), options.Data), "This installation belongs to a different data directory.");
                    releases = PackageCommon.ArrayValue(previous, "releases").Cast<string>().ToArray(); PackageCommon.ValidatePointer(PackageCommon.ReadObject(Path.Combine(root, "current.json")), root, releases);
                    HashSet<string> installedBootstrap = new HashSet<string>(StringComparer.Ordinal);
                    foreach (object entry in PackageCommon.ArrayValue(previous, "rootFiles")) { Dictionary<string, object> record = PackageCommon.Object(entry); string relative = PackageCommon.Text(record, "path"); PackageCommon.Require(PackageCommon.RootFile(relative) && installedBootstrap.Add(relative), "Invalid installed root file."); PackageCommon.VerifyFile(PackageCommon.FilePath(root, relative), new PackageFile { Path = relative, Size = Convert.ToInt64(record["size"]), Sha256 = PackageCommon.Text(record, "sha256") }); }
                    PackageCommon.Require(installedBootstrap.SetEquals(new string[] { "OfficeWorkspace.exe", "Uninstall.exe" }), "The installed bootstrap inventory is incomplete.");
                }
                PackageCommon.CheckInstallWritable(root);
                beforeCurrent = PackageCommon.ReadIfExists(Path.Combine(root, "current.json")); beforeState = PackageCommon.ReadIfExists(Path.Combine(root, "install-state.json")); beforeSettings = PackageCommon.ReadIfExists(Path.Combine(root, "desktop-settings.json"));
                if (beforeSettings != null) PackageCommon.TrySettings(root, out savedPort, out savedBind);
                foreach (string name in new string[] { "OfficeWorkspace.exe", "Uninstall.exe" }) rootBefore.Add(name, PackageCommon.ReadIfExists(Path.Combine(root, name)));
                if (!options.NoShortcuts) foreach (string shortcut in PackageCommon.ShortcutPaths()) { byte[] before = PackageCommon.ReadIfExists(shortcut); PackageCommon.Require(before == null || PackageCommon.ShortcutOwned(shortcut, root), "A different application owns the requested shortcut."); shortcutBefore.Add(shortcut, before); }
                long total = files.Values.Sum(f => f.Size); DriveInfo drive = new DriveInfo(Path.GetPathRoot(root)); PackageCommon.Require(drive.AvailableFreeSpace > total * 2 + 32L * 1024 * 1024, "Not enough free disk space for a safe installation.");
                stage = Path.Combine(root, ".install-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(stage); if (progress != null) progress("در حال بررسی و استخراج فایل‌ها… / Verifying package files…");
                using (Stream resource = Assembly.GetExecutingAssembly().GetManifestResourceStream("payload.zip"))
                {
                    PackageCommon.Require(resource != null && resource.Length < 1024L * 1024 * 1024, "The embedded package is missing or too large.");
                    using (ZipArchive zip = new ZipArchive(resource, ZipArchiveMode.Read, false))
                    {
                        PackageCommon.Require(zip.Entries.Count == files.Count, "The package inventory does not match its manifest."); HashSet<string> found = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
                        foreach (ZipArchiveEntry entry in zip.Entries)
                        {
                            PackageFile expected; PackageCommon.Require(PackageCommon.ValidRelative(entry.FullName) && files.TryGetValue(entry.FullName, out expected) && found.Add(entry.FullName), "The package contains an unlisted or duplicate entry."); expected = files[entry.FullName];
                            PackageCommon.Require(entry.Length == expected.Size && ((entry.ExternalAttributes >> 16) & 0xf000) != 0xa000 && (entry.ExternalAttributes & 0x400) == 0, "The package contains a link or inconsistent file size.");
                            string target = PackageCommon.FilePath(stage, expected.Path); Directory.CreateDirectory(Path.GetDirectoryName(target)); PackageCommon.NoReparse(target); stageFiles.Add(target);
                            using (Stream input = entry.Open()) using (FileStream output = new FileStream(target, FileMode.CreateNew, FileAccess.Write, FileShare.None))
                            {
                                byte[] buffer = new byte[64 * 1024]; long copied = 0; int read;
                                while ((read = input.Read(buffer, 0, buffer.Length)) != 0) { copied += read; PackageCommon.Require(copied <= expected.Size, "A package file exceeds its declared size."); output.Write(buffer, 0, read); }
                                PackageCommon.Require(copied == expected.Size, "A package file is truncated."); output.Flush(true);
                            }
                            PackageCommon.VerifyFile(target, expected);
                        }
                    }
                }
                // Only verified immutable code enters a version folder. Office data is never read here.
                string versions = Path.Combine(root, "versions"); PackageCommon.NoReparse(versions); Directory.CreateDirectory(versions); releaseRoot = Path.Combine(versions, id); PackageCommon.NoReparse(releaseRoot);
                if (Directory.Exists(releaseRoot))
                {
                    byte[] installedManifest = File.ReadAllBytes(Path.Combine(releaseRoot, "release-manifest.json")); PackageCommon.Require(installedManifest.SequenceEqual(ManifestBytes), "The existing release manifest differs; installation was not changed.");
                    foreach (PackageFile file in files.Values.Where(f => !PackageCommon.RootFile(f.Path))) PackageCommon.VerifyFile(PackageCommon.FilePath(releaseRoot, file.Path), file);
                }
                else
                {
                    string manifestTarget = Path.Combine(stage, "release-manifest.json"); File.WriteAllBytes(manifestTarget, ManifestBytes); stageFiles.Add(manifestTarget);
                    // Bootstrap binaries stay at the installation root, and are excluded from the version payload.
                    string releaseStage = Path.Combine(root, ".release-" + Guid.NewGuid().ToString("N")); Directory.CreateDirectory(releaseStage);
                    try
                    {
                        foreach (string name in new string[] { "app", "runtime", "licenses" }) { string source = Path.Combine(stage, name); if (Directory.Exists(source)) Directory.Move(source, Path.Combine(releaseStage, name)); }
                        File.Move(manifestTarget, Path.Combine(releaseStage, "release-manifest.json")); Directory.Move(releaseStage, releaseRoot); newRelease = true;
                    }
                    catch { if (Directory.Exists(releaseStage)) { List<string> known = files.Values.Where(f => !PackageCommon.RootFile(f.Path)).Select(f => PackageCommon.FilePath(releaseStage, f.Path)).ToList(); known.Add(Path.Combine(releaseStage, "release-manifest.json")); PackageCommon.RemoveOwnedFiles(releaseStage, known); } throw; }
                }
                if (progress != null) progress("در حال ثبت نسخه و میان‌برها… / Activating the verified release…");
                foreach (string name in new string[] { "OfficeWorkspace.exe", "Uninstall.exe" }) PackageCommon.Atomic(Path.Combine(root, name), File.ReadAllBytes(Path.Combine(stage, name)));
                string[] allReleases = releases.Concat(new string[] { id }).Distinct(StringComparer.Ordinal).ToArray();
                object state = new { format = PackageCommon.StateFormat, appId = PackageCommon.AppId, installDir = root, dataDir = options.Data, releases = allReleases, noShortcuts = options.NoShortcuts, noRegistry = options.NoRegistry, rootFiles = files.Values.Where(f => PackageCommon.RootFile(f.Path)).Select(f => new { path = f.Path, size = f.Size, sha256 = f.Sha256 }).ToArray() };
                PackageCommon.AtomicJson(Path.Combine(root, "install-state.json"), state); stateChanged = true;
                if (!options.NoShortcuts) foreach (string shortcut in shortcutBefore.Keys) PackageCommon.CreateShortcut(shortcut, root);
                if (!options.NoRegistry)
                {
                    registryTouched = true;
                    using (RegistryKey key = Registry.CurrentUser.CreateSubKey(PackageCommon.RegistryPath))
                    {
                        Dictionary<string, object> product = PackageCommon.Object(Manifest["product"]);
                        key.SetValue("DisplayName", PackageCommon.Text(product, "name")); key.SetValue("DisplayVersion", version); key.SetValue("Publisher", PackageCommon.Text(product, "publisher")); key.SetValue("InstallLocation", root);
                        key.SetValue("DisplayIcon", Path.Combine(root, "OfficeWorkspace.exe") + ",0"); key.SetValue("UninstallString", "\"" + Path.Combine(root, "Uninstall.exe") + "\""); key.SetValue("NoModify", 1, RegistryValueKind.DWord); key.SetValue("NoRepair", 1, RegistryValueKind.DWord); key.SetValue("EstimatedSize", (int)Math.Ceiling(total / 1024.0), RegistryValueKind.DWord);
                    }
                }
                if (beforeSettings == null || savedPort != options.Port || savedBind != options.Bind) { PackageCommon.AtomicJson(Path.Combine(root, "desktop-settings.json"), new { format = "office-workspace-desktop-settings", version = 2, port = options.Port, bind = options.Bind }); settingsChanged = true; }
                PackageCommon.AtomicJson(Path.Combine(root, "current.json"), new { version = version, relativePath = "versions/" + id, releaseId = id }); pointerChanged = true;
                if (setupProvision != null && setupProvision.Token != null)
                {
                    string seed = Path.Combine(options.Data, "setup-token.json"); Directory.CreateDirectory(options.Data); PackageCommon.NoReparse(options.Data);
                    beforeSetupToken = PackageCommon.ReadIfExists(seed);
                    PackageCommon.AtomicJson(seed, new { format = "office-workspace-setup-token", version = 1, hash = PackageCommon.Sha(PackageCommon.Utf8.GetBytes(setupProvision.Token)), expiresAt = setupProvision.ExpiresAt.ToUniversalTime().ToString("o") }); setupTokenChanged = true;
                }
                if (options.Silent) PackageCommon.Emit(new { ok = true, action = "installed", version = version, releaseId = id, port = options.Port, installDir = root, dataPreserved = true, restartRequired = false });
            }
            catch
            {
                // Roll back only paths this invocation owned or changed; never delete office data.
                if (pointerChanged) PackageCommon.Restore(Path.Combine(root, "current.json"), beforeCurrent);
                if (settingsChanged) PackageCommon.Restore(Path.Combine(root, "desktop-settings.json"), beforeSettings);
                if (stateChanged) PackageCommon.Restore(Path.Combine(root, "install-state.json"), beforeState);
                if (setupTokenChanged) PackageCommon.Restore(Path.Combine(options.Data, "setup-token.json"), beforeSetupToken);
                foreach (KeyValuePair<string, byte[]> item in rootBefore) PackageCommon.Restore(Path.Combine(root, item.Key), item.Value);
                foreach (KeyValuePair<string, byte[]> item in shortcutBefore) PackageCommon.Restore(item.Key, item.Value);
                if (registryTouched && registry != null) registry.Restore();
                if (newRelease && Directory.Exists(releaseRoot)) { List<string> known = PackageCommon.ManifestFiles(Manifest).Values.Where(f => !PackageCommon.RootFile(f.Path)).Select(f => PackageCommon.FilePath(releaseRoot, f.Path)).ToList(); known.Add(Path.Combine(releaseRoot, "release-manifest.json")); PackageCommon.RemoveOwnedFiles(releaseRoot, known); }
                throw;
            }
            finally
            {
                try { if (stage != null && Directory.Exists(stage)) PackageCommon.RemoveOwnedFiles(stage, stageFiles); } finally { PackageCommon.Release(mutex); }
            }
        }
        internal static string NewSetupToken()
        {
            byte[] bytes = new byte[32]; using (RandomNumberGenerator random = RandomNumberGenerator.Create()) random.GetBytes(bytes);
            try { return BitConverter.ToString(bytes).Replace("-", "").ToLowerInvariant(); } finally { Array.Clear(bytes, 0, bytes.Length); }
        }
    }
    internal sealed class SetupForm : Form
    {
        private readonly Options options; private readonly Button install = new Button(), close = new Button(), browse = new Button(), copyToken = new Button(); private readonly Label status = new Label(), tokenTitle = new Label(), tokenHelp = new Label(), tokenExpiry = new Label(); private readonly ProgressBar progress = new ProgressBar(); private readonly CheckBox launch = new CheckBox(), lanAccess = new CheckBox(), confirmTokenCopied = new CheckBox(); private readonly NumericUpDown portInput = new NumericUpDown(); private readonly TextBox folderInput = new TextBox(), tokenValue = new TextBox(); private bool busy, installed, tokenStage;
        internal SetupForm(Options value)
        {
            options = value; Text = PackageCommon.ProductName + " — Setup"; ClientSize = new Size(650, 585); MinimumSize = new Size(670, 625); MaximumSize = new Size(670, 625); StartPosition = FormStartPosition.CenterScreen; BackColor = Color.FromArgb(247, 250, 252); Font = new Font("Segoe UI", 10); MaximizeBox = false; AutoScaleMode = AutoScaleMode.Dpi;
            Label title = new Label { Text = PackageCommon.ProductName, Font = new Font("Segoe UI", 19, FontStyle.Bold), AutoSize = false, Bounds = new Rectangle(30, 25, 590, 46), TextAlign = ContentAlignment.MiddleRight, ForeColor = Color.FromArgb(24, 56, 70) };
            Label english = new Label { Text = PackageCommon.Text(PackageCommon.Object(SetupProgram.Manifest["product"]), "name") + "  ·  " + PackageCommon.Text(SetupProgram.Manifest, "version"), Bounds = new Rectangle(30, 78, 590, 28), TextAlign = ContentAlignment.MiddleRight };
            Label description = new Label { Text = "برنامه و پیش‌نیاز اجرای آن روی این رایانه نصب می‌شوند.\nاطلاعات دفتر، اسناد و نسخه‌های پشتیبان جداگانه نگهداری می‌شوند.\nنصب و به‌روزرسانی اطلاعات دفتر شما را حذف نمی‌کند.", Bounds = new Rectangle(30, 124, 590, 87), RightToLeft = RightToLeft.Yes, TextAlign = ContentAlignment.TopRight };
            Label folder = new Label { Text = "محل نصب برنامه / Installation folder", Bounds = new Rectangle(30, 211, 590, 26), TextAlign = ContentAlignment.MiddleRight, RightToLeft = RightToLeft.Yes };
            folderInput.Text = options.Root; folderInput.Bounds = new Rectangle(30, 242, 466, 30); folderInput.RightToLeft = RightToLeft.No; folderInput.ReadOnly = options.ExistingRoot != null; folderInput.AccessibleName = "محل نصب برنامه / Installation folder";
            browse.Text = "انتخاب / Browse"; browse.Bounds = new Rectangle(508, 240, 112, 33); browse.Enabled = options.ExistingRoot == null;
            browse.Click += delegate
            {
                using (FolderBrowserDialog picker = new FolderBrowserDialog { Description = "پوشه خالی یا جدید محل نصب را انتخاب کنید. / Choose an empty or new installation folder.", RootFolder = Environment.SpecialFolder.MyComputer, ShowNewFolderButton = true })
                {
                    string selected = folderInput.Text;
                    try { while (!String.IsNullOrEmpty(selected) && !Directory.Exists(selected)) selected = Path.GetDirectoryName(selected); if (!String.IsNullOrEmpty(selected)) picker.SelectedPath = selected; } catch (ArgumentException) { }
                    if (picker.ShowDialog(this) == DialogResult.OK)
                    {
                        selected = picker.SelectedPath;
                        if (String.Equals(Path.GetPathRoot(selected), selected, StringComparison.OrdinalIgnoreCase)) selected = Path.Combine(selected, "OfficeWorkspace");
                        folderInput.Text = selected;
                    }
                }
            };
            Label folderHelp = new Label { Text = options.ExistingRoot == null ? "درایو و پوشه دلخواه را انتخاب یا وارد کنید؛ پوشه باید خالی یا نصب قبلی برنامه باشد.\nOffice data stays in its separate folder; choose a writable local folder." : "نصب قبلی شناسایی شد؛ به‌روزرسانی در همین پوشه انجام می‌شود.\nExisting installation found; its folder is kept for a safe update.", Bounds = new Rectangle(30, 281, 590, 50), ForeColor = Color.FromArgb(83, 104, 113), TextAlign = ContentAlignment.TopRight, RightToLeft = RightToLeft.Yes };
            Label portLabel = new Label { Text = "پورت سرور / Server port", Bounds = new Rectangle(285, 339, 335, 28), TextAlign = ContentAlignment.MiddleRight, RightToLeft = RightToLeft.Yes };
            portInput.Bounds = new Rectangle(30, 340, 160, 30); portInput.Minimum = 1024; portInput.Maximum = 65535; portInput.Value = options.Port; portInput.ThousandsSeparator = false; portInput.RightToLeft = RightToLeft.No; portInput.DecimalPlaces = 0;
            portInput.ValueChanged += delegate { options.Port = Decimal.ToInt32(portInput.Value); options.PortSpecified = true; };
            lanAccess.Text = "دسترسی از شبکه محلی / Allow devices on the local network"; lanAccess.Bounds = new Rectangle(30, 376, 590, 30); lanAccess.Checked = options.Bind == "lan"; lanAccess.RightToLeft = RightToLeft.Yes; lanAccess.CheckedChanged += delegate { options.Bind = lanAccess.Checked ? "lan" : "loopback"; options.BindSpecified = true; };
            Label portHelp = new Label { Text = "LAN: سایر دستگاه‌های شبکه با IP این رایانه وصل می‌شوند · 1024–65535", Bounds = new Rectangle(30, 409, 590, 24), ForeColor = Color.FromArgb(83, 104, 113), TextAlign = ContentAlignment.MiddleRight };
            status.Bounds = new Rectangle(30, 445, 590, 46); status.TextAlign = ContentAlignment.MiddleRight; status.RightToLeft = RightToLeft.Yes;
            progress.Bounds = new Rectangle(30, 505, 590, 6); progress.Visible = false;
            install.Text = "نصب / Install"; install.Bounds = new Rectangle(450, 530, 170, 38); install.BackColor = Color.FromArgb(20, 114, 126); install.ForeColor = Color.White; install.FlatStyle = FlatStyle.Flat;
            close.Text = "انصراف / Cancel"; close.Bounds = new Rectangle(270, 530, 164, 38); close.Click += delegate { Close(); };
            launch.Text = "اجرای برنامه پس از بستن / Open application"; launch.Bounds = new Rectangle(30, 524, 400, 45); launch.Checked = true; launch.Visible = false;
            tokenTitle.Text = "کد یک‌بارمصرف راه‌اندازی مدیر"; tokenTitle.Font = new Font("Segoe UI", 17, FontStyle.Bold); tokenTitle.Bounds = new Rectangle(30, 105, 590, 42); tokenTitle.TextAlign = ContentAlignment.MiddleRight; tokenTitle.RightToLeft = RightToLeft.Yes; tokenTitle.Visible = false;
            tokenHelp.Text = "این کد را کپی و در جای امن نگهداری کنید. برای ساخت مدیر اولیه، آن را همراه نام کاربری و رمز در صفحه راه‌اندازی وارد کنید. کد فقط یک‌بار استفاده می‌شود."; tokenHelp.Bounds = new Rectangle(30, 155, 590, 58); tokenHelp.TextAlign = ContentAlignment.TopRight; tokenHelp.RightToLeft = RightToLeft.Yes; tokenHelp.Visible = false;
            tokenValue.Bounds = new Rectangle(30, 224, 440, 38); tokenValue.Font = new Font("Consolas", 14, FontStyle.Bold); tokenValue.RightToLeft = RightToLeft.No; tokenValue.ReadOnly = true; tokenValue.Visible = false; tokenValue.AccessibleName = "One-time administrator setup code";
            copyToken.Text = "کپی کد / Copy code"; copyToken.Bounds = new Rectangle(485, 224, 135, 38); copyToken.Visible = false;
            copyToken.Click += delegate { try { Clipboard.SetText(tokenValue.Text); confirmTokenCopied.Enabled = true; confirmTokenCopied.Focus(); } catch (Exception error) { MessageBox.Show(this, "کپی کد انجام نشد. دوباره تلاش کنید. / Could not copy the code. Please try again.\n" + error.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error); } };
            confirmTokenCopied.Text = "کد را کپی کردم و در جای امن نگه می‌دارم."; confirmTokenCopied.Bounds = new Rectangle(30, 280, 590, 34); confirmTokenCopied.RightToLeft = RightToLeft.Yes; confirmTokenCopied.Enabled = false; confirmTokenCopied.Visible = false;
            confirmTokenCopied.CheckedChanged += delegate { if (tokenStage) install.Enabled = confirmTokenCopied.Checked; };
            tokenExpiry.Bounds = new Rectangle(30, 322, 590, 30); tokenExpiry.TextAlign = ContentAlignment.MiddleRight; tokenExpiry.RightToLeft = RightToLeft.Yes; tokenExpiry.ForeColor = Color.FromArgb(83, 104, 113); tokenExpiry.Visible = false;
            Label tokenWarning = new Label { Text = "اعتبار کد ۳۰ دقیقه است. مقدار اصلی در فایل‌های برنامه ذخیره نمی‌شود؛ اگر کد منقضی یا گم شد، پس از پایان اعتبار نصب را دوباره اجرا کنید تا کد تازه صادر شود.", Bounds = new Rectangle(30, 360, 590, 48), TextAlign = ContentAlignment.TopRight, RightToLeft = RightToLeft.Yes, ForeColor = Color.FromArgb(83, 104, 113), Visible = false };
            install.Click += async delegate
            {
                if (installed) { Close(); return; }
                try { options.Root = PackageCommon.InstallLocation(folderInput.Text, options.Data); PackageCommon.Require(options.ExistingRoot == null || PackageCommon.EqualPath(options.Root, options.ExistingRoot), "The existing installation folder must be kept."); folderInput.Text = options.Root; }
                catch (Exception error) { MessageBox.Show(this, error.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error); folderInput.Focus(); return; }
                options.Port = Decimal.ToInt32(portInput.Value); options.PortSpecified = true; options.Bind = lanAccess.Checked ? "lan" : "loopback"; options.BindSpecified = true; busy = true; install.Enabled = false; close.Enabled = false; portInput.Enabled = false; lanAccess.Enabled = false; folderInput.Enabled = false; browse.Enabled = false; progress.Visible = true; progress.Style = ProgressBarStyle.Marquee;
                SetupTokenProvision provision = new SetupTokenProvision();
                try { await Task.Run(delegate { SetupProgram.Install(options, delegate(string message) { BeginInvoke((Action)delegate { status.Text = message; }); }, provision); }); installed = true; status.Text = "نصب کامل شد. / Installation completed."; progress.Style = ProgressBarStyle.Continuous; progress.Value = 100; close.Visible = false; launch.Visible = true; install.Text = "پایان / Finish"; if (provision.NeedsCopyConfirmation) ShowTokenPage(provision.Token, provision.ExpiresAt, tokenWarning); else if (provision.ExistingActiveToken) status.Text = "نصب کامل شد. کد قبلی تا " + provision.ExpiresAt.ToLocalTime().ToString("yyyy/MM/dd HH:mm") + " معتبر است. اگر کد را ندارید، پس از انقضا نصب را دوباره اجرا کنید تا کد تازه صادر شود. / The existing setup code remains valid until expiry; rerun the installer afterward to issue a new one."; }
                catch (Exception error) { status.Text = "نصب کامل نشد. / Installation failed."; MessageBox.Show(this, error.Message, Text, MessageBoxButtons.OK, MessageBoxIcon.Error); close.Enabled = true; progress.Visible = false; }
                finally { busy = false; if (!installed) { install.Enabled = true; portInput.Enabled = true; lanAccess.Enabled = true; folderInput.Enabled = true; browse.Enabled = options.ExistingRoot == null; } else if (!tokenStage) install.Enabled = true; }
            };
            Controls.AddRange(new Control[] { title, english, description, folder, folderInput, browse, folderHelp, portLabel, portInput, lanAccess, portHelp, status, progress, install, close, launch, tokenTitle, tokenHelp, tokenValue, copyToken, confirmTokenCopied, tokenExpiry, tokenWarning }); AcceptButton = install; CancelButton = close;
            FormClosing += delegate(object sender, FormClosingEventArgs e) { if (busy || (tokenStage && !confirmTokenCopied.Checked)) e.Cancel = true; };
            FormClosed += delegate { if (installed && launch.Checked) { try { Process.Start(new ProcessStartInfo(Path.Combine(options.Root, "OfficeWorkspace.exe")) { UseShellExecute = false, WorkingDirectory = options.Root }); } catch (Exception error) { MessageBox.Show(error.Message, Text); } } };
        }
        private void ShowTokenPage(string token, DateTime expiresAt, Control warning)
        {
            tokenStage = true;
            foreach (Control control in Controls) if (control != install && control != launch && control != tokenTitle && control != tokenHelp && control != tokenValue && control != copyToken && control != confirmTokenCopied && control != tokenExpiry && control != warning) control.Visible = false;
            tokenValue.Text = token; tokenExpiry.Text = "انقضای کد: " + expiresAt.ToLocalTime().ToString("yyyy/MM/dd HH:mm") + " (به وقت این رایانه)";
            tokenTitle.Visible = tokenHelp.Visible = tokenValue.Visible = copyToken.Visible = confirmTokenCopied.Visible = tokenExpiry.Visible = warning.Visible = true;
            install.Enabled = false; install.Text = "پایان / Finish"; launch.Visible = true; launch.Checked = true; close.Visible = false;
        }
    }
}
